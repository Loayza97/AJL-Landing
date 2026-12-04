// Plan Parejas, cobro mensual: salida de una persona (tarea 7). Datos inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import * as sus from './repo.mjs';
import { condicionesSuscripcion } from './calculo.mjs';
import { personasDe, cotizarSalida, salirUno } from './pareja.mjs';
import { procesarPagoPenalidad } from './penalidad.mjs';
import { handleSuscripcionCancelar } from '../handlers/suscripciones.mjs';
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
    ambos_penalidad_centimos: 19000, puede_traspaso: true, quien_paga_orden: 2,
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

test('con MP_CAMBIO_MONTO apagado (o traspaso) no se toca nada: ese camino es de la tarea 8', async () => {
  const d = deps();
  const antes = await montar(d);
  const r = await handleSuscripcionCancelar(post({ s: 'tm', pagar: false, quien: 2 }), { ...env, MP_CAMBIO_MONTO: '0' }, d);
  assert.equal(r.status, 503);
  assert.equal((await cancelar(d, { pagar: false, quien: 1, traspaso: true })).status, 503);
  assert.deepEqual(d.montos, []);
  assert.deepEqual(await sus.porId(d.db, 'm1'), antes);
  assert.deepEqual(await hijas(d), []);
});
