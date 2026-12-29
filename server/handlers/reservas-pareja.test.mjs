import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';
import { handleHoras, handleApartar, handlePagar, handleOpciones, contexto, libresDeBloque } from './reservas.mjs';
import * as sus from '../suscripciones/repo.mjs';
import { MSJ_DEUDA } from '../suscripciones/procesar.mjs';
import { MAX_RETENCIONES } from '../reservas/constantes.mjs';
import * as repo from '../reservas/repo.mjs';

const t0 = new Date('2026-10-05T15:00:00Z');
const env = { PUBLIC_SITE_URL: 'https://www.ajlnutricion.com', NOTIFICATION_EMAIL: 'equipo@x.pe', MP_WEBHOOK_SECRET: 'sec', RESUMEN_TOKEN: 'tok', SUSCRIPCIONES_ABIERTAS: '1',
  PAREJAS_ABIERTAS: '1' };
function deps(extra = {}) {
  return {
    db: d1DePrueba(), nutricionistas, ahora: () => t0, sendEmail: async () => true,
    google: { listarEventos: async () => [], crearEvento: async () => ({ id: 'ev', meet: null }) },
    ...extra,
  };
}
const get = (ruta) => new Request(`https://x.test${ruta}`);
// Martes 6-oct-2026, Nico, presencial: ventana de 11 a 20 y almuerzo de 13 a 14.
const horasDe = async (d, { producto, duracion = 3, fecha = '2026-10-06', nutricionista = 'nico', modalidad = 'presencial' }) => {
  const r = await handleHoras(get(`/api/reservas/horas?desde=${fecha}&dias=1&modalidad=${modalidad}&producto=${producto}&duracion=${duracion}&nutricionista=${nutricionista}`), env, d);
  assert.equal(r.status, 200);
  return (await r.json()).dias[0].horas.map((h) => h.hora);
};
const PAREJA = { producto: 'pareja_constancia' };
// Cita individual de 60 min de Nico, a la hora de Lima `h` (Lima = UTC-5).
const cita = (d, h, id = `c${h}`) => repo.crearRetencion(d.db, { id, token: `t${id}`, producto: 'constancia', duracion_meses: 3, monto_centimos: 108000,
  peso_tope: 1, nutricionista_id: 'nico', inicio_utc: `2026-10-06T${h + 5}:00:00Z`, fecha_lima: '2026-10-06', modalidad: 'presencial', tope: 9999, topeNutri: 9999, ahora: t0 });
const cambioDia = (db, { fecha, tramos }) => db.prepare(
  `INSERT INTO disp_dia (id, fecha, alcance, nutricionista_id, tramos, modalidad, sin_tope, tope_equipo_min, cerrado, lote, creado_por, creado_en)
   VALUES ('pz1', ?1, 'nutri', 'nico', ?2, 'ambas', 0, NULL, 0, 'l', 'romi@x.pe', 'x')`).bind(fecha, JSON.stringify(tramos)).run();

test('pareja: solo horas en punto y con el bloque entero libre', async () => {
  const horas = await horasDe(deps(), { ...PAREJA });
  assert.ok(horas.length && horas.every((h) => h.endsWith(':00')));
  assert.ok(horas.includes('11:00') && horas.includes('18:00'));
  assert.ok(!horas.includes('12:00')); // 12 a 14 cruza el almuerzo
  assert.ok(!horas.includes('19:00')); // 19 a 21 no cabe
});

test('pareja: una cita en la segunda hora tumba el bloque', async () => {
  const d = deps();
  await cita(d, 16);
  const horas = await horasDe(d, { ...PAREJA });
  assert.ok(!horas.includes('15:00') && !horas.includes('16:00'));
  assert.ok(horas.includes('14:00') && horas.includes('17:00'));
});

test('pareja: si el turno empieza a y media, se ofrece la hora en punto siguiente', async () => {
  const d = deps();
  await cambioDia(d.db, { fecha: '2026-10-06', tramos: [[630, 1200]] });
  const horas = await horasDe(d, { ...PAREJA });
  assert.ok(horas.every((h) => h.endsWith(':00')));
  assert.equal(horas[0], '11:00');
});

test('pareja: el bloque cuenta 120 min en el tope de la nutricionista', async () => {
  const d = deps();
  for (const h of [11, 14, 15]) await cita(d, h); // 180 de 240 min
  assert.deepEqual(await horasDe(d, { ...PAREJA }), []);
  // con solo 2 citas (120 min) todavía cabe un bloque de 120
  const d2 = deps();
  for (const h of [11, 14]) await cita(d2, h);
  assert.ok((await horasDe(d2, { ...PAREJA })).length > 0);
});

test('individual: /horas sigue igual', async () => {
  const horas = await horasDe(deps(), { producto: 'constancia' });
  assert.deepEqual(horas, ['11:00', '12:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00']);
});

test('libresDeBloque: con citas de 30 min el bloque es de 1 h en punto', async () => {
  const d = deps();
  const ctx = await contexto(d, '2026-10-06', 1);
  const libres = libresDeBloque(d, ctx, { fecha: '2026-10-06', modalidad: 'presencial', filtro: 'nico', minutosCadaUno: 30 });
  assert.ok(libres.length && libres.every((h) => h.hora.endsWith(':00') && h.nutricionista_id === 'nico'));
  assert.ok(libres.some((h) => h.hora === '12:00')); // 12 a 13 cabe antes del almuerzo
  assert.ok(libres.some((h) => h.hora === '19:00')); // 19 a 20 cabe
  assert.ok(!libres.some((h) => h.hora === '13:00'));
});

