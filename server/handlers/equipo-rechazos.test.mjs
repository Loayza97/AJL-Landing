import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import * as sus from '../suscripciones/repo.mjs';
import { handleEquipoRechazos } from './equipo-rechazos.mjs';
import { motivo } from '../equipo/rechazos.mjs';

const t0 = new Date('2026-12-13T20:00:00Z');
const env = {};
const get = () => new Request('https://x.test/api/equipo/rechazos');
const post = (cuerpo) => new Request('https://x.test/api/equipo/rechazos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });

const pago = (id, fecha, o = {}) => ({ id, date_created: fecha, transaction_amount: 270, status_detail: 'cc_rejected_high_risk', payment_type_id: 'debit_card',
  operation_type: 'regular_payment', card: { last_four_digits: '1111' }, ...o });

function mpFalso({ rechazados = [], aprobados = [], devueltos = [], cobrosDe = {} } = {}) {
  const llamadas = [];
  return {
    llamadas,
    async buscarPagos({ estado }) { llamadas.push(estado); return { rejected: rechazados, approved: aprobados, refunded: devueltos }[estado] ?? []; },
    async buscarCobrosSuscripcion(pre) { llamadas.push(`cobros:${pre}`); return cobrosDe[pre] ?? []; },
  };
}
const deps = (mp, o = {}) => ({ db: d1DePrueba(), ahora: () => t0, mp, acceso: async () => ({ ok: true, email: 'romi@x.pe' }), ...o });
const lista = async (d) => (await handleEquipoRechazos(get(), env, d)).json();

// Una lead de la web con dos suscripciones (el mismo correo) y un plan hecho a mano con un cobro aprobado.
async function sembrar(d) {
  for (const id of ['s1', 's2']) {
    await sus.crear(d.db, { id, token: `t${id}`, producto: 'acompanamiento', duracion_meses: 3, cuota_centimos: 27000, precio_mes_centimos: 32000,
      estado: 'pendiente', nombre: 'Ana Pérez', email: 'Ana@x.pe', whatsapp: '+51999000111', creado_en: t0.toISOString() });
  }
  await sus.registrarCobro(d.db, { suscripcionId: 's1', mpPaymentId: 'r1', estado: 'rejected', detalle: 'cc_rejected_high_risk', montoCentimos: 27000, ahora: t0 });
  await sus.registrarCobro(d.db, { suscripcionId: 's2', mpPaymentId: 'r2', estado: 'rejected', detalle: 'cc_rejected_high_risk', montoCentimos: 27000, ahora: t0 });
  await d.db.prepare("INSERT INTO sus_externas (preapproval_id, pagador, reason, creado_en, actualizado_en) VALUES ('pre6', 'usuario01', '6 meses - 2 sesiones mes', ?1, ?1)").bind(t0.toISOString()).run();
  await d.db.prepare(`INSERT INTO sus_externa_cobros (mp_payment_id, preapproval_id, numero, monto_centimos, cobrado_en, creado_en, pagador_correo, titular_nombre)
    VALUES ('a0', 'pre6', 1, 32500, '2026-11-12T20:00:00Z', '2026-11-12T20:00:00Z', 'luz@x.pe', 'LUZ DIAZ')`).run();
}

test('sin acceso: 401 y no se pide nada a Mercado Pago', async () => {
  const mp = mpFalso();
  const d = deps(mp, { acceso: async () => ({ ok: false }) });
  assert.equal((await handleEquipoRechazos(get(), env, d)).status, 401);
  assert.equal((await handleEquipoRechazos(post({ clave: 'x', que: 'resuelto', valor: true }), env, d)).status, 401);
  assert.deepEqual(mp.llamadas, []);
});

test('agrupa por persona, dice quién es y el motivo, y pide el próximo reintento de la cuota mensual', async () => {
  const mp = mpFalso({
    rechazados: [
      pago('m1', '2026-12-12T21:11:00Z', { transaction_amount: 325, status_detail: 'cc_rejected_insufficient_amount', payment_type_id: 'credit_card',
        operation_type: 'recurring_payment', metadata: { preapproval_id: 'pre6' }, card: { last_four_digits: '5555' } }),
      pago('r2', '2026-12-12T04:02:00Z'),
      pago('r1', '2026-12-12T02:37:00Z'),
      pago('z9', '2026-12-01T10:00:00Z', { description: 'Algo suelto', card: {} }),
    ],
    cobrosDe: { pre6: [{ status: 'recycling', next_retry_date: '2026-12-13T07:04:00.000Z' }, { status: 'scheduled', next_retry_date: '2026-12-15T09:09:25.000Z' }] },
  });
  const d = deps(mp);
  await sembrar(d);
  const r = await lista(d);
  assert.equal(r.ok, true);
  assert.equal(r.casos.length, 3);
  const [luz, ana, suelto] = r.casos;
  assert.deepEqual([luz.nombre, luz.correo, luz.plan, luz.origen], ['LUZ DIAZ', 'luz@x.pe', '6 meses - 2 sesiones mes', 'Plan hecho en Mercado Pago']);
  assert.equal(luz.intentos[0].tarjeta, 'Crédito');
  assert.equal(luz.intentos[0].motivo, motivo('cc_rejected_insufficient_amount'));
  assert.equal(luz.proximo_reintento, '2026-12-15T09:09:25.000Z');
  // Las dos suscripciones de la misma persona son un solo caso, con sus 2 intentos, el último primero.
  assert.equal(ana.clave, 'c:ana@x.pe');
  assert.deepEqual(ana.intentos.map((i) => i.id), ['r2', 'r1']);
  assert.equal(ana.whatsapp, '+51999000111');
  assert.equal(ana.proximo_reintento, null);
  assert.equal(suelto.clave, 'p:z9');
  assert.equal(suelto.nombre, null);
  assert.equal(suelto.plan, 'Algo suelto');
  // Solo se pregunta el reintento de la cuota mensual.
  assert.deepEqual(mp.llamadas.filter((x) => x.startsWith('cobros:')), ['cobros:pre6']);
});

test('pagó después: un aprobado posterior de la misma persona lo da por resuelto y lo manda al final', async () => {
  const mp = mpFalso({
    rechazados: [pago('m1', '2026-12-12T21:11:00Z', { operation_type: 'recurring_payment', metadata: { preapproval_id: 'pre6' } }), pago('r1', '2026-12-12T02:37:00Z')],
    aprobados: [{ id: 'm2', date_created: '2026-12-15T09:10:00Z', metadata: { preapproval_id: 'pre6' } },
      { id: 'viejo', date_created: '2026-12-01T09:10:00Z', metadata: { preapproval_id: 'pre6' } }],
  });
  const d = deps(mp);
  await sembrar(d);
  const r = await lista(d);
  const luz = r.casos.find((c) => c.correo === 'luz@x.pe');
  assert.equal(luz.resuelto, true);
  assert.equal(luz.pago_despues, '2026-12-15T09:10:00Z');
  assert.equal(r.casos.at(-1).correo, 'luz@x.pe');
  assert.equal(r.casos[0].clave, 'c:ana@x.pe');
  assert.deepEqual(mp.llamadas.filter((x) => x.startsWith('cobros:')), []);
});

test('el equipo marca contactado y resuelto, y puede desmarcar', async () => {
  const mp = mpFalso({ rechazados: [pago('r1', '2026-12-12T02:37:00Z')] });
  const d = deps(mp);
  await sembrar(d);
  assert.equal((await handleEquipoRechazos(post({ clave: 'c:ana@x.pe', que: 'contactado', valor: true }), env, d)).status, 200);
  assert.equal((await handleEquipoRechazos(post({ clave: 'c:ana@x.pe', que: 'resuelto', valor: true }), env, d)).status, 200);
  let [ana] = (await lista(d)).casos;
  assert.deepEqual([ana.contactado_por, ana.resuelto_por, ana.resuelto], ['romi@x.pe', 'romi@x.pe', true]);
  assert.equal((await handleEquipoRechazos(post({ clave: 'c:ana@x.pe', que: 'resuelto', valor: false }), env, d)).status, 200);
  [ana] = (await lista(d)).casos;
  assert.deepEqual([ana.resuelto, ana.resuelto_en, ana.contactado_por], [false, null, 'romi@x.pe']);
});

test('datos inválidos: 400 y no se escribe', async () => {
  const d = deps(mpFalso());
  for (const c of [{}, { clave: 'c:a', que: 'borrar', valor: true }, { clave: 'c:a', que: 'resuelto', valor: 'si' }, { clave: '', que: 'resuelto', valor: true }]) {
    assert.equal((await handleEquipoRechazos(post(c), env, d)).status, 400);
  }
  assert.equal((await d.db.prepare('SELECT COUNT(*) AS n FROM rechazos_marcas').first()).n, 0);
});

test('si Mercado Pago falla: 502 con un mensaje claro', async () => {
  const d = deps({ async buscarPagos() { throw new Error('500'); } });
  const r = await handleEquipoRechazos(get(), env, d);
  assert.equal(r.status, 502);
  assert.match((await r.json()).error, /Mercado Pago/);
});

test('motivo desconocido: se muestra el código', () => {
  assert.equal(motivo('cc_rejected_nuevo'), 'Rechazado (cc_rejected_nuevo)');
});

test('sin datos en la base: los intentos con la misma tarjeta y el mismo concepto son un caso', async () => {
  const d = deps(mpFalso({ rechazados: [
    pago('u1', '2026-11-19T15:00:00Z', { description: '6 meses 2 sesiones mes', card: { last_four_digits: '3333' } }),
    pago('u2', '2026-11-19T15:02:00Z', { description: '6 meses 2 sesiones mes', card: { last_four_digits: '3333' } }),
    pago('u3', '2026-11-19T15:05:00Z', { description: 'Otro concepto', card: { last_four_digits: '3333' } }),
  ] }));
  const r = await lista(d);
  assert.deepEqual(r.casos.map((c) => c.intentos.length), [1, 2]);
});

test('como en «Por agendar»: sale nuevo hasta que alguien lo ve, y un rechazo posterior lo vuelve a resaltar', async () => {
  const rechazados = [pago('r1', '2026-12-12T02:37:00Z')];
  const d = deps(mpFalso({ rechazados }));
  await sembrar(d);
  let [ana] = (await lista(d)).casos;
  assert.equal(ana.nuevo, true);
  assert.equal((await handleEquipoRechazos(post({ clave: 'c:ana@x.pe', que: 'visto', valor: true }), env, d)).status, 200);
  [ana] = (await lista(d)).casos;
  assert.deepEqual([ana.nuevo, ana.visto_por], [false, 'romi@x.pe']);
  // Marcar contactado también cuenta como visto.
  const d2 = deps(mpFalso({ rechazados }));
  await sembrar(d2);
  await handleEquipoRechazos(post({ clave: 'c:ana@x.pe', que: 'contactado', valor: true }), env, d2);
  assert.equal((await lista(d2)).casos[0].nuevo, false);
  // Un rechazo después de lo marcado vuelve a resaltarlo, y si estaba resuelto a mano, lo reabre.
  await handleEquipoRechazos(post({ clave: 'c:ana@x.pe', que: 'resuelto', valor: true }), env, d);
  rechazados.unshift(pago('r2', '2026-12-14T02:00:00Z'));
  [ana] = (await lista({ ...d, ahora: () => new Date('2026-12-14T05:00:00Z') })).casos;
  assert.deepEqual([ana.nuevo, ana.resuelto], [true, false]);
});

test('los nuevos sin resolver van primero', async () => {
  const d = deps(mpFalso({ rechazados: [pago('r1', '2026-12-12T02:37:00Z'), pago('z9', '2026-12-01T10:00:00Z', { card: {} })] }));
  await sembrar(d);
  await handleEquipoRechazos(post({ clave: 'c:ana@x.pe', que: 'visto', valor: true }), env, d);
  assert.deepEqual((await lista(d)).casos.map((c) => c.clave), ['p:z9', 'c:ana@x.pe']);
});

test('sin datos en el rechazo: toma nombre y correo de otro pago de la misma cuenta de Mercado Pago, y junta la misma tarjeta', async () => {
  // Caso real del 19-nov-2026: 3 validaciones rechazadas sin datos (2 cuentas, la misma tarjeta); el nombre solo venía en
  // la validación aprobada y devuelta del día siguiente.
  const val = { transaction_amount: 2, description: '6 meses 2 sesiones mes', status_detail: 'cc_rejected_call_for_authorize', card: { last_four_digits: '***3' } };
  const d = deps(mpFalso({
    rechazados: [pago('u3', '2026-11-19T19:03:00Z', { ...val, payer: { id: 'cuenta2' } }),
      pago('u2', '2026-11-19T18:30:00Z', { ...val, payer: { id: 'cuenta1' } }), pago('u1', '2026-11-19T18:29:00Z', { ...val, payer: { id: 'cuenta1' } })],
    devueltos: [{ id: 'v1', date_created: '2026-11-20T12:36:00Z', transaction_amount: 2, payer: { id: 'cuenta1', email: 'Ernesto@x.pe' },
      card: { last_four_digits: '4753', cardholder: { name: 'Ernesto Valle' } } }],
  }));
  const r = await lista(d);
  assert.equal(r.casos.length, 1);
  const [e] = r.casos;
  assert.deepEqual([e.nombre, e.correo, e.clave, e.intentos.length], ['Ernesto Valle', 'Ernesto@x.pe', 'c:ernesto@x.pe', 3]);
  // Un pago devuelto no cuenta como «pagó después».
  assert.equal(e.resuelto, false);
});

test('los intentos de hasta S/5 se marcan como validación de tarjeta, no como cuota', async () => {
  const d = deps(mpFalso({ rechazados: [pago('u1', '2026-11-19T18:29:00Z', { transaction_amount: 2 }), pago('z9', '2026-12-01T10:00:00Z', { card: {} })] }));
  const r = await lista(d);
  const porId = Object.fromEntries(r.casos.map((c) => [c.intentos[0].id, c.intentos[0].validacion]));
  assert.deepEqual(porId, { u1: true, z9: false });
});

test('lo marcado cuando el caso no tenía dueño sigue valiendo, y al marcar de nuevo se hereda', async () => {
  const val = { transaction_amount: 2, description: 'Plan', card: { last_four_digits: '***3' } };
  const rechazados = [pago('u1', '2026-11-19T18:29:00Z', { ...val, payer: { id: 'cuenta1' } })];
  const d = deps(mpFalso({ rechazados }));
  // Antes de la mejora el caso era 't:***3:Plan' y alguien lo marcó resuelto.
  await handleEquipoRechazos(post({ clave: 't:***3:Plan', que: 'resuelto', valor: true }), env, d);
  const d2 = { ...d, mp: mpFalso({ rechazados, devueltos: [{ id: 'v1', date_created: '2026-11-20T12:36:00Z', payer: { id: 'cuenta1', email: 'e@x.pe' } }] }) };
  let [e] = (await lista(d2)).casos;
  assert.deepEqual([e.clave, e.resuelto, e.antes], ['c:e@x.pe', true, ['t:***3:Plan']]);
  await handleEquipoRechazos(post({ clave: e.clave, que: 'contactado', valor: true, antes: e.antes }), env, d2);
  [e] = (await lista(d2)).casos;
  assert.deepEqual([e.resuelto, e.contactado_por], [true, 'romi@x.pe']);
  await handleEquipoRechazos(post({ clave: e.clave, que: 'resuelto', valor: false, antes: e.antes }), env, d2);
  [e] = (await lista(d2)).casos;
  assert.equal(e.resuelto, false);
});
