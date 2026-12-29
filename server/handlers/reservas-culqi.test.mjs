// Reservas que nacen de un link de Culqi: la pasarela queda en la reserva y se puede pagar de una vez o cada mes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';
import { handleApartar, handleEstado, handleOpciones, handlePagar } from './reservas.mjs';
import { crearLinkPago } from '../pagos/links.mjs';

const t0 = new Date('2026-10-05T15:00:00Z');
const env = { PUBLIC_SITE_URL: 'https://www.ajlnutricion.com', NOTIFICATION_EMAIL: 'equipo@x.pe', SUSCRIPCIONES_ABIERTAS: '1', PAREJAS_ABIERTAS: '1',
  CULQI_ABIERTO: '1', CULQI_PUBLIC_KEY: 'pk_test_x', CULQI_SECRET_KEY: 'sk_test_x' };
function deps() {
  const llamadas = [];
  const anotar = (n, v) => async () => { llamadas.push(n); return v; };
  return { db: d1DePrueba(), nutricionistas, ahora: () => t0, sendEmail: async () => true, llamadas,
    google: { listarEventos: async () => [], crearEvento: async () => ({ id: 'ev', meet: null }) },
    mp: { crearSuscripcion: anotar('suscripcion', { planId: 'p', init_point: 'https://mp/sus' }), crearPreferencia: anotar('preferencia', { id: 'pref', init_point: 'https://mp/pagar' }) } };
}
const post = (cuerpo) => new Request('https://x.test/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
const link = (d) => crearLinkPago(d.db, { producto: 'constancia', duracion: 3, por: 'romi@x.pe', ahora: t0 });
const apartar = (d, o = {}, e = env) => handleApartar(post({ producto: 'constancia', duracion: 3, modalidad: 'presencial', inicio: '2026-10-06T17:00:00Z', ...o }), e, d);
const filas = async (d) => (await d.db.prepare('SELECT pasarela, forma_pago FROM reservas').all()).results;
const datos = { nombres: 'Ana', apellido_paterno: 'Pérez', apellido_materno: '', whatsapp: '987 654 321', email: 'ana@x.pe',
  fecha_nacimiento: '1990-05-04', tipo_documento: 'dni', documento: '12345678', acepto: true, novedades: false };

test('apartar sin código: Mercado Pago, con el mensual de siempre', async () => {
  const d = deps();
  const j = await (await apartar(d)).json();
  assert.equal(j.pasarela, 'mercadopago');
  assert.ok(j.formas.mensual);
  assert.deepEqual((await filas(d)).map((f) => f.pasarela), ['mercadopago']);
});
test('apartar con código: queda en Culqi, también al retomarla, y ofrece el mensual', async () => {
  const d = deps();
  const j = await (await apartar(d, { k: await link(d) })).json();
  assert.equal(j.pasarela, 'culqi');
  assert.ok(j.formas.mensual);
  assert.deepEqual((await filas(d)).map((f) => f.pasarela), ['culqi']);
  const v = await (await handleEstado(new Request(`https://x.test/api?r=${j.token}`), env, d)).json();
  assert.equal(v.pasarela, 'culqi');
  assert.ok(v.formas.mensual);
});
test('pareja con código: las dos filas quedan en Culqi', async () => {
  const d = deps();
  const r = await apartar(d, { producto: 'pareja_constancia', inicio: '2026-10-06T16:00:00Z', k: await link(d) });
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.pasarela, 'culqi');
  assert.ok(j.formas.mensual);
  assert.deepEqual((await filas(d)).map((f) => f.pasarela), ['culqi', 'culqi']);
});
test('código inventado o Culqi apagado: 400 con su mensaje y ninguna reserva', async () => {
  const d = deps();
  const a = await apartar(d, { k: 'inventado' });
  assert.equal(a.status, 400);
  assert.equal((await a.json()).error, 'Este link no es válido. Pídenos uno nuevo por WhatsApp.');
  const b = await apartar(d, { k: await link(d) }, { ...env, CULQI_ABIERTO: '0' });
  assert.equal(b.status, 400);
  assert.equal((await b.json()).error, 'Este link no está disponible por ahora. Escríbenos por WhatsApp.');
  assert.equal((await filas(d)).length, 0);
});
test('mensual con Culqi: da la ventana solo con tarjeta y la cuota, sin tocar Mercado Pago', async () => {
  const d = deps();
  const { token } = await (await apartar(d, { k: await link(d) })).json();
  const r = await handlePagar(post({ ...datos, token, forma: 'mensual', acepto_suscripcion: true }), env, d);
  const j = await r.json();
  assert.equal(r.status, 200, j.error);
  assert.deepEqual([j.url, j.culqi.monto_centimos, j.culqi.yape, j.culqi.mensual], [undefined, 36000, false, true]);
  assert.deepEqual(d.llamadas, []);
  assert.deepEqual((await d.db.prepare('SELECT pasarela, estado, cuota_centimos, mp_plan_id FROM suscripciones').all()).results.map((x) => ({ ...x })),
    [{ pasarela: 'culqi', estado: 'pendiente', cuota_centimos: 36000, mp_plan_id: null }]);
});
test('mensual con Culqi: sin aceptar los cobros automáticos no abre la ventana', async () => {
  const d = deps();
  const { token } = await (await apartar(d, { k: await link(d) })).json();
  assert.equal((await handlePagar(post({ ...datos, token, forma: 'mensual' }), env, d)).status, 400);
});
test('opciones dice si Culqi está encendido', async () => {
  const ver = async (e) => (await handleOpciones(new Request('https://x.test/api'), e).json()).culqi;
  assert.equal(await ver(env), true);
  assert.notEqual(await ver({ ...env, CULQI_ABIERTO: '0' }), true);
});
