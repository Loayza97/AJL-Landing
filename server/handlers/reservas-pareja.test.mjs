import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';
import { handleHoras, handleApartar, contexto, libresDeBloque } from './reservas.mjs';
import { MAX_RETENCIONES } from '../reservas/constantes.mjs';
import * as repo from '../reservas/repo.mjs';

const t0 = new Date('2026-10-05T15:00:00Z');
const env = { PUBLIC_SITE_URL: 'https://www.ajlnutricion.com', NOTIFICATION_EMAIL: 'equipo@x.pe', MP_WEBHOOK_SECRET: 'sec', RESUMEN_TOKEN: 'tok', SUSCRIPCIONES_ABIERTAS: '1' };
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
