// Plan Parejas, cobro mensual: salida de una persona (tarea 7). Datos inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import * as sus from './repo.mjs';
import { condicionesSuscripcion } from './calculo.mjs';
import { personasDe, cotizarSalida, salirUno, limiteTraspaso, traspasoHecho, vencerTraspasos } from './pareja.mjs';
import { procesarPagoPenalidad } from './penalidad.mjs';
import { handleSuscripcionCancelar, handleRevisionCobros } from '../handlers/suscripciones.mjs';
import { handleEquipoSuscripcionTraspaso } from '../handlers/equipo-suscripciones.mjs';
import { crearMp } from '../reservas/mercadopago.mjs';

const t0 = new Date('2026-12-04T15:00:00Z');
const env = { PUBLIC_SITE_URL: 'https://www.ajlnutricion.com', MP_CAMBIO_MONTO: '1',
  CORREOS_EQUIPO: JSON.stringify({ romina: 'r@x.pe', irene: 'i@x.pe', alejandro: 'a@x.pe' }) };
const DNI = '40000001';

function deps() {
  const montos = []; const prefs = []; const canceladas = []; const correos = [];
  return { db: d1DePrueba(), ahora: () => t0, montos, prefs, canceladas, correos,
    sendEmail: async (c) => { correos.push(c); return true; },
    mp: {
      actualizarMonto: async (id, c) => { montos.push([id, c]); },
      crearPreferencia: async (a) => { prefs.push(a); return { id: 'pref', init_point: 'https://mp/pen' }; },
      cancelarSuscripcion: async (id) => { canceladas.push(id); },
      // El siguiente cobro, en un mes.
      obtenerSuscripcion: async (id) => ({ id, status: 'authorized', next_payment_date: '2027-01-04T15:00:00.000-05:00' }),
    } };
}

// Pareja A (rA, orden 1, Ana) y B (rB, orden 2, Beto); paga `paga` (1, 2 o null: otra persona).
async function montar(d, { producto = 'pareja_constancia', cobros = 1, paga = 1 } = {}) {
  const cliente = (id, nombre, esPagador) => d.db.prepare(
    'INSERT INTO clientes (id, nombre, creado_en, paciente_es_pagador) VALUES (?1, ?2, ?3, ?4)').bind(id, nombre, t0.toISOString(), esPagador ? 1 : 0).run();
  await cliente('c1', 'Ana Prueba', paga === 1);
  await cliente('c2', 'Beto Prueba', paga === 2);
  const reserva = (id, orden, clienteId) => d.db.prepare(
    `INSERT INTO reservas (id, token, producto, duracion_meses, monto_centimos, peso_tope, nutricionista_id, inicio_utc, fecha_lima, modalidad,
       estado, creado_en, actualizado_en, cliente_id, pareja_id, pareja_orden, forma_pago)
     VALUES (?1, ?2, ?3, 3, 0, 1, 'nico', ?7, '2026-12-10', 'presencial', 'confirmada', ?4, ?4, ?5, 'rA', ?6, 'mensual')`,
  ).bind(id, `t${id}`, producto, t0.toISOString(), clienteId, orden, `2026-12-10T1${4 + orden}:00:00Z`).run();
  await reserva('rA', 1, 'c1');
  await reserva('rB', 2, 'c2');
  const c = condicionesSuscripcion(producto, 3);
  await sus.crear(d.db, { id: 'm1', token: 'tm', reserva_id: 'rA', nombre: 'Ana Prueba', email: 'ana@x.pe', dni: DNI, whatsapp: '999000111',
    producto, duracion_meses: 3, cuota_centimos: c.cuota_centimos, precio_mes_centimos: c.precio_mes_centimos, precio_3m_centimos: null,
    estado: 'activa', cobros_aprobados: cobros, mp_preapproval_id: 'pre1', personas: 2, creado_en: t0.toISOString() });
  return sus.porId(d.db, 'm1');
}

