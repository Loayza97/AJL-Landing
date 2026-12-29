import { test } from 'node:test';
import assert from 'node:assert/strict';
import { depsHorasDemo } from './horas-demo.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';

test('horas del demo (28-dic-2026): agenda de ejemplo con 10:00 y 16:00 tomadas, y nombres rotulados', async () => {
  const real = { google: { listarEventos: async () => { throw new Error('no debe llamarse'); } }, nutricionistas, db: 'x' };
  const d = depsHorasDemo(real);
  const ev = await d.google.listarEventos('2026-12-29T05:00:00Z', '2026-12-30T05:00:00Z');
  assert.ok(ev.length >= 2);
  assert.ok(ev.every((e) => e.titulo.includes('(ejemplo)') && e.bloquea));
  assert.ok(d.nutricionistas.every((n) => n.nombre.endsWith(' (ejemplo)')));
  assert.equal(d.db, 'x');
  // No cambia los datos reales del equipo.
  assert.ok(nutricionistas.every((n) => !n.nombre.includes('ejemplo')));
});