// ---- Tarea 3: apartar el bloque entero o nada ----
const post = (ruta, cuerpo, headers = {}) => new Request(`https://x.test${ruta}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(cuerpo) });
// 16:00 de Lima, Nico, presencial.
const BLOQUE = { producto: 'pareja_constancia', duracion: 3, forma: 'completo', inicio: '2026-10-06T21:00:00Z', modalidad: 'presencial', nutricionista: 'nico' };
const apartarPareja = (d, o = {}, e = env, headers = {}) => handleApartar(post('/api/reservas/apartar', { ...BLOQUE, ...o }, headers), e, d);
const filas = (d) => d.db.prepare('SELECT * FROM reservas ORDER BY inicio_utc').all().then((r) => r.results);

test('apartar pareja: dos reservas seguidas, misma nutri, mitad del monto', async () => {
  const d = deps();
  const r = await apartarPareja(d);
  assert.equal(r.status, 200);
  const res = await r.json();
  assert.equal(res.ok, true);
  assert.equal(res.pareja, true);
  const [a, b] = await filas(d);
  assert.equal(a.inicio_utc, '2026-10-06T21:00:00Z'); assert.equal(b.inicio_utc, '2026-10-06T22:00:00Z');
  assert.equal(a.pareja_id, a.id); assert.equal(b.pareja_id, a.id);
  assert.deepEqual([a.pareja_orden, b.pareja_orden], [1, 2]);
  assert.deepEqual([a.monto_centimos, b.monto_centimos], [97500, 97500]);
  assert.deepEqual([a.estado, b.estado], ['apartada', 'apartada']);
  assert.equal(res.token, a.token);
  assert.notEqual(a.token, b.token);
  assert.ok(b.token.length >= 32);
  assert.equal(a.retencion_hasta, b.retencion_hasta);
  assert.equal(res.retencion_hasta, a.retencion_hasta);
  assert.deepEqual([a.nutricionista_id, b.nutricionista_id], ['nico', 'nico']);
  assert.deepEqual([a.modalidad, b.modalidad], ['presencial', 'presencial']);
  assert.deepEqual([a.duracion_min, b.duracion_min], [60, 60]);
  assert.equal(res.monto_centimos, 195000); // lo que se paga: la pareja
});

test('apartar pareja: el origen queda en las dos filas', async () => {
  const d = deps();
  assert.equal((await apartarPareja(d, { origen: 'ig-reel-a-261005', origen_en: '2026-10-05T14:00:00Z' })).status, 200);
  assert.deepEqual((await filas(d)).map((f) => f.origen), ['ig-reel-a-261005', 'ig-reel-a-261005']);
});

test('apartar pareja: hora a y media → 400', async () => {
  const d = deps();
  const r = await apartarPareja(d, { inicio: '2026-10-06T21:30:00Z' });
  assert.equal(r.status, 400);
  assert.deepEqual(await filas(d), []);
});

test('apartar pareja: combinación que no existe → 400', async () => {
  for (const o of [{ duracion: 6 }, { producto: 'pareja_mes', duracion: 3 }, { producto: 'pareja_nada' }]) {
    const d = deps();
    assert.equal((await apartarPareja(d, o)).status, 400, JSON.stringify(o));
    assert.deepEqual(await filas(d), []);
  }
});

test('apartar pareja: segunda hora ocupada → 409 y ninguna fila nueva', async () => {
  const d = deps();
  await cita(d, 17); // 17:00 de Lima: la segunda hora del bloque de las 16:00
  const r = await apartarPareja(d);
  assert.equal(r.status, 409);
  assert.equal((await r.json()).motivo, 'ocupada');
  assert.equal((await filas(d)).length, 1);
});

test('apartar pareja: un evento del calendario en la segunda hora → 409', async () => {
  const ev = { desde: '2026-10-06T22:00:00Z', hasta: '2026-10-06T23:00:00Z', titulo: 'Trámite Nico', bloquea: true };
  const d = deps({ google: { listarEventos: async () => [ev], crearEvento: async () => ({ id: 'ev' }) } });
  const ctx = await contexto(d, '2026-10-06', 1);
  const horas = libresDeBloque(d, ctx, { fecha: '2026-10-06', modalidad: 'presencial', filtro: 'nico', minutosCadaUno: 60 }).map((h) => h.hora);
  assert.ok(!horas.includes('16:00') && !horas.includes('17:00') && horas.includes('15:00'));
  const r = await apartarPareja(d);
  assert.equal(r.status, 409);
  assert.equal((await r.json()).motivo, 'ocupada');
  assert.deepEqual(await filas(d), []);
});

// La guarda dentro de la base: aunque /horas lo hubiera ofrecido (carrera), el INSERT no deja medio bloque.
const bloqueRepo = (o = {}) => {
  const id = o.id ?? 'pa';
  const base = { producto: 'pareja_constancia', duracion_meses: 3, monto_centimos: 97500, peso_tope: 1, nutricionista_id: 'nico',
    fecha_lima: '2026-10-06', modalidad: 'presencial', duracion_min: 60, forma_pago: 'completo', pareja_id: id };
  const inicio = o.inicio ?? '2026-10-06T21:00:00Z';
  return {
    a: { ...base, id, token: `${id}-ta`, inicio_utc: inicio, pareja_orden: 1 },
    b: { ...base, id: `${id}-b`, token: `${id}-tb`, inicio_utc: new Date(Date.parse(inicio) + 3600000).toISOString().replace('.000Z', 'Z'), pareja_orden: 2 },
    minutosBloque: 120, tope: o.tope ?? 9999, topeNutri: o.topeNutri ?? 9999, ahora: t0, huella: o.huella ?? null, maxRetenciones: MAX_RETENCIONES,
  };
};

test('crearRetencionPareja: con la segunda hora tomada no deja ninguna de las dos (ocupada)', async () => {
  for (const otra of [{ modalidad: 'presencial', nutri: 'nico' }, { modalidad: 'video', nutri: 'nico' }]) {
    const d = deps();
    await repo.crearRetencion(d.db, { id: 'x', token: 'tx', producto: 'constancia', duracion_meses: 3, monto_centimos: 1, peso_tope: 1,
      nutricionista_id: otra.nutri, inicio_utc: '2026-10-06T22:00:00Z', fecha_lima: '2026-10-06', modalidad: otra.modalidad, tope: 9999, topeNutri: 9999, ahora: t0 });
    const res = await repo.crearRetencionPareja(d.db, bloqueRepo());
    assert.deepEqual(res, { ok: false, motivo: 'ocupada' });
    assert.deepEqual((await filas(d)).map((f) => f.id), ['x']);
  }
});

test('crearRetencionPareja: los topes cuentan el bloque entero (tope)', async () => {
  const d = deps();
  // 60 min ya usados de un tope de 150: una cita más cabría, el bloque de 120 no.
  await cita(d, 11);
  assert.deepEqual(await repo.crearRetencionPareja(d.db, bloqueRepo({ topeNutri: 150 })), { ok: false, motivo: 'tope' });
  assert.deepEqual(await repo.crearRetencionPareja(d.db, bloqueRepo({ tope: 150 })), { ok: false, motivo: 'tope' });
  assert.equal((await filas(d)).length, 1);
  const ok = await repo.crearRetencionPareja(d.db, bloqueRepo({ topeNutri: 180 }));
  assert.equal(ok.ok, true);
  assert.equal((await filas(d)).length, 3);
});

test('crearRetencionPareja: el mismo bloque dos veces, la segunda ocupada', async () => {
  const d = deps();
  assert.equal((await repo.crearRetencionPareja(d.db, bloqueRepo({ id: 'p1' }))).ok, true);
  assert.deepEqual(await repo.crearRetencionPareja(d.db, bloqueRepo({ id: 'p2' })), { ok: false, motivo: 'ocupada' });
  // corrido una hora: cruza con la segunda del primero
  assert.deepEqual(await repo.crearRetencionPareja(d.db, bloqueRepo({ id: 'p3', inicio: '2026-10-06T22:00:00Z' })), { ok: false, motivo: 'ocupada' });
  assert.equal((await filas(d)).length, 2);
});

test('crearRetencionPareja: si B choca con un índice único que la guarda de A no vio, el batch entero se deshace', async () => {
  const d = deps();
  // Fila rara a propósito: activa en la hora de B, con fin_utc antes de su inicio, así CRUCE no la ve
  // pero el índice único (nutricionista_id, inicio_utc) sí.
  await d.db.prepare(`INSERT INTO reservas (id, token, producto, duracion_meses, monto_centimos, peso_tope, nutricionista_id, inicio_utc, fecha_lima,
      modalidad, estado, retencion_hasta, creado_en, actualizado_en, fin_utc, duracion_min)
    VALUES ('rara', 'trara', 'constancia', 3, 1, 1, 'nico', '2026-10-06T22:00:00Z', '2026-10-06', 'video', 'confirmada', NULL, 'x', 'x', '2026-10-06T21:00:00Z', 0)`).run();
  assert.deepEqual(await repo.crearRetencionPareja(d.db, bloqueRepo()), { ok: false, motivo: 'ocupada' });
  assert.deepEqual((await filas(d)).map((f) => f.id), ['rara']);
});

test('límite antiabuso: la pareja cuenta como una sola retención', async () => {
  const d = deps();
  const ip = { 'CF-Connecting-IP': '1.2.3.4' };
  const individual = (inicio) => handleApartar(post('/api/reservas/apartar', { producto: 'constancia', duracion: 3, modalidad: 'presencial', inicio }, ip), env, d);
  for (let i = 0; i < MAX_RETENCIONES - 1; i++) assert.equal((await individual(`2026-10-06T${16 + i}:00:00Z`)).status, 200);
  assert.equal((await apartarPareja(d, {}, env, ip)).status, 200);
  // La pareja ocupa dos filas pero una sola retención: ya van MAX_RETENCIONES.
  const r = await individual('2026-10-06T19:00:00Z'); // 14:00 de Lima, libre
  assert.equal(r.status, 429);
  assert.equal((await r.json()).motivo, 'limite');
  const r2 = await apartarPareja(d, { inicio: '2026-10-06T19:00:00Z', modalidad: 'video', nutricionista: undefined }, env, ip);
  assert.equal(r2.status, 429);
  assert.equal((await r2.json()).motivo, 'limite');
});

test('límite antiabuso: una pareja sola deja otra hora individual (MAX_RETENCIONES = 2)', async () => {
  const d = deps();
  const ip = { 'CF-Connecting-IP': '5.6.7.8' };
  assert.equal((await apartarPareja(d, {}, env, ip)).status, 200);
  const r = await handleApartar(post('/api/reservas/apartar', { producto: 'constancia', duracion: 3, modalidad: 'presencial', inicio: '2026-10-06T16:00:00Z' }, ip), env, d);
  assert.equal(MAX_RETENCIONES, 2);
  assert.equal(r.status, 200);
});

test('liberar con el token de la reserva 1 suelta las dos', async () => {
  const d = deps();
  const { token } = await (await apartarPareja(d)).json();
  assert.equal(await repo.liberarRetencion(d.db, token, t0), true);
  const todas = await filas(d);
  assert.equal(todas.length, 2);
  assert.ok(todas.every((f) => !['apartada', 'pagando'].includes(f.estado) && f.huella === null));
  // y el bloque vuelve a estar libre
  assert.equal((await apartarPareja(d)).status, 200);
});

test('liberar con el token de la reserva 2 también suelta las dos; una individual no toca a nadie más', async () => {
  const d = deps();
  await apartarPareja(d);
  await cita(d, 11);
  const [, a, b] = await filas(d); // 11:00 individual, luego A y B
  assert.equal(await repo.liberarRetencion(d.db, b.token, t0), true);
  const despues = await filas(d);
  assert.deepEqual(despues.map((f) => f.estado), ['apartada', 'expirada', 'expirada']);
  assert.equal(a.pareja_id, b.pareja_id);
});

test('apartar pareja con liberar: cambiar de bloque suelta el anterior entero', async () => {
  const d = deps();
  const { token } = await (await apartarPareja(d)).json();
  const r = await apartarPareja(d, { inicio: '2026-10-06T22:00:00Z', liberar: token });
  assert.equal(r.status, 200);
  const activas = (await filas(d)).filter((f) => f.estado === 'apartada').map((f) => f.inicio_utc);
  assert.deepEqual(activas, ['2026-10-06T22:00:00Z', '2026-10-06T23:00:00Z']);
});

test('pareja_mes mensual → 400; pareja mensual con SUSCRIPCIONES_ABIERTAS apagado → igual que una individual', async () => {
  const d = deps();
  assert.equal((await apartarPareja(d, { producto: 'pareja_mes', duracion: 1, forma: 'mensual' })).status, 400);
  for (const apagado of [{}, { SUSCRIPCIONES_ABIERTAS: '0' }, { SUSCRIPCIONES_ABIERTAS: 'true' }]) {
    const e = { ...env, SUSCRIPCIONES_ABIERTAS: undefined, ...apagado };
    const r = await apartarPareja(deps(), { forma: 'mensual' }, e);
    const ind = await handleApartar(post('/api/reservas/apartar', { producto: 'constancia', duracion: 3, modalidad: 'presencial', inicio: '2026-10-06T17:00:00Z', forma: 'mensual' }), e, deps());
    assert.equal(r.status, 400);
    assert.deepEqual(await r.json(), await ind.json());
  }
  assert.deepEqual(await filas(d), []);
});

test('apartar pareja mensual (abierto): cada fila guarda la mitad de la cuota', async () => {
  const d = deps();
  const r = await apartarPareja(d, { forma: 'mensual' });
  assert.equal(r.status, 200);
  const res = await r.json();
  const [a, b] = await filas(d);
  assert.equal(a.monto_centimos + b.monto_centimos, res.monto_centimos);
  assert.equal(a.monto_centimos, b.monto_centimos);
  assert.deepEqual([a.forma_pago, b.forma_pago], ['mensual', 'mensual']);
});

// ---- Tarea 4: datos de los dos y un solo pago ----
// Datos de prueba, inventados.
const P1 = { nombres: 'Ana', apellido_paterno: 'Prueba', apellido_materno: 'Uno', tipo_documento: 'dni', documento: '11111111',
  fecha_nacimiento: '1990-05-04', pais: 'PE', whatsapp: '900 000 001', email: 'ana@ejemplo.pe' };
const P2 = { nombres: 'Beto', apellido_paterno: 'Prueba', apellido_materno: 'Dos', tipo_documento: 'dni', documento: '22222222',
  fecha_nacimiento: '1991-06-07', pais: 'PE', whatsapp: '900 000 002', email: 'beto@ejemplo.pe' };
const OTRO = { nombres: 'Carla', apellido_paterno: 'Prueba', apellido_materno: '', tipo_documento: 'dni', documento: '33333333',
  fecha_nacimiento: '1970-01-01', whatsapp: '900 000 003', email: 'carla@ejemplo.pe' };
const CUERPO = { p1: P1, p2: P2, quien_paga: 'p1', autorizo_p2: true, acepto: true, novedades: true };
// deps con Mercado Pago simulado: guarda lo que se le pide.
function depsMp(extra = {}) {
  const d = deps(extra);
  d.prefs = [];
  d.creadas = [];
  d.mp = { crearPreferencia: async (p) => { d.prefs.push(p); return { id: 'pref1', init_point: 'https://mp/pagar' }; },
    crearSuscripcion: async (a) => { d.creadas.push(a); return { planId: 'plan1', init_point: 'https://mp/sus' }; },
    buscarSuscripcionDePlan: async () => null, desactivarPlan: async () => ({}), cancelarSuscripcion: async () => ({}) };
  return d;
}
const pagarPareja = (d, token, o = {}) => handlePagar(post('/api/reservas/pagar', { ...CUERPO, token, ...o }), env, d);
const clienteDe = (d, id) => d.db.prepare('SELECT * FROM clientes WHERE id = ?1').bind(id).first();

test('pagar pareja completo: una preferencia de 195000 a nombre de A, dos clientes, las dos reservas pagando', async () => {
  const d = depsMp();
  const { token } = await (await apartarPareja(d)).json();
  const r = await pagarPareja(d, token);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).url, 'https://mp/pagar');
  const [a, b] = await filas(d);
  assert.equal(d.prefs.length, 1);
  assert.equal(d.prefs[0].reservaId, a.id);
  assert.equal(d.prefs[0].montoCentimos, 195000);
  assert.equal(d.prefs[0].titulo, 'Plan Parejas · Constancia, 3 meses');
  assert.equal(d.prefs[0].urlRetorno, `https://www.ajlnutricion.com/reservar/listo/?r=${a.token}`);
  assert.equal(d.prefs[0].pagador.email, 'ana@ejemplo.pe');
  assert.deepEqual([a.estado, b.estado], ['pagando', 'pagando']);
  assert.equal(a.retencion_hasta, b.retencion_hasta);
  assert.equal(a.mp_preference_id, 'pref1');
  assert.ok(a.cliente_id && b.cliente_id && a.cliente_id !== b.cliente_id);
  const [ca, cb] = [await clienteDe(d, a.cliente_id), await clienteDe(d, b.cliente_id)];
  assert.equal(ca.dni, '11111111'); assert.equal(cb.dni, '22222222');
  assert.equal(cb.nombre, 'Beto Prueba Dos'); assert.equal(cb.whatsapp, '900000002'); assert.equal(cb.email, 'beto@ejemplo.pe');
  assert.deepEqual([ca.paciente_es_pagador, cb.paciente_es_pagador], [1, 0]);
  assert.deepEqual([ca.pagador_documento, cb.pagador_documento], ['11111111', '11111111']);
  assert.deepEqual([ca.pagador_email, cb.pagador_email], ['ana@ejemplo.pe', 'ana@ejemplo.pe']);
  // Las novedades solo van a quien las marca para sí: quien paga.
  assert.deepEqual([a.novedades_optin, b.novedades_optin], [1, 0]);
  assert.ok(a.acepto_condiciones_version && a.acepto_condiciones_version === b.acepto_condiciones_version);
});