const get = (q) => new Request(`https://x.test/api/suscripciones/cancelar?${q}`);
const post = (b) => new Request('https://x.test/api/suscripciones/cancelar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
const cancelar = async (d, b) => handleSuscripcionCancelar(post({ s: 'tm', ...b }), env, d);
const hijas = async (d) => (await d.db.prepare("SELECT * FROM suscripciones WHERE pareja_de = 'm1' ORDER BY creado_en").all()).results;

test('sale la persona 2 tras 1 cobro: hija cancelada con 9500 pendiente en el documento de quien paga; madre 32500/42000 y personas 1; MP recibe 32500', async () => {
  const d = deps();
  await montar(d);
  const r = await cancelar(d, { pagar: false, quien: 2 });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.ok, true);
  assert.equal(j.penalidad_centimos, 9500);
  assert.equal(j.cuota_centimos, 32500);
  assert.deepEqual(d.montos, [['pre1', 32500]]);
  const [h] = await hijas(d);
  assert.equal(h.estado, 'cancelada');
  assert.equal(h.motivo_cancelacion, 'paciente_boton');
  assert.equal(h.reserva_id, 'rB');
  assert.equal(h.penalidad_centimos, 9500);
  assert.equal(h.penalidad_estado, 'pendiente');
  assert.equal(h.cobros_aprobados, 1); // los cobros de quien sale quedan congelados en la hija
  assert.equal(h.personas, 1);
  assert.equal(h.cuota_centimos, 32500);
  assert.equal(h.precio_mes_centimos, 42000);
  assert.equal(h.dni, DNI);
  assert.equal(h.email, 'ana@x.pe');
  assert.equal(h.mp_preapproval_id, null);
  assert.ok(h.token && h.token !== 'tm');
  assert.equal((await sus.deudaPorDni(d.db, DNI)).id, h.id);
  const m = await sus.porId(d.db, 'm1');
  assert.equal(m.estado, 'activa');
  assert.equal(m.cuota_centimos, 32500);
  assert.equal(m.precio_mes_centimos, 42000);
  assert.equal(m.personas, 1);
  assert.equal(m.cobros_aprobados, 1);
  assert.deepEqual(d.canceladas, []);
  // Un correo a quien paga y un aviso al equipo.
  assert.equal(d.correos.length, 2);
  const alPagador = d.correos.find((c) => c.to === 'ana@x.pe');
  assert.match(alPagador.subject, /Beto/);
  assert.match(alPagador.html, /S\/325/);
  assert.match(alPagador.html, /S\/95/);
  assert.ok(alPagador.html.includes(`/suscripcion/cancelar/?s=${h.token}`));
  const equipo = d.correos.find((c) => Array.isArray(c.to));
  assert.match(equipo.subject, /Beto/);
});

test('Acompañamiento tras 2 cobros: 29000', async () => {
  const d = deps();
  const s = await montar(d, { producto: 'pareja_acompanamiento', cobros: 2 });
  assert.equal(cotizarSalida(s, 1).penalidad_centimos, 29000);
  const r = await cancelar(d, { pagar: false, quien: 1 });
  assert.equal(r.status, 200);
  const [h] = await hijas(d);
  assert.equal(h.reserva_id, 'rA');
  assert.equal(h.penalidad_centimos, 29000);
  assert.deepEqual(d.montos, [['pre1', 27500]]);
  assert.equal((await sus.porId(d.db, 'm1')).cuota_centimos, 27500);
});

test('desde el 3.er cobro: sin penalidad', async () => {
  const d = deps();
  const s = await montar(d, { cobros: 3 });
  assert.equal(cotizarSalida(s, 2).penalidad_centimos, 0);
  assert.equal((await cancelar(d, { pagar: true, quien: 2 })).status, 200);
  const [h] = await hijas(d);
  assert.equal(h.penalidad_centimos, 0);
  assert.equal(h.penalidad_estado, 'no_aplica');
  assert.equal(d.prefs.length, 0); // sin penalidad no se abre Mercado Pago aunque pida pagar
  assert.equal(await sus.deudaPorDni(d.db, DNI), null);
});

test('Mercado Pago rechaza el cambio de monto: 502 y ni la madre ni la hija cambian', async () => {
  const d = deps();
  const antes = await montar(d);
  d.mp.actualizarMonto = async () => { throw new Error('Mercado Pago suscripción 400'); };
  const r = await cancelar(d, { pagar: true, quien: 2 });
  assert.equal(r.status, 502);
  assert.equal((await r.json()).ok, false);
  assert.deepEqual(await sus.porId(d.db, 'm1'), antes);
  assert.deepEqual(await hijas(d), []);
  assert.equal(d.prefs.length, 0);
  assert.equal(d.correos.length, 0);
  // Y puede reintentar: si Mercado Pago acepta, sale.
  d.mp.actualizarMonto = async (id, c) => { d.montos.push([id, c]); };
  assert.equal((await cancelar(d, { pagar: false, quien: 2 })).status, 200);
  assert.equal((await hijas(d)).length, 1);
});

test('salen las dos tras 1 cobro: 19000 en una sola cancelación', async () => {
  const d = deps();
  const s = await montar(d);
  assert.equal(cotizarSalida(s, 'ambos').penalidad_centimos, 19000);
  const j = await (await cancelar(d, { pagar: false, quien: 'ambos' })).json();
  assert.deepEqual(j, { ok: true, cancelada: true, penalidad_centimos: 19000 });
  const m = await sus.porId(d.db, 'm1');
  assert.equal(m.estado, 'cancelada');
  assert.equal(m.penalidad_estado, 'pendiente');
  assert.deepEqual(d.canceladas, ['pre1']);
  assert.deepEqual(d.montos, []);
  assert.deepEqual(await hijas(d), []);
});

