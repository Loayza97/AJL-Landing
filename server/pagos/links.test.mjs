import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { crearLinkPago, leerLinkPago } from './links.mjs';

const ahora = new Date('2026-10-05T15:00:00Z');

test('el código se lee de vuelta y en la base solo queda su hash', async () => {
  const db = d1DePrueba();
  const k = await crearLinkPago(db, { producto: 'constancia', duracion: 3, por: 'romi@x.pe', ahora });
  assert.match(k, /^[\w-]{20,}$/);
  const fila = await leerLinkPago(db, k);
  assert.deepEqual([fila.pasarela, fila.producto, fila.duracion_meses, fila.creado_por], ['culqi', 'constancia', 3, 'romi@x.pe']);
  assert.ok(!JSON.stringify(fila).includes(k));
});
test('un código inventado, vacío o de otro tipo no existe', async () => {
  const db = d1DePrueba();
  for (const k of ['inventado', '', null, 5, {}, 'x'.repeat(5000)]) assert.equal(await leerLinkPago(db, k), null);
});