test('pagar pareja de nuevo (reintento): no duplica clientes', async () => {
  const d = depsMp();
  const { token } = await (await apartarPareja(d)).json();
  assert.equal((await pagarPareja(d, token)).status, 200);
  const [a1, b1] = await filas(d);
  assert.equal((await pagarPareja(d, token, { p2: { ...P2, email: 'beto2@ejemplo.pe' } })).status, 200);
  const [a2, b2] = await filas(d);
  assert.deepEqual([a2.cliente_id, b2.cliente_id], [a1.cliente_id, b1.cliente_id]);
  assert.equal((await clienteDe(d, b2.cliente_id)).email, 'beto2@ejemplo.pe');
  assert.equal((await d.db.prepare('SELECT COUNT(*) AS n FROM clientes').first()).n, 2);
});

test('pagar pareja mensual: suscripción con personas 2, cuota 65000, reserva_id A; crearSuscripcion con 65000 y 3 cobros', async () => {
  const d = depsMp();
  const { token } = await (await apartarPareja(d, { forma: 'mensual' })).json();
  // Sin aceptar los cobros automáticos, no.
  assert.equal((await pagarPareja(d, token)).status, 400);
  const r = await pagarPareja(d, token, { acepto_suscripcion: true });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).url, 'https://mp/sus');
  const [a, b] = await filas(d);
  const s = await sus.porReserva(d.db, a.id);
  assert.equal(s.personas, 2);
  assert.equal(s.cuota_centimos, 65000);
  assert.equal(s.precio_mes_centimos, 84000);
  assert.equal(s.precio_3m_centimos, null);
  assert.equal(s.estado, 'pendiente');
  assert.equal(s.producto, 'pareja_constancia');
  assert.equal(s.duracion_meses, 3);
  assert.equal(s.mp_plan_id, 'plan1');
  assert.equal(s.dni, '11111111');
  assert.equal(s.email, 'ana@ejemplo.pe');
  assert.equal(s.nombre, 'Ana Prueba Uno');
  assert.equal(await sus.porReserva(d.db, b.id), null);
  assert.equal((await d.db.prepare('SELECT COUNT(*) AS n FROM suscripciones').first()).n, 1);
  assert.deepEqual(d.creadas, [{ suscripcionId: s.id, titulo: 'Plan Parejas · Constancia, 3 meses', cuotaCentimos: 65000, cobros: 3,
    urlRetorno: `https://www.ajlnutricion.com/reservar/listo/?r=${a.token}`, numeroPlan: 0 }]);
  assert.equal(d.prefs.length, 0);
  assert.deepEqual([a.estado, b.estado], ['pagando', 'pagando']);
});