test('después sale la que quedaba: solo sus 9500', async () => {
  const d = deps();
  await montar(d);
  assert.equal((await cancelar(d, { pagar: false, quien: 2 })).status, 200);
  const g = await (await handleSuscripcionCancelar(get('s=tm'), env, d)).json();
  assert.deepEqual(g.pareja.personas.map((p) => [p.orden, p.sigue, p.penalidad_centimos]), [[1, true, 9500], [2, false, 0]]);
  assert.equal(g.pareja.ambos_penalidad_centimos, 9500);
  const j = await (await cancelar(d, { pagar: false, quien: 1 })).json();
  assert.deepEqual(j, { ok: true, cancelada: true, penalidad_centimos: 9500 });
  assert.deepEqual(d.canceladas, ['pre1']);
  assert.equal(d.montos.length, 1); // la segunda salida no baja el monto: cancela
  const m = await sus.porId(d.db, 'm1');
  assert.equal(m.estado, 'cancelada');
  assert.equal(m.penalidad_centimos, 9500);
  assert.equal((await hijas(d)).length, 1);
});

test('pagar=true devuelve la url de Mercado Pago con external_reference pen-<id de la hija>', async () => {
  const d = deps();
  await montar(d);
  const j = await (await cancelar(d, { pagar: true, quien: 2 })).json();
  const [h] = await hijas(d);
  assert.equal(j.url, 'https://mp/pen');
  assert.equal(d.prefs.length, 1);
  assert.equal(d.prefs[0].reservaId, `pen-${h.id}`);
  assert.equal(d.prefs[0].montoCentimos, 9500);
  assert.equal(d.prefs[0].urlRetorno, `https://www.ajlnutricion.com/suscripcion/cancelar/?s=${h.token}&pago=1`);
});

test('pagar la penalidad de la hija la marca pagada y deudaPorDni deja de bloquear', async () => {
  const d = deps();
  await montar(d);
  await cancelar(d, { pagar: true, quien: 2 });
  const [h] = await hijas(d);
  assert.ok(await sus.deudaPorDni(d.db, DNI));
  const res = await procesarPagoPenalidad(d, env, { id: 777, external_reference: `pen-${h.id}`, status: 'approved', currency_id: 'PEN', transaction_amount: 95 });
  assert.equal(res.estado, 'pagada');
  assert.equal((await sus.porId(d.db, h.id)).penalidad_estado, 'pagada');
  assert.equal(await sus.deudaPorDni(d.db, DNI), null);
  assert.equal((await sus.porId(d.db, 'm1')).estado, 'activa'); // la otra persona sigue
});

test('quien = 2 cuando ya salió → 409', async () => {
  const d = deps();
  const s = await montar(d);
  assert.equal((await cancelar(d, { pagar: false, quien: 2 })).status, 200);
  assert.equal((await cancelar(d, { pagar: false, quien: 2 })).status, 409);
  assert.equal((await salirUno(d, env, await sus.porId(d.db, 'm1'), { orden: 2, pagar: false })).status, 409);
  assert.equal((await hijas(d)).length, 1);
  assert.equal(d.montos.length, 1);
  assert.equal((await cancelar(d, { pagar: false, quien: 3 })).status, 400);
  assert.ok(s);
});

test('cobro fallido con las dos dentro: la penalidad es la de las dos (19000)', async () => {
  const d = deps();
  await montar(d);
  const res = await sus.cancelar(d.db, { id: 'm1', motivo: 'cobro_fallido', ahora: t0 });
  assert.equal(res.penalidad_centimos, 19000);
  assert.equal((await sus.porId(d.db, 'm1')).estado, 'cobro_fallido');
});

test('GET de pareja: personas, penalidades, quién paga y traspaso', async () => {
  const d = deps();
  await montar(d, { paga: 2 });
  const j = await (await handleSuscripcionCancelar(get('s=tm'), env, d)).json();
  assert.equal(j.modo, 'activa');
  assert.equal(j.penalidad_centimos, 19000);
  assert.deepEqual(j.pareja, {
    personas: [{ orden: 1, nombre: 'Ana', sigue: true, penalidad_centimos: 9500 }, { orden: 2, nombre: 'Beto', sigue: true, penalidad_centimos: 9500 }],
    ambos_penalidad_centimos: 19000, solo_ambos: false, motivo_solo_ambos: null, puede_traspaso: true, salida_por_traspaso: false,
    traspaso_limite: '2027-01-03T20:00:00.000Z', traspaso_estado: null, quien_paga_orden: 2,
  });
  const ps = await personasDe(d.db, await sus.porId(d.db, 'm1'));
  assert.deepEqual(ps.map((p) => [p.orden, p.reserva_id, p.sigue, p.hija]), [[1, 'rA', true, null], [2, 'rB', true, null]]);
});

