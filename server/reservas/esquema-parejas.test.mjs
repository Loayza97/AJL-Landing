// Migración 0025: columnas del Plan Parejas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from './d1-prueba.mjs';

const columnas = async (db, tabla) => (await db.prepare(`PRAGMA table_info(${tabla})`).all()).results;

test('0025 agrega las columnas de pareja', async () => {
  const db = d1DePrueba();
  const res = await columnas(db, 'reservas');
  assert.ok(res.some((c) => c.name === 'pareja_id'));
  assert.ok(res.some((c) => c.name === 'pareja_orden'));
  const sus = await columnas(db, 'suscripciones');
  const personas = sus.find((c) => c.name === 'personas');
  assert.ok(personas);
  assert.equal(personas.notnull, 1);
  assert.equal(personas.dflt_value, '1');
  for (const n of ['pareja_de', 'traspaso_estado', 'traspaso_limite']) assert.ok(sus.some((c) => c.name === n), n);
  const links = await columnas(db, 'links_agenda');
  assert.ok(links.some((c) => c.name === 'pareja_grupo'));
  assert.ok(links.some((c) => c.name === 'cliente_id'));
  const idx = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'reservas_pareja'").first();
  assert.ok(idx);
});