test('pagar pareja mensual con SUSCRIPCIONES_ABIERTAS apagado después de apartar: igual que una individual, no vuelve a mirarlo', async () => {
  // Hoy handlePagar no vuelve a mirar el interruptor: la forma ya quedó fijada al apartar. La pareja hace lo mismo.
  const d = depsMp();
  const { token } = await (await apartarPareja(d, { forma: 'mensual' })).json();
  const r = await handlePagar(post('/api/reservas/pagar', { ...CUERPO, token, acepto_suscripcion: true }), { ...env, SUSCRIPCIONES_ABIERTAS: '0' }, d);
  assert.equal(r.status, 200);
});

test('deuda en el documento del paciente 2 bloquea la compra (409 con MSJ_DEUDA)', async () => {
  for (const doc of ['22222222', '11111111']) {
    const d = depsMp();
    await sus.crear(d.db, { id: 'old', token: 'told', producto: 'constancia', duracion_meses: 3, cuota_centimos: 36000, precio_mes_centimos: 44000, penalidad_centimos: 8000,
      estado: 'cancelada', penalidad_estado: 'pendiente', dni: doc, email: 'deudor@ejemplo.pe', creado_en: t0.toISOString() });
    const { token } = await (await apartarPareja(d)).json();
    const r = await pagarPareja(d, token);
    const j = await r.json();
    assert.equal(r.status, 409, doc);
    assert.equal(j.motivo, 'penalidad');
    assert.equal(j.error, MSJ_DEUDA);
    assert.equal(d.prefs.length, 0);
    assert.deepEqual((await filas(d)).map((f) => f.estado), ['apartada', 'apartada']);
  }
});