test('GET de pareja que paga otra persona: quien_paga_orden null y sin traspaso', async () => {
  const d = deps();
  await montar(d, { paga: null });
  const j = await (await handleSuscripcionCancelar(get('s=tm'), env, d)).json();
  assert.equal(j.pareja.quien_paga_orden, null);
  assert.equal(j.pareja.puede_traspaso, false);
});

test('la hija se abre con su propio link como una deuda individual', async () => {
  const d = deps();
  await montar(d);
  await cancelar(d, { pagar: false, quien: 2 });
  const [h] = await hijas(d);
  const j = await (await handleSuscripcionCancelar(get(`s=${h.token}`), env, d)).json();
  assert.equal(j.modo, 'deuda');
  assert.equal(j.penalidad_centimos, 9500);
  assert.equal(j.pareja, undefined);
});

test('mp.actualizarMonto: PUT /preapproval/{id} con el monto nuevo; lanza si no es 2xx', async () => {
  const llamadas = [];
  let status = 200;
  const mp = crearMp({ MP_ACCESS_TOKEN: 'x' }, async (url, init) => {
    llamadas.push({ url, init });
    return new Response(status === 200 ? '{}' : 'no', { status });
  });
  await mp.actualizarMonto('pre1', 32500);
  assert.equal(llamadas[0].url, 'https://api.mercadopago.com/preapproval/pre1');
  assert.equal(llamadas[0].init.method, 'PUT');
  assert.deepEqual(JSON.parse(llamadas[0].init.body), { auto_recurring: { transaction_amount: 325, currency_id: 'PEN' } });
  status = 400;
  await assert.rejects(() => mp.actualizarMonto('pre1', 32500));
});

// ─── Tarea 8: traspaso a una membresía propia ───────────────────────────────

const LIMITE = '2027-01-03T20:00:00.000Z'; // next_payment_date (2027-01-04 15:00 en Lima) − 24 h
const pendientes = async (d) => (await d.db.prepare(
  "SELECT COALESCE(SUM(penalidad_centimos), 0) AS n FROM suscripciones WHERE dni = ?1 AND penalidad_estado = 'pendiente'").bind(DNI).first()).n;
const equipo = (d, b, acceso = { ok: true, email: 'romina@x.pe' }) => handleEquipoSuscripcionTraspaso(
  new Request('https://x.test/api/equipo/suscripciones-traspaso', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }),
  env, { ...d, acceso: async () => acceso });

test('traspaso: madre pendiente con límite 24 h antes de next_payment_date', async () => {
  const d = deps();
  await montar(d);
  const r = await cancelar(d, { pagar: false, quien: 1, traspaso: true });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.traspaso, true);
  assert.equal(j.traspaso_limite, LIMITE);
  assert.equal(j.penalidad_centimos, 9500);
  assert.deepEqual(d.montos, []); // no toca el monto en Mercado Pago
  assert.deepEqual(d.canceladas, []);
  const [h] = await hijas(d);
  assert.equal(h.reserva_id, 'rA');
  assert.equal(h.penalidad_centimos, 9500);
  assert.equal(h.penalidad_estado, 'pendiente');
  const m = await sus.porId(d.db, 'm1');
  assert.equal(m.estado, 'activa');
  assert.equal(m.personas, 1);
  assert.equal(m.cuota_centimos, 32500);
  assert.equal(m.traspaso_estado, 'pendiente');
  assert.equal(m.traspaso_limite, LIMITE);
  // Correo a quien paga y aviso al equipo: quién sigue, su cuota, los cobros que faltan y el límite.
  assert.equal(d.correos.length, 2);
  const alPagador = d.correos.find((c) => c.to === 'ana@x.pe');
  assert.match(alPagador.subject, /Beto/);
  assert.match(alPagador.html, /membresía/);
  assert.match(alPagador.html, /S\/95/);
  const eq = d.correos.find((c) => Array.isArray(c.to));
  assert.match(eq.subject, /Traspaso/);
  assert.match(eq.subject, /Beto/);
  assert.match(eq.html, /S\/325/);
  assert.match(eq.html, /2 cobros/);
  assert.match(eq.html, /3 de enero/);
});

