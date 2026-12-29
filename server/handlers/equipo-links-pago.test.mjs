import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { handleEquipoLinksPago } from './equipo-links-pago.mjs';
import { leerLinkPago } from '../pagos/links.mjs';

const env = { CULQI_ABIERTO: '1', CULQI_PUBLIC_KEY: 'pk_test_x', CULQI_SECRET_KEY: 'sk_test_x' };
const deps = (o = {}) => ({ db: d1DePrueba(), ahora: () => new Date('2026-10-05T15:00:00Z'), acceso: async () => ({ ok: true, email: 'romi@x.pe' }), ...o });
const pedir = (d, cuerpo, e = env, method = 'POST') => handleEquipoLinksPago(new Request('https://x.test/api/equipo/links-pago',
  { method, headers: { 'Content-Type': 'application/json' }, ...(method === 'POST' ? { body: JSON.stringify(cuerpo) } : {}) }), e, d);
const plan = { producto: 'constancia', duracion: 3 };

test('sin sesión: 401 y no se crea nada', async () => {
  const d = deps({ acceso: async () => ({ ok: false }) });
  assert.equal((await pedir(d, plan)).status, 401);
  assert.equal((await d.db.prepare('SELECT COUNT(*) AS n FROM links_pago').first()).n, 0);
});
test('con sesión: devuelve el código, a nombre de quien lo creó', async () => {
  const d = deps();
  const r = await pedir(d, plan);
  assert.equal(r.status, 200);
  assert.equal((await leerLinkPago(d.db, (await r.json()).k)).creado_por, 'romi@x.pe');
});
test('las compras de un pago que se venden, también las de pareja y la evaluación', async () => {
  for (const c of [{ producto: 'evaluacion', duracion: 1 }, { producto: 'pareja_constancia', duracion: 3 }]) assert.equal((await pedir(deps(), c)).status, 200, c.producto);
});
test('Culqi apagado: 409; compra que no existe: 400; otro método: 405', async () => {
  assert.equal((await pedir(deps(), plan, { ...env, CULQI_ABIERTO: '0' })).status, 409);
  for (const c of [{ producto: 'zzz', duracion: 3 }, { producto: 'constancia', duracion: 12 }, {}]) assert.equal((await pedir(deps(), c)).status, 400);
  assert.equal((await pedir(deps(), null, env, 'GET')).status, 405);
});