test('deuda en el documento de otra persona que paga también bloquea', async () => {
  const d = depsMp();
  await sus.crear(d.db, { id: 'old', token: 'told', producto: 'constancia', duracion_meses: 3, cuota_centimos: 36000, precio_mes_centimos: 44000, penalidad_centimos: 8000,
    estado: 'cancelada', penalidad_estado: 'pendiente', dni: '33333333', email: 'deudor@ejemplo.pe', creado_en: t0.toISOString() });
  const { token } = await (await apartarPareja(d)).json();
  const r = await pagarPareja(d, token, { quien_paga: 'otro', pagador: OTRO });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).error, MSJ_DEUDA);
});

test('paga el paciente 2: la suscripción guarda su correo y su documento', async () => {
  const d = depsMp();
  const { token } = await (await apartarPareja(d, { forma: 'mensual' })).json();
  const r = await pagarPareja(d, token, { quien_paga: 'p2', acepto_suscripcion: true });
  assert.equal(r.status, 200);
  const [a, b] = await filas(d);
  const s = await sus.porReserva(d.db, a.id);
  assert.equal(s.dni, '22222222');
  assert.equal(s.email, 'beto@ejemplo.pe');
  assert.equal(s.whatsapp, '900000002');
  assert.equal(s.nombre, 'Beto Prueba Dos');
  const [ca, cb] = [await clienteDe(d, a.cliente_id), await clienteDe(d, b.cliente_id)];
  assert.deepEqual([ca.paciente_es_pagador, cb.paciente_es_pagador], [0, 1]);
  assert.deepEqual([ca.pagador_documento, cb.pagador_documento], ['22222222', '22222222']);
  assert.deepEqual([a.novedades_optin, b.novedades_optin], [0, 1]);
});

test('paga el paciente 2, pago completo: la preferencia va a su nombre', async () => {
  const d = depsMp();
  const { token } = await (await apartarPareja(d)).json();
  assert.equal((await pagarPareja(d, token, { quien_paga: 'p2' })).status, 200);
  assert.equal(d.prefs[0].pagador.email, 'beto@ejemplo.pe');
});

test('paga otra persona: ningún paciente es pagador y nadie recibe novedades', async () => {
  const d = depsMp();
  const { token } = await (await apartarPareja(d)).json();
  assert.equal((await pagarPareja(d, token, { quien_paga: 'otro', pagador: OTRO })).status, 200);
  const [a, b] = await filas(d);
  const [ca, cb] = [await clienteDe(d, a.cliente_id), await clienteDe(d, b.cliente_id)];
  assert.deepEqual([ca.paciente_es_pagador, cb.paciente_es_pagador], [0, 0]);
  assert.deepEqual([ca.pagador_documento, cb.pagador_documento], ['33333333', '33333333']);
  assert.deepEqual([ca.pagador_nombres, cb.pagador_whatsapp], ['Carla', '900000003']);
  assert.deepEqual([ca.pagador_fecha_nacimiento, cb.pagador_fecha_nacimiento], ['1970-01-01', '1970-01-01']);
  assert.deepEqual([a.novedades_optin, b.novedades_optin], [0, 0]);
  assert.equal(d.prefs[0].pagador.email, 'carla@ejemplo.pe');
});