test('traspaso cuando Mercado Pago no responde: usa sus_proximo', async () => {
  const d = deps();
  const s = await montar(d);
  d.mp.obtenerSuscripcion = async () => { throw new Error('Mercado Pago 500'); };
  await d.db.prepare("INSERT INTO sus_proximo (clave, fecha, actualizado_en) VALUES ('s:m1', '2027-01-05T10:00:00.000Z', ?1)").bind(t0.toISOString()).run();
  assert.equal(await limiteTraspaso(d, s), '2027-01-04T10:00:00.000Z');
  assert.equal((await cancelar(d, { pagar: false, quien: 1, traspaso: true })).status, 200);
  assert.equal((await sus.porId(d.db, 'm1')).traspaso_limite, '2027-01-04T10:00:00.000Z');
  // Sin sus_proximo: el último cobro + 1 mes − 24 h.
  const d2 = deps();
  await montar(d2);
  d2.mp.obtenerSuscripcion = async () => ({ status: 'authorized' });
  await d2.db.prepare("UPDATE suscripciones SET ultimo_cobro_en = '2026-12-02T12:00:00.000Z' WHERE id = 'm1'").run();
  assert.equal(await limiteTraspaso(d2, await sus.porId(d2.db, 'm1')), '2027-01-01T12:00:00.000Z');
});

test('traspaso hecho: cancela la original sin penalidad', async () => {
  const d = deps();
  await montar(d);
  await cancelar(d, { pagar: false, quien: 1, traspaso: true });
  assert.equal((await equipo(d, { id: 'm1' }, { ok: false })).status, 401);
  const r = await equipo(d, { id: 'm1' });
  assert.equal(r.status, 200);
  assert.deepEqual(d.canceladas, ['pre1']);
  const m = await sus.porId(d.db, 'm1');
  assert.equal(m.estado, 'cancelada');
  assert.equal(m.motivo_cancelacion, 'equipo');
  assert.equal(m.penalidad_estado, 'no_aplica');
  assert.equal(m.penalidad_centimos, 0);
  assert.equal(m.traspaso_estado, 'hecho');
  assert.equal(m.traspaso_marcado_por, 'romina@x.pe');
  assert.equal(await pendientes(d), 9500); // solo la de quien se retiró
  // Dos veces: 409 y Mercado Pago no se llama otra vez. Y vencer no la toca.
  assert.equal((await equipo(d, { id: 'm1' })).status, 409);
  assert.deepEqual(d.canceladas, ['pre1']);
  assert.equal(await vencerTraspasos(d, env, new Date('2027-02-01T00:00:00Z')), 0);
  assert.equal((await equipo(d, { id: 'nada' })).status, 404);
});

test('traspaso hecho: si Mercado Pago no cancela, la web ya la dio por cerrada y avisa al equipo para cancelarla a mano', async () => {
  const d = deps();
  await montar(d);
  await cancelar(d, { pagar: false, quien: 1, traspaso: true });
  d.correos.length = 0;
  d.mp.cancelarSuscripcion = async () => { throw new Error('Mercado Pago 500'); };
  assert.equal((await equipo(d, { id: 'm1' })).status, 200);
  const m = await sus.porId(d.db, 'm1');
  assert.deepEqual([m.estado, m.traspaso_estado, m.penalidad_estado, m.penalidad_centimos], ['cancelada', 'hecho', 'no_aplica', 0]);
  const alerta = d.correos.find((c) => Array.isArray(c.to));
  assert.match(alerta.subject, /Cancelar a mano/);
  assert.equal(await pendientes(d), 9500);
});

test('traspaso hecho: D1 se escribe antes de cancelar en Mercado Pago (un aviso «cancelled» que llega antes no cobra penalidad)', async () => {
  const d = deps();
  await montar(d);
  await cancelar(d, { pagar: false, quien: 1, traspaso: true });
  // El webhook de Mercado Pago llega mientras se cancela: hace lo mismo que procesarPreapproval con «cancelled».
  d.mp.cancelarSuscripcion = async (id) => {
    d.canceladas.push(id);
    await sus.cancelar(d.db, { id: 'm1', motivo: 'paciente_mp', ahora: t0 });
  };
  assert.equal((await equipo(d, { id: 'm1' })).status, 200);
  const m = await sus.porId(d.db, 'm1');
  assert.deepEqual([m.estado, m.motivo_cancelacion, m.traspaso_estado, m.penalidad_estado, m.penalidad_centimos], ['cancelada', 'equipo', 'hecho', 'no_aplica', 0]);
  assert.deepEqual(d.canceladas, ['pre1']);
  assert.equal(await pendientes(d), 9500); // solo la de quien se retiró
});

