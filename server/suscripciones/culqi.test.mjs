// Suscribir con Culqi, esperar el primer cobro y sincronizar los siguientes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';
import * as sus from './repo.mjs';
import { barrerSuscripciones, cancelarEnMp } from './procesar.mjs';
import { resolverIntento, sincronizarCulqi, suscribirConCulqi } from './culqi.mjs';
import { culqiMensualFalso } from '../pagos/culqi-mensual-falso.mjs';

const t0 = new Date('2026-12-29T15:00:00Z');
const env = { PUBLIC_SITE_URL: 'https://www.ajlnutricion.com', NOTIFICATION_EMAIL: 'eq@x.pe', CORREOS_EQUIPO: JSON.stringify({ nico: 'n@x.pe', romina: 'r@x.pe', irene: 'i@x.pe', alejandro: 'a@x.pe' }) };
const ID = '11111111-2222-3333-4444-555555555555';
async function armar(o = {}) {
  const f = culqiMensualFalso(o);
  const d = { db: d1DePrueba(), nutricionistas, ahora: () => t0, correos: [], esperar: async () => {}, f, sendEmail: async (c) => { d.correos.push(c); return true; },
    mp: new Proxy({}, { get: (_, n) => { throw new Error(`no es de Mercado Pago: ${String(n)}`); } }), culqi: { mensual: f.mensual } };
  await sus.crear(d.db, { id: ID, token: 'ts', producto: 'constancia', duracion_meses: 3, cuota_centimos: 36000, precio_mes_centimos: 44000, estado: 'pendiente',
    nombre: 'Ana Pérez', email: 'ana@x.pe', dni: '12345678', whatsapp: '+51987654321', creado_en: t0.toISOString(), pasarela: 'culqi' });
  return d;
}
const ver = (d) => sus.porId(d.db, ID);
const suscribir = async (d) => suscribirConCulqi(d, env, await ver(d), { origen: 'tkn_test_abcdefgh' });
const asuntos = (d, r) => d.correos.filter((c) => r.test(c.subject)).length;

test('cobra: queda activa con un cobro, su próxima fecha y un recibo', async () => {
  const d = await armar();
  assert.deepEqual(await suscribir(d), { tipo: 'cobrada' });
  const s = await ver(d);
  assert.deepEqual([s.estado, s.cobros_aprobados, s.pasarela], ['activa', 1, 'culqi']);
  assert.equal(asuntos(d, /Recibimos tu pago/), 1);
  assert.ok((await d.db.prepare('SELECT fecha FROM sus_proximo WHERE clave = ?1').bind(`s:${ID}`).first()).fecha);
});
test('el cobro tarda unas vueltas: igual se espera', async () => {
  const d = await armar({ tarda: 4 });
  assert.equal((await suscribir(d)).tipo, 'cobrada');
});
test('tarjeta rechazada: se cancela en Culqi y se puede probar otra', async () => {
  const d = await armar({ primero: 'rechazado' });
  assert.equal((await suscribir(d)).tipo, 'rechazado');
  assert.equal(d.f.vivas().length, 0);
  let s = await ver(d);
  assert.deepEqual([s.estado, s.mp_plan_id, s.mp_preapproval_id], ['pendiente', null, null]);
  assert.equal(d.correos.length, 0);
  d.f.o.primero = 'cobrado';
  assert.equal((await suscribir(d)).tipo, 'cobrada');
  s = await ver(d);
  assert.deepEqual([s.estado, s.cobros_aprobados, d.f.vivas().length], ['activa', 1, 1]);
});
test('rechazada y Culqi no deja cancelar: queda en revisión, no se ofrece otra tarjeta', async () => {
  const d = await armar({ primero: 'rechazado', noCancela: true });
  assert.equal((await suscribir(d)).tipo, 'incierto');
  assert.ok((await ver(d)).mp_preapproval_id);
});
test('Culqi crea la suscripción pero no responde: se encuentra por su plan, sin crear otra', async () => {
  const d = await armar({ sinRespuesta: true });
  assert.equal((await suscribir(d)).tipo, 'cobrada');
  assert.equal(d.f.creadas.length, 1);
});
test('no responde y no se sabe: incierto; recién cuando es viejo queda libre', async () => {
  const d = await armar({ nuncaLlego: true });
  assert.equal((await suscribir(d)).tipo, 'incierto');
  assert.equal(await resolverIntento(d, env, await ver(d), { viejo: false }), 'pendiente');
  assert.ok((await ver(d)).mp_plan_id);
  assert.equal(await resolverIntento(d, env, await ver(d), { viejo: true }), 'libre');
  assert.equal((await ver(d)).mp_plan_id, null);
});
test('3DS, tarjeta inválida o Culqi caído antes de suscribir: no se crea nada', async () => {
  for (const [tarjeta, tipo] of [[{ tipo: '3ds' }, '3ds'], [{ tipo: 'rechazado', mensaje: 'x' }, 'rechazado'], [new Error('red'), 'error']]) {
    const d = await armar({ tarjeta });
    assert.equal((await suscribir(d)).tipo, tipo);
    assert.equal(d.f.creadas.length, 0);
  }
});
test('el aviso llega mientras se espera el cobro: un solo recibo', async () => {
  const d = await armar();
  let avisado = false;
  d.esperar = async () => { if (!avisado) { avisado = true; await sincronizarCulqi(d, env, await ver(d)); } };
  assert.equal((await suscribir(d)).tipo, 'cobrada');
  assert.equal(asuntos(d, /Recibimos tu pago/), 1);
  assert.equal((await ver(d)).cobros_aprobados, 1);
});
test('los tres cobros: termina, se cancela en Culqi y no hay penalidad', async () => {
  const d = await armar();
  await suscribir(d);
  for (const n of [2, 3]) {
    d.f.cobrar('cobrado');
    await sincronizarCulqi(d, env, await ver(d));
    assert.equal((await ver(d)).cobros_aprobados, n);
  }
  await sincronizarCulqi(d, env, await ver(d));
  const s = await ver(d);
  assert.deepEqual([s.estado, s.penalidad_centimos, d.f.vivas().length], ['terminada', 0, 0]);
});
test('segundo cobro rechazado: sigue activa; cuando Culqi la corta es cobro fallido', async () => {
  const d = await armar();
  await suscribir(d);
  d.f.cobrar('rechazado');
  await sincronizarCulqi(d, env, await ver(d));
  assert.equal((await ver(d)).estado, 'activa');
  d.f.cortar();
  await sincronizarCulqi(d, env, await ver(d));
  await sincronizarCulqi(d, env, await ver(d));
  const s = await ver(d);
  assert.deepEqual([s.estado, s.motivo_cancelacion, s.cobros_aprobados], ['cobro_fallido', 'cobro_fallido', 1]);
  assert.equal(d.correos.filter((c) => c.to === 'ana@x.pe' && /Culqi|Mercado Pago/.test(c.html ?? '') && /Mercado Pago/.test(c.html)).length, 0);
});
test('respaldo diario: recupera un cobro que Culqi no avisó', async () => {
  const d = await armar();
  await suscribir(d);
  d.f.cobrar('cobrado');
  assert.deepEqual(await barrerSuscripciones(d, env), { suscripciones: 1, revisados: 0, recuperados: 1, errores: 0 });
  assert.equal((await ver(d)).cobros_aprobados, 2);
});
test('si no se puede cancelar, el aviso al equipo dice Culqi', async () => {
  const d = await armar({ noCancela: true });
  await suscribir(d);
  await cancelarEnMp(d, env, await ver(d));
  assert.equal(asuntos(d, /Cancelar a mano en Culqi/), 1);
});