test('pagar pareja con datos inválidos → 400 con campo, sin tocar nada', async () => {
  const d = depsMp();
  const { token } = await (await apartarPareja(d)).json();
  const r = await pagarPareja(d, token, { p2: { ...P2, documento: '11111111' } });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).campo, 'p2.documento');
  assert.deepEqual((await filas(d)).map((f) => f.estado), ['apartada', 'apartada']);
});

test('guardarDatosPareja: si la reserva 2 ya no es pagable, no toca ninguna (410 en /pagar)', async () => {
  const d = depsMp();
  const { token } = await (await apartarPareja(d)).json();
  const [, b] = await filas(d);
  await d.db.prepare(`UPDATE reservas SET estado = 'expirada' WHERE id = ?1`).bind(b.id).run();
  const r = await pagarPareja(d, token);
  assert.equal(r.status, 410);
  assert.equal((await r.json()).motivo, 'vencida');
  const [a2] = await filas(d);
  assert.equal(a2.estado, 'apartada');
  assert.equal(a2.cliente_id, null);
  assert.equal((await d.db.prepare('SELECT COUNT(*) AS n FROM clientes').first()).n, 0);
  assert.equal(d.prefs.length, 0);
});

test('guardarDatosPareja: devuelve false si alguna venció por tiempo; true y la misma retención si las dos siguen', async () => {
  const d = depsMp();
  await apartarPareja(d);
  const [a, b] = await filas(d);
  const args = { a, b, pacientes: [{ nombre: 'Ana Prueba', dni: '11111111' }, { nombre: 'Beto Prueba', dni: '22222222' }],
    pagador: { nombres: 'Ana', documento: '11111111' }, quienPaga: 'p1', condicionesVersion: 'v', novedades: false };
  const tarde = new Date(Date.parse(a.retencion_hasta) + 1000);
  assert.equal(await repo.guardarDatosPareja(d.db, { ...args, ahora: tarde }), false);
  assert.equal(await repo.guardarDatosPareja(d.db, { ...args, ahora: t0 }), true);
  const [a2, b2] = await filas(d);
  assert.deepEqual([a2.estado, b2.estado], ['pagando', 'pagando']);
  assert.equal(a2.retencion_hasta, b2.retencion_hasta);
  assert.ok(a2.retencion_hasta > a.retencion_hasta);
});

// ─── Interruptor PAREJAS_ABIERTAS (como SUSCRIPCIONES_ABIERTAS) ─────────────

const CERRADO = [{ ...env, PAREJAS_ABIERTAS: undefined }, { ...env, PAREJAS_ABIERTAS: '0' }, { ...env, PAREJAS_ABIERTAS: 'true' }];
const MSJ_CERRADO = /Plan Parejas todavía no se vende en la web/;

test('venta de parejas cerrada: apartar pareja → 400 sin filas; una individual sigue igual', async () => {
  for (const e of CERRADO) {
    const d = deps();
    const r = await apartarPareja(d, {}, e);
    assert.equal(r.status, 400);
    assert.match((await r.json()).error, MSJ_CERRADO);
    assert.deepEqual(await filas(d), []);
    const ind = await handleApartar(post('/api/reservas/apartar', { producto: 'constancia', duracion: 3, forma: 'completo', modalidad: 'presencial',
      inicio: '2026-10-06T17:00:00Z', nutricionista: 'nico' }), e, deps());
    assert.equal(ind.status, 200);
  }
});

test('venta de parejas abierta: apartar pareja funciona', async () => {
  assert.equal((await apartarPareja(deps(), {}, { ...env, PAREJAS_ABIERTAS: '1' })).status, 200);
});

test('venta de parejas cerrada: /horas de pareja → 400, salvo para reubicar un bloque ya pagado (r de una pareja pagada sin hora)', async () => {
  const url = (extra = '') => `/api/reservas/horas?desde=2026-10-06&dias=1&modalidad=presencial&producto=pareja_constancia&duracion=3&nutricionista=nico${extra}`;
  const [cerrado] = CERRADO;
  const d = deps();
  const r = await handleHoras(get(url()), cerrado, d);
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, MSJ_CERRADO);
  // Una individual sigue igual.
  assert.equal((await handleHoras(get('/api/reservas/horas?desde=2026-10-06&dias=1&modalidad=presencial&producto=constancia&duracion=3'), cerrado, d)).status, 200);
  // Una pareja apartada (aún no pagada) no abre /horas; una pagada sin hora sí.
  const { token } = await (await apartarPareja(d)).json();
  assert.equal((await handleHoras(get(url(`&r=${token}`)), cerrado, d)).status, 400);
  await d.db.prepare("UPDATE reservas SET estado = 'pagada_sin_hora'").run();
  assert.equal((await handleHoras(get(url(`&r=${token}`)), cerrado, d)).status, 200);
  assert.equal((await handleHoras(get(url('&r=otro')), cerrado, d)).status, 400);
});

test('venta de parejas cerrada después de apartar: /pagar de la pareja → 400 sin tocar nada', async () => {
  const d = depsMp();
  const { token } = await (await apartarPareja(d)).json();
  const antes = await filas(d);
  const r = await handlePagar(post('/api/reservas/pagar', { ...CUERPO, token }), CERRADO[0], d);
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, MSJ_CERRADO);
  assert.deepEqual(await filas(d), antes);
  assert.equal(d.prefs.length, 0);
});

test('opciones: dice si la venta de parejas está abierta', async () => {
  assert.equal((await (await handleOpciones(get('/api/reservas/opciones'), { PAREJAS_ABIERTAS: '1' })).json()).parejas, true);
  for (const e of CERRADO) assert.equal((await (await handleOpciones(get('/api/reservas/opciones'), e)).json()).parejas, false);
});