test('traspaso vencido: cancela la original y suma 9500 en el documento de quien paga', async () => {
  const d = deps();
  await montar(d);
  await cancelar(d, { pagar: false, quien: 1, traspaso: true });
  d.correos.length = 0;
  assert.equal(await pendientes(d), 9500);
  assert.equal(await vencerTraspasos(d, env, new Date(Date.parse(LIMITE) + 60000)), 1);
  const m = await sus.porId(d.db, 'm1');
  assert.equal(m.estado, 'cancelada');
  assert.equal(m.penalidad_centimos, 9500);
  assert.equal(m.penalidad_estado, 'pendiente');
  assert.equal(m.traspaso_estado, 'vencido');
  assert.deepEqual(d.canceladas, ['pre1']);
  assert.equal(await pendientes(d), 19000);
  const alPagador = d.correos.find((c) => c.to === 'ana@x.pe');
  assert.match(alPagador.html, /S\/95/);
  const eq = d.correos.find((c) => Array.isArray(c.to));
  assert.match(eq.subject, /venció/);
  // Idempotente: otra vuelta no cancela ni avisa de nuevo.
  assert.equal(await vencerTraspasos(d, env, new Date(Date.parse(LIMITE) + 120000)), 0);
  assert.deepEqual(d.canceladas, ['pre1']);
  assert.equal(d.correos.length, 2);
  assert.equal((await equipo(d, { id: 'm1' })).status, 409);
});

test('traspaso cuando paga otra persona → 409', async () => {
  const d = deps();
  const antes = await montar(d, { paga: null });
  assert.equal((await cancelar(d, { pagar: false, quien: 1, traspaso: true })).status, 409);
  // Tampoco si quien se retira no es quien paga.
  const d2 = deps();
  await montar(d2, { paga: 1 });
  assert.equal((await cancelar(d2, { pagar: false, quien: 2, traspaso: true })).status, 409);
  for (const x of [d, d2]) {
    assert.deepEqual(await hijas(x), []);
    assert.deepEqual(x.montos, []);
  }
  assert.deepEqual(await sus.porId(d.db, 'm1'), antes);
});

test('paga el paciente 2 y se retira: se ofrece y funciona igual', async () => {
  const d = deps();
  await montar(d, { paga: 2 });
  const g = await (await handleSuscripcionCancelar(get('s=tm'), env, d)).json();
  assert.equal(g.pareja.quien_paga_orden, 2);
  assert.equal(g.pareja.puede_traspaso, true);
  assert.equal(g.pareja.traspaso_limite, LIMITE);
  assert.equal((await cancelar(d, { pagar: false, quien: 1, traspaso: true })).status, 409);
  const r = await cancelar(d, { pagar: true, quien: 2, traspaso: true });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).url, 'https://mp/pen');
  const [h] = await hijas(d);
  assert.equal(h.reserva_id, 'rB');
  assert.equal(d.prefs[0].reservaId, `pen-${h.id}`);
  const m = await sus.porId(d.db, 'm1');
  assert.equal(m.traspaso_estado, 'pendiente');
  assert.deepEqual(d.montos, []);
  const eq = d.correos.find((c) => Array.isArray(c.to));
  assert.match(eq.subject, /Ana/); // sigue Ana: a ella va la membresía nueva
});

test('con MP_CAMBIO_MONTO apagado, salir uno va por traspaso y no llama a actualizarMonto', async () => {
  const d = deps();
  await montar(d, { paga: 1 });
  const off = { ...env, MP_CAMBIO_MONTO: '0' };
  const g = await (await handleSuscripcionCancelar(get('s=tm'), off, d)).json();
  assert.equal(g.pareja.salida_por_traspaso, true);
  assert.equal(g.pareja.traspaso_limite, LIMITE);
  // Sale quien no paga: la que sigue (quien paga) recibe la membresía nueva.
  const r = await handleSuscripcionCancelar(post({ s: 'tm', pagar: false, quien: 2 }), off, d);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).traspaso, true);
  assert.deepEqual(d.montos, []);
  const m = await sus.porId(d.db, 'm1');
  assert.equal(m.traspaso_estado, 'pendiente');
  assert.equal(m.personas, 1);
  const [h] = await hijas(d);
  assert.equal(h.reserva_id, 'rB');
  const eq = d.correos.find((c) => Array.isArray(c.to));
  assert.match(eq.subject, /Ana/);
  // A quien paga (Ana, que sigue) se le habla de su propia membresía.
  const alPagador = d.correos.find((c) => c.to === 'ana@x.pe');
  assert.match(alPagador.subject, /pasas a una membresía propia/);
  assert.match(alPagador.html, /Autorízala antes del/);
  // Con «otra persona» pagando también va por traspaso.
  const d2 = deps();
  await montar(d2, { paga: null });
  assert.equal((await handleSuscripcionCancelar(post({ s: 'tm', pagar: false, quien: 1 }), off, d2)).status, 200);
  assert.equal((await sus.porId(d2.db, 'm1')).traspaso_estado, 'pendiente');
  assert.deepEqual(d2.montos, []);
});

test('vencerTraspasos no toca las de límite futuro', async () => {
  const d = deps();
  await montar(d);
  await cancelar(d, { pagar: false, quien: 1, traspaso: true });
  assert.equal(await vencerTraspasos(d, env, new Date(Date.parse(LIMITE) - 60000)), 0);
  const m = await sus.porId(d.db, 'm1');
  assert.equal(m.estado, 'activa');
  assert.equal(m.traspaso_estado, 'pendiente');
  assert.deepEqual(d.canceladas, []);
});

