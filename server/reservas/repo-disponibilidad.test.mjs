import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from './d1-prueba.mjs';
import { cargarConfig } from './repo-disponibilidad.mjs';
import { resolverDia } from './config-disponibilidad.mjs';

// La base de prueba trae la siembra de la migración 0023.
const DICIEMBRE = { desde: '2026-12-01', hasta: '2026-12-31' };

const insertarDia = (db, id, fecha, otros = {}) => {
  const fila = { id, fecha, alcance: 'equipo', lote: 'l1', creado_por: 'prueba', creado_en: '2026-11-28T00:00:00.000Z', ...otros };
  const cols = Object.keys(fila);
  return db.prepare(`INSERT INTO disp_dia (${cols.join(', ')}) VALUES (${cols.map((_, i) => `?${i + 1}`).join(', ')})`)
    .bind(...Object.values(fila)).run();
};

test('la siembra se carga y resuelve el sábado 5', async () => {
  const { nutris } = resolverDia(await cargarConfig(d1DePrueba(), DICIEMBRE), '2026-12-05');
  assert.deepStrictEqual(nutris.nico.tramos, [[540, 1080]]);
  assert.deepStrictEqual(nutris.paola.tramos, [[600, 1140]]);
  assert.deepStrictEqual(nutris.jussara.tramos, [[540, 780]]);
  assert.equal('paolo' in nutris, false);
});

test('las filas conservan su id y sus columnas, con el JSON y los booleanos decodificados', async () => {
  const db = d1DePrueba();
  await insertarDia(db, 'd-equipo', '2026-12-05', {
    consultorio: '[480,720]', almuerzo_abierto: 1, tope_equipo_min: 420, google_pendiente: 1,
  });
  await insertarDia(db, 'd-paola', '2026-12-05', {
    alcance: 'nutri', nutricionista_id: 'paola', tramos: '[[600,960]]', modalidad: 'video',
  });
  const config = await cargarConfig(db, DICIEMBRE);

  const nico = config.semana.find((f) => f.id === 's-nico-3');
  assert.deepStrictEqual(
    [nico.alcance, nico.nutricionista_id, nico.dia, nico.vale_desde, nico.tramos, nico.modalidad, nico.cada_dos_semanas],
    ['nutri', 'nico', 3, '2026-01-01', [[660, 1200]], 'ambas', '2026-10-28'],
  );
  assert.deepStrictEqual(config.ajustes.find((f) => f.id === 's-almuerzo').valor, [780, 840]);
  assert.equal(config.ajustes.find((f) => f.id === 's-palabras_clave').valor, true);

  const equipo = config.dias.find((f) => f.id === 'd-equipo');
  assert.deepStrictEqual(
    [equipo.consultorio, equipo.tramos, equipo.cerrado, equipo.almuerzo_abierto, equipo.sin_tope,
      equipo.google_pendiente, equipo.tope_equipo_min, equipo.lote],
    [[480, 720], null, false, true, false, true, 420, 'l1'],
  );
  const paola = config.dias.find((f) => f.id === 'd-paola');
  assert.deepStrictEqual([paola.tramos, paola.consultorio, paola.modalidad], [[[600, 960]], null, 'video']);
});

test('los cambios de un día se traen solo del rango, con sus dos bordes', async () => {
  const db = d1DePrueba();
  for (const fecha of ['2026-11-30', '2026-12-01', '2026-12-31', '2027-01-01']) {
    await insertarDia(db, `d-${fecha}`, fecha, { cerrado: 1 });
  }
  const { dias, semana, ajustes } = await cargarConfig(db, DICIEMBRE);
  assert.deepStrictEqual(dias.map((f) => f.fecha).sort(), ['2026-12-01', '2026-12-31']);
  // La semana tipo y los ajustes vienen enteros, sea cual sea el rango.
  assert.deepStrictEqual([semana.length, ajustes.length], [28, 6]);
});

test('ignora filas anuladas', async () => {
  const db = d1DePrueba();
  await insertarDia(db, 'd-anulado', '2026-12-05', { cerrado: 1, anulado_en: '2026-11-28T01:00:00.000Z' });
  const anular = (tabla, id) => db.prepare(`UPDATE ${tabla} SET anulado_en = '2026-11-28T01:00:00.000Z' WHERE id = ?1`)
    .bind(id).run();
  await anular('disp_semana', 's-paola-6');
  await db.prepare(
    `INSERT INTO disp_ajustes (id, clave, valor, vale_desde, lote, creado_por, creado_en, anulado_en)
     VALUES ('a-anulado', 'tope_equipo_sabado', '60', '2026-12-01', 'l1', 'prueba', 'x', 'x')`,
  ).run();

  const config = await cargarConfig(db, DICIEMBRE);
  assert.deepStrictEqual(config.dias, []);
  assert.equal(config.semana.some((f) => f.id === 's-paola-6'), false);
  assert.equal(config.ajustes.some((f) => f.id === 'a-anulado'), false);
  const dia = resolverDia(config, '2026-12-05');
  assert.deepStrictEqual([dia.cerrado, dia.topeEquipoMin, 'paola' in dia.nutris], [false, 480, false]);
});

test('sin ajustes lanza', async () => {
  const db = d1DePrueba();
  await db.prepare('DELETE FROM disp_ajustes').run();
  await assert.rejects(cargarConfig(db, DICIEMBRE), /configuración de disponibilidad vacía/);
});

test('con todos los ajustes anulados también lanza', async () => {
  const db = d1DePrueba();
  await db.prepare("UPDATE disp_ajustes SET anulado_en = 'x'").run();
  await assert.rejects(cargarConfig(db, DICIEMBRE), /configuración de disponibilidad vacía/);
});

test('si falta un ajuste, el día no se resuelve con un valor del código', async () => {
  const db = d1DePrueba();
  await db.prepare("DELETE FROM disp_ajustes WHERE clave = 'almuerzo'").run();
  const config = await cargarConfig(db, DICIEMBRE);
  assert.throws(() => resolverDia(config, '2026-12-05'), /falta el ajuste «almuerzo»/);
});

test('el domingo sembrado se resuelve como cerrado, sin lanzar', async () => {
  const dia = resolverDia(await cargarConfig(d1DePrueba(), DICIEMBRE), '2026-12-06');
  assert.deepStrictEqual([dia.clinica, dia.nutris], [null, {}]);
});

test('con la semana sin sembrar, el día no se da por cerrado', async () => {
  const db = d1DePrueba();
  await db.prepare('DELETE FROM disp_semana').run();
  const config = await cargarConfig(db, DICIEMBRE);
  assert.throws(() => resolverDia(config, '2026-12-05'), /consultorio.*2026-12-05/);
});