// ─── La forma de pago se elige al pagar (Alejandro, 22-dic-2026) ─────────────
// En el Plan Parejas los montos de `formas` son de la pareja (los dos) y cada fila guarda la mitad.
import { handleEstado } from './reservas.mjs';

const SIN_MENSUAL = { ...env, SUSCRIPCIONES_ABIERTAS: undefined };
const estadoPareja = async (d, token, e = env) => (await handleEstado(get(`/api/reservas/estado?r=${token}`), e, d)).json();
const cuotas = (monto) => ({ monto_centimos: monto, cobros: 3, precio_mes_centimos: 84000, precio_3m_centimos: null });
// opción, meses, total de los dos pagando todo ahora y lo que pagan los dos cada mes (null: sin cobro mensual).
const FORMAS_PAREJA = [
  ['pareja_constancia', 3, 195000, cuotas(65000)],
  ['pareja_acompanamiento', 3, 165000, cuotas(55000)],
  ['pareja_mes', 1, 84000, null],
];
const formasFilas = async (d) => (await filas(d)).map((f) => [f.forma_pago, f.monto_centimos, f.estado]);

test('apartar y estado de pareja: `formas` con el total de los dos en cada forma y `forma_fija` false', async () => {
  for (const [producto, duracion, total, mensual] of FORMAS_PAREJA) {
    const d = deps();
    // El frente nuevo no manda forma.
    const r = await apartarPareja(d, { producto, duracion, forma: undefined });
    assert.equal(r.status, 200, producto);
    const j = await r.json();
    assert.deepEqual(j.formas, { completo: { monto_centimos: total }, mensual }, `apartar ${producto}`);
    assert.equal(j.forma_fija, false);
    assert.equal(j.forma, 'completo');
    assert.equal(j.monto_centimos, total);
    assert.deepEqual(await formasFilas(d), [['completo', total / 2, 'apartada'], ['completo', total / 2, 'apartada']]);
    const v = await estadoPareja(d, j.token);
    assert.deepEqual(v.formas, j.formas, `estado ${producto}`);
    assert.equal(v.forma_fija, false);
    assert.equal(v.monto_centimos, total);
    // Con el pago mensual cerrado, solo queda pagar todo ahora.
    const d2 = deps();
    const j2 = await (await apartarPareja(d2, { producto, duracion, forma: undefined }, SIN_MENSUAL)).json();
    assert.deepEqual(j2.formas, { completo: { monto_centimos: total }, mensual: null }, `cerrado ${producto}`);
    assert.deepEqual((await estadoPareja(d2, j2.token, SIN_MENSUAL)).formas, j2.formas);
  }
});

test('apartar pareja mandando forma mensual (página en caché): lo de hoy, y `formas` igual', async () => {
  for (const [producto, duracion, total, mensual] of FORMAS_PAREJA.filter((f) => f[3])) {
    const d = deps();
    const j = await (await apartarPareja(d, { producto, duracion, forma: 'mensual' })).json();
    assert.equal(j.forma, 'mensual');
    assert.equal(j.monto_centimos, mensual.monto_centimos);
    assert.deepEqual(j.formas, { completo: { monto_centimos: total }, mensual });
    assert.equal(j.forma_fija, false);
    const v = await estadoPareja(d, j.token);
    assert.deepEqual(v.formas, j.formas);
    assert.deepEqual([v.forma_pago, v.monto_centimos, v.forma_fija], ['mensual', mensual.monto_centimos, false]);
  }
});

test('pareja apartada sin forma y pagada con forma mensual: cada fila con la mitad de la cuota y la suscripción por la cuota de los dos', async () => {
  for (const [producto, duracion, , mensual] of FORMAS_PAREJA.filter((f) => f[3])) {
    const d = depsMp();
    const { token } = await (await apartarPareja(d, { producto, duracion, forma: undefined })).json();
    // Sin aceptar los cobros automáticos no pasa, y nada cambia.
    const sin = await pagarPareja(d, token, { forma: 'mensual' });
    assert.equal(sin.status, 400);
    assert.match((await sin.json()).error, /acepta los cobros mensuales/);
    assert.deepEqual((await formasFilas(d)).map((f) => f[0]), ['completo', 'completo']);
    const r = await pagarPareja(d, token, { forma: 'mensual', acepto_suscripcion: true });
    assert.equal(r.status, 200, producto);
    assert.equal((await r.json()).url, 'https://mp/sus');
    const cuota = mensual.monto_centimos;
    assert.deepEqual(await formasFilas(d), [['mensual', cuota / 2, 'pagando'], ['mensual', cuota / 2, 'pagando']]);
    const [a] = await filas(d);
    const s = await sus.porReserva(d.db, a.id);
    assert.deepEqual([s.cuota_centimos, s.personas, s.precio_mes_centimos, s.precio_3m_centimos, s.producto], [cuota, 2, 84000, null, producto]);
    assert.equal(d.creadas.length, 1);
    assert.deepEqual([d.creadas[0].cuotaCentimos, d.creadas[0].cobros, d.creadas[0].suscripcionId], [cuota, 3, s.id]);
    assert.equal(d.prefs.length, 0);
    const v = await estadoPareja(d, token);
    assert.deepEqual([v.forma_pago, v.monto_centimos, v.forma_fija], ['mensual', cuota, true]);
  }
});

test('pareja apartada como mensual y pagada con forma completo: cada fila con la mitad del total y una preferencia por el total', async () => {
  for (const [producto, duracion, total] of FORMAS_PAREJA.filter((f) => f[3])) {
    const d = depsMp();
    const { token } = await (await apartarPareja(d, { producto, duracion, forma: 'mensual' })).json();
    assert.deepEqual((await formasFilas(d)).map((f) => f[0]), ['mensual', 'mensual']);
    const r = await pagarPareja(d, token, { forma: 'completo' });
    assert.equal(r.status, 200, producto);
    assert.equal((await r.json()).url, 'https://mp/pagar');
    assert.deepEqual(await formasFilas(d), [['completo', total / 2, 'pagando'], ['completo', total / 2, 'pagando']]);
    const [a] = await filas(d);
    assert.equal(d.prefs.length, 1);
    assert.deepEqual([d.prefs[0].montoCentimos, d.prefs[0].reservaId], [total, a.id]);
    assert.equal(d.creadas.length, 0);
    assert.equal((await d.db.prepare('SELECT COUNT(*) AS n FROM suscripciones').first()).n, 0);
    const v = await estadoPareja(d, token);
    assert.deepEqual([v.forma_pago, v.monto_centimos, v.forma_fija], ['completo', total, true]);
  }
});