test('el cron de 15 min vence los traspasos', async () => {
  const d = deps();
  await montar(d);
  await cancelar(d, { pagar: false, quien: 1, traspaso: true });
  d.mp.listarSuscripcionesVigentes = async () => [];
  d.ahora = () => new Date(Date.parse(LIMITE) + 60000);
  const r = await handleRevisionCobros(new Request('https://x.test/api/suscripciones/revision', { method: 'POST', headers: { Authorization: 'Bearer tok' } }),
    { ...env, RESUMEN_TOKEN: 'tok' }, d);
  assert.equal((await r.json()).traspasos_vencidos, 1);
  assert.equal((await sus.porId(d.db, 'm1')).traspaso_estado, 'vencido');
});

test('a menos de 24 h del siguiente cobro no se ofrece el traspaso: 409 sin tocar nada', async () => {
  const d = deps();
  const antes = await montar(d);
  d.mp.obtenerSuscripcion = async () => ({ status: 'authorized', next_payment_date: '2026-12-05T10:00:00.000Z' });
  assert.equal((await (await handleSuscripcionCancelar(get('s=tm'), env, d)).json()).pareja.puede_traspaso, false);
  // Con MP_CAMBIO_MONTO apagado, toda salida de una persona es traspaso: solo queda cancelar las dos.
  const tarde = (await (await handleSuscripcionCancelar(get('s=tm'), { ...env, MP_CAMBIO_MONTO: '0' }, d)).json()).pareja;
  assert.deepEqual([tarde.solo_ambos, tarde.motivo_solo_ambos], [true, 'tarde']);
  assert.equal((await cancelar(d, { pagar: false, quien: 1, traspaso: true })).status, 409);
  assert.deepEqual(await sus.porId(d.db, 'm1'), antes);
  assert.deepEqual(await hijas(d), []);
});

// ─── Arrastrado de la revisión de la tarea 7 ────────────────────────────────

test('plan en pendiente: solo se puede cancelar para las dos (GET y POST coinciden)', async () => {
  const d = deps();
  await montar(d, { paga: 1 });
  await d.db.prepare("UPDATE suscripciones SET estado = 'pendiente', cobros_aprobados = 0 WHERE id = 'm1'").run();
  const g = await (await handleSuscripcionCancelar(get('s=tm'), env, d)).json();
  assert.equal(g.pareja.solo_ambos, true);
  assert.equal(g.pareja.motivo_solo_ambos, 'primer_cobro');
  assert.equal(g.pareja.puede_traspaso, false);
  const r = await cancelar(d, { pagar: false, quien: 2 });
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /Antes del primer cobro/);
  // Activa sin preapproval: otro mensaje, preciso.
  const d2 = deps();
  await montar(d2);
  await d2.db.prepare("UPDATE suscripciones SET mp_preapproval_id = NULL WHERE id = 'm1'").run();
  const g2 = (await (await handleSuscripcionCancelar(get('s=tm'), env, d2)).json()).pareja;
  assert.deepEqual([g2.solo_ambos, g2.motivo_solo_ambos], [true, 'sin_cobro']);
  const r2 = await cancelar(d2, { pagar: false, quien: 2 });
  assert.equal(r2.status, 409);
  assert.doesNotMatch((await r2.json()).error, /Antes del primer cobro/);
  // Activa con las dos dentro: no es solo_ambos.
  const d3 = deps();
  await montar(d3);
  const g3 = (await (await handleSuscripcionCancelar(get('s=tm'), env, d3)).json()).pareja;
  assert.deepEqual([g3.solo_ambos, g3.motivo_solo_ambos], [false, null]);
});

test('si el batch falla tras bajar el monto, vuelve al de las dos solo si la madre sigue con dos personas', async () => {
  // a) El batch lanza sin escribir nada: Mercado Pago vuelve a 65000.
  const d = deps();
  await montar(d);
  const batch = d.db.batch;
  d.db.batch = async () => { throw new Error('D1 caído'); };
  assert.equal((await cancelar(d, { pagar: false, quien: 2 })).status, 503);
  assert.deepEqual(d.montos, [['pre1', 32500], ['pre1', 65000]]);
  // b) El batch escribió (o ganó otra salida) y luego lanza: la madre ya tiene una persona, no se restaura.
  const d2 = deps();
  await montar(d2);
  const real = d2.db.batch;
  d2.db.batch = async (s) => { await real(s); throw new Error('se cortó la respuesta'); };
  const r = await cancelar(d2, { pagar: false, quien: 2 });
  assert.equal(r.status, 409);
  assert.deepEqual(d2.montos, [['pre1', 32500]]);
  assert.equal((await sus.porId(d2.db, 'm1')).personas, 1);
  assert.ok(batch);
});

