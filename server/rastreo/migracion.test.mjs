import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';

const columnas = async (db, tabla) =>
  (await db.prepare(`SELECT name FROM pragma_table_info('${tabla}')`).all()).results.map((c) => c.name);

test('migración 0030: tablas del rastreo y columnas de origen en reservas', async () => {
  const db = d1DePrueba();
  assert.deepEqual(await columnas(db, 'guias'),
    ['id', 'titulo', 'promesa', 'tipo', 'enlace', 'activa', 'creado_por', 'creado_en', 'actualizado_en']);
  assert.deepEqual(await columnas(db, 'rastreo_eventos'),
    ['id', 'creado_en', 'visita', 'evento', 'origen', 'guia_id', 'pagina', 'detalle', 'prueba']);
  for (const c of ['visita', 'guia_id', 'origen', 'origen_en', 'estado', 'paso', 'nombre', 'email', 'whatsapp',
    'respuestas', 'quiere_taller', 'acepta_novedades', 'permiso_texto', 'permiso_en', 'dispositivo',
    'reconocido', 'prueba', 'creado_en', 'actualizado_en']) {
    assert.ok((await columnas(db, 'guia_registros')).includes(c), c);
  }
  assert.deepEqual(await columnas(db, 'rastreo_dia'), ['dia', 'eventos', 'registros']);
  const reservas = await columnas(db, 'reservas');
  assert.ok(reservas.includes('origen') && reservas.includes('origen_en'));
});

test('migración 0028: el evento solo admite los cinco nombres y (visita, guía) es única', async () => {
  const db = d1DePrueba();
  const ins = (evento) => db.prepare(
    "INSERT INTO rastreo_eventos (creado_en, visita, evento) VALUES ('2026-12-09T00:00:00Z', 'v1', ?1)").bind(evento).run();
  for (const e of ['visita', 'guia_no_encontrada', 'guia_abierta', 'taller', 'whatsapp']) await ins(e);
  await assert.rejects(() => ins('compra'));
  const reg = () => db.prepare(
    "INSERT INTO guia_registros (visita, guia_id, estado, paso, creado_en, actualizado_en) VALUES ('v1', 'g', 'parcial', 'nombre', 'x', 'x')").run();
  await reg();
  await assert.rejects(reg);
});