test('pareja: otra forma con el pago ya empezado → 409 forma_fija y ninguna fila cambia', async () => {
  const d = depsMp();
  const { token } = await (await apartarPareja(d, { forma: undefined })).json();
  assert.equal((await pagarPareja(d, token, { forma: 'completo' })).status, 200);
  const antes = await filas(d);
  const r = await pagarPareja(d, token, { forma: 'mensual', acepto_suscripcion: true });
  assert.equal(r.status, 409);
  assert.deepEqual(await r.json(), { ok: false, error: 'Ya empezaste este pago. Para cambiar la forma de pago, vuelve a elegir tu hora.', motivo: 'forma_fija' });
  assert.deepEqual(await filas(d), antes);
  assert.equal(d.creadas.length, 0);
  assert.equal(d.prefs.length, 1);
  // Al revés: empezó el mensual y pide pagar todo.
  const d2 = depsMp();
  const t2 = (await (await apartarPareja(d2, { forma: undefined })).json()).token;
  assert.equal((await pagarPareja(d2, t2, { forma: 'mensual', acepto_suscripcion: true })).status, 200);
  const antes2 = await filas(d2);
  const r2 = await pagarPareja(d2, t2, { forma: 'completo' });
  assert.equal(r2.status, 409);
  assert.equal((await r2.json()).motivo, 'forma_fija');
  assert.deepEqual(await filas(d2), antes2);
  assert.equal(d2.prefs.length, 0);
  // Basta con que una de las dos ya no esté apartada.
  const d3 = depsMp();
  const t3 = (await (await apartarPareja(d3, { forma: undefined })).json()).token;
  const [, b3] = await filas(d3);
  await d3.db.prepare(`UPDATE reservas SET estado = 'pagando' WHERE id = ?1`).bind(b3.id).run();
  const antes3 = await filas(d3);
  const r3 = await pagarPareja(d3, t3, { forma: 'mensual', acepto_suscripcion: true });
  assert.equal(r3.status, 409);
  assert.equal((await r3.json()).motivo, 'forma_fija');
  assert.deepEqual(await filas(d3), antes3);
  assert.equal((await estadoPareja(d3, t3)).forma_fija, true);
});

test('pareja: forma mensual cuando no se puede → 400 con los mensajes de /apartar y ninguna fila cambia', async () => {
  // Pago mensual cerrado.
  let d = depsMp();
  let token = (await (await apartarPareja(d, { forma: undefined })).json()).token;
  let antes = await filas(d);
  let r = await handlePagar(post('/api/reservas/pagar', { ...CUERPO, token, forma: 'mensual', acepto_suscripcion: true }), SIN_MENSUAL, d);
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error, 'El pago mensual todavía no está disponible.');
  assert.deepEqual(await filas(d), antes);
  // El mes suelto de pareja no tiene cobro mensual.
  d = depsMp();
  token = (await (await apartarPareja(d, { producto: 'pareja_mes', duracion: 1, forma: undefined })).json()).token;
  antes = await filas(d);
  r = await pagarPareja(d, token, { forma: 'mensual', acepto_suscripcion: true });
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error, 'El plan de 1 mes se paga una sola vez, sin cobro automático.');
  assert.deepEqual(await filas(d), antes);
  assert.equal(d.creadas.length, 0);
  // Con datos inválidos tampoco se cambia la forma.
  d = depsMp();
  token = (await (await apartarPareja(d, { forma: undefined })).json()).token;
  antes = await filas(d);
  r = await pagarPareja(d, token, { forma: 'mensual', acepto_suscripcion: true, p2: { ...P2, documento: '' } });
  assert.equal(r.status, 400);
  assert.deepEqual(await filas(d), antes);
});

test('pareja: pagar con la misma forma que la guardada o con un valor raro es lo de hoy', async () => {
  for (const forma of ['completo', 'transferencia', 'cuotas', null]) {
    const d = depsMp();
    const { token } = await (await apartarPareja(d, { forma: undefined })).json();
    assert.equal((await pagarPareja(d, token, { forma })).status, 200, String(forma));
    assert.deepEqual(await formasFilas(d), [['completo', 97500, 'pagando'], ['completo', 97500, 'pagando']]);
    assert.equal(d.prefs[0].montoCentimos, 195000);
  }
});

test('pareja: pagar con otra forma con el token de la reserva 2 cambia las dos', async () => {
  const d = depsMp();
  await apartarPareja(d, { forma: undefined });
  const [, b] = await filas(d);
  const r = await pagarPareja(d, b.token, { forma: 'mensual', acepto_suscripcion: true });
  assert.equal(r.status, 200);
  assert.deepEqual(await formasFilas(d), [['mensual', 32500, 'pagando'], ['mensual', 32500, 'pagando']]);
  assert.equal(d.creadas[0].cuotaCentimos, 65000);
});

test('pareja: dos pagos a la vez con formas distintas, el que llega tarde recibe 409 y no abre nada con otro monto', async () => {
  const d = depsMp();
  const { token } = await (await apartarPareja(d, { forma: undefined })).json();
  // Justo antes de que este pago (completo) guarde los datos, otro pago de la misma pareja deja fijada la forma mensual.
  const batch = d.db.batch;
  let colado = false;
  d.db.batch = async (s) => {
    if (!colado) {
      colado = true;
      await d.db.prepare(`UPDATE reservas SET forma_pago = 'mensual', monto_centimos = 32500`).run();
    }
    return batch(s);
  };
  const r = await pagarPareja(d, token, { forma: 'completo' });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).motivo, 'forma_fija');
  assert.equal(d.prefs.length, 0);
  assert.equal(d.creadas.length, 0);
  assert.deepEqual((await formasFilas(d)).map((f) => [f[0], f[1]]), [['mensual', 32500], ['mensual', 32500]]);
});