test('dos salidas simultáneas de la persona 2: una hija, madre 32500/personas 1 y Mercado Pago solo recibe 32500', async () => {
  const d = deps();
  await montar(d);
  const rs = await Promise.all([cancelar(d, { pagar: false, quien: 2 }), cancelar(d, { pagar: false, quien: 2 })]);
  assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await hijas(d)).length, 1);
  const m = await sus.porId(d.db, 'm1');
  assert.equal(m.cuota_centimos, 32500);
  assert.equal(m.personas, 1);
  assert.ok(d.montos.length >= 1);
  assert.ok(d.montos.every(([id, c]) => id === 'pre1' && c === 32500));
});

// ─── Traspaso implícito (Mercado Pago no deja bajar el monto) ────────────────

test('traspaso implícito vencido (MP_CAMBIO_MONTO apagado): se cancela sin penalidad nueva y los correos no la mencionan', async () => {
  const d = deps();
  await montar(d, { paga: 1 });
  const off = { ...env, MP_CAMBIO_MONTO: '0' };
  assert.equal((await handleSuscripcionCancelar(post({ s: 'tm', pagar: false, quien: 2 }), off, d)).status, 200);
  assert.equal((await sus.porId(d.db, 'm1')).traspaso_explicito, 0);
  // El correo de la salida no amenaza con una segunda penalidad.
  const salida = d.correos.find((c) => c.to === 'ana@x.pe');
  assert.doesNotMatch(salida.html, /salida de las dos/);
  assert.match(salida.html, /termina/);
  const eqSalida = d.correos.find((c) => Array.isArray(c.to));
  assert.doesNotMatch(eqSalida.html, /asume también/);
  d.correos.length = 0;
  assert.equal(await pendientes(d), 9500); // la de Beto, que salió
  assert.equal(await vencerTraspasos(d, off, new Date(Date.parse(LIMITE) + 60000)), 1);
  const m = await sus.porId(d.db, 'm1');
  assert.deepEqual([m.estado, m.traspaso_estado, m.penalidad_centimos, m.penalidad_estado], ['cancelada', 'vencido', 0, 'no_aplica']);
  assert.deepEqual(d.canceladas, ['pre1']);
  assert.equal(await pendientes(d), 9500); // sin segunda penalidad
  const [h] = await hijas(d);
  assert.deepEqual([h.penalidad_centimos, h.penalidad_estado], [9500, 'pendiente']); // la de quien salió no cambia
  const alPagador = d.correos.find((c) => c.to === 'ana@x.pe');
  assert.doesNotMatch(alPagador.html, /penalidad/i);
  assert.match(alPagador.html, /cancelamos el cobro mensual/);
  const eq = d.correos.find((c) => Array.isArray(c.to));
  assert.match(eq.subject, /venció/);
  assert.doesNotMatch(eq.subject, /penalidad/);
  assert.match(eq.html, /sin penalidad/);
});

test('traspaso explícito: queda marcado y al vencer sí suma la segunda penalidad (como hasta ahora)', async () => {
  const d = deps();
  await montar(d);
  await cancelar(d, { pagar: false, quien: 1, traspaso: true });
  assert.equal((await sus.porId(d.db, 'm1')).traspaso_explicito, 1);
  const off = { ...env, MP_CAMBIO_MONTO: '0' };
  assert.equal(await vencerTraspasos(d, off, new Date(Date.parse(LIMITE) + 60000)), 1);
  assert.equal(await pendientes(d), 19000);
});

test('traspaso vencido: «además de la que ya tenías» solo si la primera penalidad sigue pendiente', async () => {
  // La primera sigue pendiente: se nombran las dos.
  const d = deps();
  await montar(d);
  await cancelar(d, { pagar: false, quien: 1, traspaso: true });
  d.correos.length = 0;
  await vencerTraspasos(d, env, new Date(Date.parse(LIMITE) + 60000));
  const a = d.correos.find((c) => c.to === 'ana@x.pe');
  assert.match(a.html, /además de la que ya tenías/);
  assert.match(a.html, /pagarlas antes/);
  // La primera ya está pagada: solo la nueva.
  const d2 = deps();
  await montar(d2);
  await cancelar(d2, { pagar: false, quien: 1, traspaso: true });
  const [h] = await hijas(d2);
  assert.equal(await sus.marcarPenalidadPagada(d2.db, { id: h.id, por: 'romina@x.pe', ahora: t0 }), true);
  d2.correos.length = 0;
  await vencerTraspasos(d2, env, new Date(Date.parse(LIMITE) + 60000));
  const b = d2.correos.find((c) => c.to === 'ana@x.pe');
  assert.match(b.html, /S\/95/);
  assert.doesNotMatch(b.html, /además de la que ya tenías/);
  assert.match(b.html, /pagarla antes/);
});
