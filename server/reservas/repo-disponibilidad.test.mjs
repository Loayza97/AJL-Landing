import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from './d1-prueba.mjs';
import { cargarConfig, guardarCambios, deshacerLote, historial } from './repo-disponibilidad.mjs';
import { aplicarCambios, baseDeVersiones } from './cambios-disponibilidad.mjs';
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

// ─── Guardar, deshacer e historial (Tarea 7) ───

const AHORA = (min = 0) => new Date(Date.UTC(2026, 10, 28, 15, min));
const PAOLA = { tipo: 'dia-nutri', fecha: '2026-12-05', nutricionistaId: 'paola', tramos: [[600, 960]], modalidad: 'video' };
const NICO = { tipo: 'dia-nutri', fecha: '2026-12-05', nutricionistaId: 'nico', tramos: [], modalidad: null };
const CERRAR = { tipo: 'dia-equipo', fecha: '2026-12-05', cerrado: true };

const activasDia = (db, fecha) => db.prepare(
  'SELECT * FROM disp_dia WHERE fecha = ?1 AND anulado_en IS NULL ORDER BY alcance, nutricionista_id',
).bind(fecha).all().then((r) => r.results);
const fila = (db, id) => db.prepare('SELECT * FROM disp_dia WHERE id = ?1').bind(id).first();
const contarFilas = async (db) => {
  const n = async (t) => (await db.prepare(`SELECT COUNT(*) n, COUNT(anulado_en) a FROM ${t}`).first());
  return [await n('disp_semana'), await n('disp_ajustes'), await n('disp_dia')];
};
// La base que el panel recibe con el mes (R7): las filas activas de esas fechas.
const baseActual = async (db, ...fechas) => Object.fromEntries((await Promise.all(fechas.map((f) => activasDia(db, f))))
  .flat().map((f) => [`${f.fecha}|${f.alcance}|${f.nutricionista_id ?? ''}`, f.id]));
// Con la base de los días y de las versiones de la semana y los ajustes que tocan, como la arma el panel.
const guardar = async (db, cambios, { por = 'irene@ejemplo.pe', ahora = AHORA(), base } = {}) => guardarCambios(db, {
  cambios, por, ahora, base: base ?? {
    ...await baseActual(db, ...new Set(cambios.map((c) => c.fecha).filter(Boolean))),
    ...baseDeVersiones(await cargarConfig(db, { desde: '9999-12-31', hasta: '0000-01-01' }), cambios),
  },
});

test('guardar un día anula el anterior del mismo día y nutri', async () => {
  const db = d1DePrueba();
  const a = await guardar(db, [PAOLA]);
  assert.equal(a.ok, true);
  const [primera] = await activasDia(db, '2026-12-05');
  assert.deepStrictEqual([primera.lote, primera.creado_por, primera.creado_en, primera.tramos, primera.modalidad],
    [a.lote, 'irene@ejemplo.pe', AHORA().toISOString(), '[[600,960]]', 'video']);

  const b = await guardar(db, [{ ...PAOLA, tramos: [[660, 720]] }], { por: 'romi@ejemplo.pe', ahora: AHORA(5) });
  const vieja = await fila(db, primera.id);
  assert.deepStrictEqual([vieja.anulado_lote, vieja.anulado_por, vieja.anulado_en],
    [b.lote, 'romi@ejemplo.pe', AHORA(5).toISOString()]);
  const activas = await activasDia(db, '2026-12-05');
  assert.deepStrictEqual(activas.map((f) => [f.lote, f.tramos]), [[b.lote, '[[660,720]]']]);
});

test('cerrar el día anula los cambios de nutri de ese día en el mismo lote', async () => {
  const db = d1DePrueba();
  await guardar(db, [PAOLA, NICO]);
  const cierre = await guardar(db, [CERRAR], { ahora: AHORA(5) });
  const activas = await activasDia(db, '2026-12-05');
  assert.deepStrictEqual(activas.map((f) => [f.alcance, f.cerrado, f.lote]), [['equipo', 1, cierre.lote]]);
  const anuladas = await db.prepare("SELECT nutricionista_id FROM disp_dia WHERE anulado_lote = ?1 ORDER BY 1")
    .bind(cierre.lote).all();
  assert.deepStrictEqual(anuladas.results.map((f) => f.nutricionista_id), ['nico', 'paola']);

  // Cambiar el tope de un día cerrado no anula «Abrir solo para una nutri».
  await guardar(db, [PAOLA], { ahora: AHORA(6) });
  await guardar(db, [{ tipo: 'dia-equipo', fecha: '2026-12-05', topeEquipoMin: 300 }], { ahora: AHORA(7) });
  const dia = resolverDia(await cargarConfig(db, DICIEMBRE), '2026-12-05');
  assert.deepStrictEqual([dia.cerrado, dia.topeEquipoMin, Object.keys(dia.nutris)], [true, 300, ['paola']]);
});

test('base distinta → cambiado, sin escribir nada', async () => {
  const db = d1DePrueba();
  const baseVieja = await baseActual(db, '2026-12-05');
  await guardar(db, [PAOLA], { por: 'romi@ejemplo.pe' });
  const antes = await contarFilas(db);
  assert.deepStrictEqual(await guardar(db, [{ ...PAOLA, modalidad: 'ambas' }], { base: baseVieja, ahora: AHORA(5) }),
    { ok: false, motivo: 'cambiado' });
  // Otra nutri el mismo día también: «Alguien acaba de cambiar este día».
  assert.deepStrictEqual(await guardar(db, [NICO], { base: baseVieja, ahora: AHORA(5) }), { ok: false, motivo: 'cambiado' });
  // Una base que nombra una fila que ya no está activa, igual.
  assert.deepStrictEqual(await guardar(db, [NICO], { base: { ...(await baseActual(db, '2026-12-05')), '2026-12-05|equipo|': 'x' } }),
    { ok: false, motivo: 'cambiado' });
  assert.deepStrictEqual(await contarFilas(db), antes);
});

// Un D1 donde otra persona guarda justo entre la lectura y la escritura.
const conIntruso = (db, intruso) => {
  let pendiente = true;
  return {
    prepare: (sql) => db.prepare(sql),
    batch: async (sentencias) => {
      if (pendiente) { pendiente = false; await intruso(); }
      return db.batch(sentencias);
    },
  };
};

test('la comprobación de base va dentro de la transacción', async () => {
  const db = d1DePrueba();
  const base = await baseActual(db, '2026-12-05');
  const intruso = () => guardar(db, [NICO], { por: 'romi@ejemplo.pe' });
  assert.deepStrictEqual(await guardarCambios(conIntruso(db, intruso), { cambios: [PAOLA], base, por: 'irene@ejemplo.pe', ahora: AHORA(1) }),
    { ok: false, motivo: 'cambiado' });
  const activas = await activasDia(db, '2026-12-05');
  assert.deepStrictEqual(activas.map((f) => f.nutricionista_id), ['nico']);

  // Dos versiones de la semana con el mismo «vale desde» a la vez: la segunda no pisa a la primera.
  const viernes = { tipo: 'semana-nutri', nutricionistaId: 'nico', dia: 5, valeDesde: '2026-12-11', tramos: [[660, 1080]], modalidad: 'video' };
  const otro = () => guardar(db, [{ ...viernes, tramos: [[600, 720]] }], { por: 'romi@ejemplo.pe' });
  assert.deepStrictEqual(await guardarCambios(conIntruso(db, otro), { cambios: [viernes], base: {}, por: 'irene@ejemplo.pe', ahora: AHORA(1) }),
    { ok: false, motivo: 'cambiado' });
  const semana = await db.prepare("SELECT tramos FROM disp_semana WHERE nutricionista_id = 'nico' AND dia = 5 AND anulado_en IS NULL ORDER BY vale_desde").all();
  assert.deepStrictEqual(semana.results.map((f) => f.tramos), ['[[660,1200]]', '[[600,720]]']);
});

test('semana y ajustes: con la base vieja no se pisa la versión que otro guardó', async () => {
  const db = d1DePrueba();
  const viernes = { tipo: 'semana-nutri', nutricionistaId: 'nico', dia: 5, valeDesde: '2026-12-11', tramos: [[660, 1080]], modalidad: 'video' };
  const clave = 'semana|nutri|nico|5|2026-12-11';
  // Irene guarda los viernes de Nico desde el 11-dic.
  const irene = await guardar(db, [viernes]);
  assert.equal(irene.ok, true);
  const deIrene = (await db.prepare("SELECT id FROM disp_semana WHERE vale_desde = '2026-12-11' AND anulado_en IS NULL").first()).id;
  // Romi, con la pantalla de antes (esa versión no existía: clave ausente o null), choca.
  for (const base of [{}, { [clave]: null }]) {
    assert.deepStrictEqual(await guardarCambios(db, { cambios: [{ ...viernes, tramos: [[600, 720]] }], base, por: 'romi@ejemplo.pe', ahora: AHORA(2) }),
      { ok: false, motivo: 'cambiado' });
  }
  assert.equal((await db.prepare("SELECT id FROM disp_semana WHERE vale_desde = '2026-12-11' AND anulado_en IS NULL").first()).id, deIrene);
  // Con la base fresca, sí reemplaza.
  assert.equal((await guardarCambios(db, { cambios: [{ ...viernes, tramos: [[600, 720]] }], base: { [clave]: deIrene },
    por: 'romi@ejemplo.pe', ahora: AHORA(3) })).ok, true);
  // Una id que no es la activa también es 'cambiado'.
  assert.deepStrictEqual(await guardarCambios(db, { cambios: [viernes], base: { [clave]: deIrene }, por: 'irene@ejemplo.pe', ahora: AHORA(4) }),
    { ok: false, motivo: 'cambiado' });

  // Lo mismo con un ajuste: el de la siembra tiene id 's-tope_nutri_semana'.
  const tope = { tipo: 'ajuste', clave: 'tope_nutri_semana', valor: 300, valeDesde: '2026-01-01' };
  assert.deepStrictEqual(await guardarCambios(db, { cambios: [tope], base: {}, por: 'romi@ejemplo.pe', ahora: AHORA(5) }),
    { ok: false, motivo: 'cambiado' });
  assert.equal((await guardarCambios(db, { cambios: [tope], base: { 'ajuste|tope_nutri_semana|2026-01-01': 's-tope_nutri_semana' },
    por: 'romi@ejemplo.pe', ahora: AHORA(6) })).ok, true);
});

test('semana y ajustes: lo que otro guarda entre la lectura y la escritura también es cambiado', async () => {
  const db = d1DePrueba();
  const tope = { tipo: 'ajuste', clave: 'tope_nutri_semana', valor: 300, valeDesde: '2026-01-01' };
  const base = { 'ajuste|tope_nutri_semana|2026-01-01': 's-tope_nutri_semana' };
  const intruso = () => guardar(db, [{ ...tope, valor: 270 }], { por: 'romi@ejemplo.pe' });
  assert.deepStrictEqual(await guardarCambios(conIntruso(db, intruso), { cambios: [tope], base, por: 'irene@ejemplo.pe', ahora: AHORA(1) }),
    { ok: false, motivo: 'cambiado' });
  const activos = await db.prepare("SELECT valor FROM disp_ajustes WHERE clave = 'tope_nutri_semana' AND anulado_en IS NULL").all();
  assert.deepStrictEqual(activos.results.map((f) => f.valor), ['270']);

  const lunes = { tipo: 'semana-consultorio', dia: 1, valeDesde: '2026-01-01', tramos: [[540, 1200]] };
  const otro = () => guardar(db, [{ ...lunes, tramos: [[600, 1140]] }], { por: 'romi@ejemplo.pe' });
  assert.deepStrictEqual(await guardarCambios(conIntruso(db, otro), { cambios: [lunes], base: { 'semana|consultorio||1|2026-01-01': 's-consultorio-1' },
    por: 'irene@ejemplo.pe', ahora: AHORA(1) }), { ok: false, motivo: 'cambiado' });
});

test('deshacer revive lo anulado', async () => {
  const db = d1DePrueba();
  const a = await guardar(db, [PAOLA, NICO]);
  const [nico, paola] = await activasDia(db, '2026-12-05');
  const cierre = await guardar(db, [CERRAR], { ahora: AHORA(5) });
  assert.deepStrictEqual(await deshacerLote(db, { lote: cierre.lote, por: 'romi@ejemplo.pe', ahora: AHORA(6) }), { ok: true });
  assert.deepStrictEqual((await activasDia(db, '2026-12-05')).map((f) => f.id), [nico.id, paola.id]);
  const equipo = await db.prepare("SELECT * FROM disp_dia WHERE lote = ?1").bind(cierre.lote).first();
  assert.deepStrictEqual([equipo.anulado_lote, equipo.anulado_por, equipo.anulado_en],
    [cierre.lote, 'romi@ejemplo.pe', AHORA(6).toISOString()]);
  // Deshacer dos veces no hace nada.
  assert.deepStrictEqual(await deshacerLote(db, { lote: cierre.lote, por: 'romi@ejemplo.pe', ahora: AHORA(7) }),
    { ok: false, motivo: 'no-existe' });
  // Y el primero, que ahora vuelve a ser el último del día, también se deshace.
  assert.deepStrictEqual(await deshacerLote(db, { lote: a.lote, por: 'romi@ejemplo.pe', ahora: AHORA(8) }), { ok: true });
  assert.deepStrictEqual(await activasDia(db, '2026-12-05'), []);
});

test('deshacer un lote reemplazado → reemplazado', async () => {
  const db = d1DePrueba();
  const a = await guardar(db, [PAOLA]);
  const [deA] = await activasDia(db, '2026-12-05');
  const b = await guardar(db, [{ ...PAOLA, tramos: [[660, 720]] }], { ahora: AHORA(5) });
  const antes = await contarFilas(db);
  assert.deepStrictEqual(await deshacerLote(db, { lote: a.lote, por: 'irene@ejemplo.pe', ahora: AHORA(6) }),
    { ok: false, motivo: 'reemplazado' });
  assert.deepStrictEqual(await contarFilas(db), antes);
  assert.equal((await fila(db, deA.id)).anulado_lote, b.lote);
  assert.deepStrictEqual((await activasDia(db, '2026-12-05')).map((f) => f.lote), [b.lote]);

  // Otro lote posterior sobre el mismo día, aunque sea de otra nutri, también: se deshace primero el más reciente.
  const db2 = d1DePrueba();
  const x = await guardar(db2, [PAOLA]);
  const y = await guardar(db2, [NICO], { ahora: AHORA(5) });
  assert.deepStrictEqual(await deshacerLote(db2, { lote: x.lote, por: 'r', ahora: AHORA(6) }), { ok: false, motivo: 'reemplazado' });
  assert.deepStrictEqual(await deshacerLote(db2, { lote: y.lote, por: 'r', ahora: AHORA(7) }), { ok: true });
  assert.deepStrictEqual(await deshacerLote(db2, { lote: x.lote, por: 'r', ahora: AHORA(8) }), { ok: true });

  // «Volver a su horario» y después cerrar: deshacer la vuelta no revive el cambio sobre el día cerrado.
  const db3 = d1DePrueba();
  await guardar(db3, [PAOLA]);
  const vuelta = await guardar(db3, [{ tipo: 'dia-nutri-quitar', fecha: '2026-12-05', nutricionistaId: 'paola' }], { ahora: AHORA(5) });
  await guardar(db3, [CERRAR], { ahora: AHORA(6) });
  assert.deepStrictEqual(await deshacerLote(db3, { lote: vuelta.lote, por: 'r', ahora: AHORA(7) }), { ok: false, motivo: 'reemplazado' });
});

test('deshacer: el lote reemplazado entre la lectura y la escritura tampoco revive', async () => {
  const db = d1DePrueba();
  const a = await guardar(db, [PAOLA]);
  const intruso = () => guardar(db, [NICO], { ahora: AHORA(5) });
  assert.deepStrictEqual(await deshacerLote(conIntruso(db, intruso), { lote: a.lote, por: 'r', ahora: AHORA(6) }),
    { ok: false, motivo: 'reemplazado' });
  assert.deepStrictEqual((await activasDia(db, '2026-12-05')).map((f) => f.nutricionista_id), ['nico', 'paola']);
});

test('del sáb 5 al lun 7: un lote con 3 fechas; deshacer quita las 3', async () => {
  const db = d1DePrueba();
  const fechas = ['2026-12-05', '2026-12-06', '2026-12-07'];
  const { lote } = await guardar(db, fechas.map((fecha) => ({ ...PAOLA, fecha })));
  for (const f of fechas) assert.deepStrictEqual((await activasDia(db, f)).map((x) => x.lote), [lote]);
  assert.deepStrictEqual(await deshacerLote(db, { lote, por: 'r', ahora: AHORA(5) }), { ok: true });
  for (const f of fechas) assert.deepStrictEqual(await activasDia(db, f), []);
});

test('«volver a su horario» solo anula, sale en el historial y se deshace', async () => {
  const db = d1DePrueba();
  await guardar(db, [PAOLA]);
  const [paola] = await activasDia(db, '2026-12-05');
  const quitar = await guardar(db, [{ tipo: 'dia-nutri-quitar', fecha: '2026-12-05', nutricionistaId: 'paola' }],
    { por: 'romi@ejemplo.pe', ahora: AHORA(5) });
  assert.deepStrictEqual(await activasDia(db, '2026-12-05'), []);
  let [ultimo] = await historial(db);
  assert.deepStrictEqual([ultimo.lote, ultimo.por, ultimo.en, ultimo.deshecho], [quitar.lote, 'romi@ejemplo.pe', AHORA(5).toISOString(), false]);
  assert.deepStrictEqual(ultimo.cambios.map((f) => [f.tabla, f.rol, f.id]), [['dias', 'anulada', paola.id]]);

  assert.deepStrictEqual(await deshacerLote(db, { lote: quitar.lote, por: 'irene@ejemplo.pe', ahora: AHORA(6) }), { ok: true });
  assert.deepStrictEqual((await activasDia(db, '2026-12-05')).map((f) => f.id), [paola.id]);
  [ultimo] = await historial(db);
  assert.deepStrictEqual([ultimo.lote, ultimo.por, ultimo.en, ultimo.deshecho], [quitar.lote, 'romi@ejemplo.pe', AHORA(5).toISOString(), true]);
});

test('historial ordenado del más nuevo al más viejo, sin la siembra', async () => {
  const db = d1DePrueba();
  assert.deepStrictEqual(await historial(db), []);
  const a = await guardar(db, [PAOLA], { ahora: AHORA(1) });
  const b = await guardar(db, [{ tipo: 'ajuste', clave: 'tope_equipo_sabado', valor: 420, valeDesde: '2026-01-01' }],
    { por: 'romi@ejemplo.pe', ahora: AHORA(2) });
  const c = await guardar(db, [{ tipo: 'semana-consultorio', dia: 1, valeDesde: '2026-12-07', tramos: [[600, 1140]] }],
    { ahora: AHORA(3) });
  await deshacerLote(db, { lote: c.lote, por: 'romi@ejemplo.pe', ahora: AHORA(4) });

  const lista = await historial(db);
  assert.deepStrictEqual(lista.map((h) => [h.lote, h.en, h.deshecho]), [
    [c.lote, AHORA(3).toISOString(), true], [b.lote, AHORA(2).toISOString(), false], [a.lote, AHORA(1).toISOString(), false],
  ]);
  // El ajuste anuló el de la siembra: el lote lo lista como anulado, con su valor ya decodificado.
  assert.deepStrictEqual(lista[1].cambios.map((f) => [f.tabla, f.rol, f.id, f.valor]).sort(),
    [['ajustes', 'anulada', 's-tope_equipo_sabado', 480], ['ajustes', 'creada', lista[1].cambios.find((f) => f.rol === 'creada').id, 420]]);
  assert.equal(lista[0].cambios[0].tabla, 'semana');
  assert.deepStrictEqual(lista[0].cambios[0].tramos, [[600, 1140]]);

  assert.deepStrictEqual((await historial(db, { limite: 1 })).map((h) => h.lote), [c.lote]);
  // Se pagina con el `orden` del último (columna propia de disp_lotes), no con la hora.
  assert.deepStrictEqual(lista.map((h) => h.orden), [3, 2, 1]);
  assert.deepStrictEqual((await historial(db, { antes: lista[0].orden })).map((h) => h.lote), [b.lote, a.lote]);
  assert.deepStrictEqual((await historial(db, { antes: 1 })).map((h) => h.lote), []);
});

test('dos lotes en el mismo milisegundo: el orden los separa', async () => {
  const db = d1DePrueba();
  const a = await guardar(db, [PAOLA], { ahora: AHORA(1) });
  const b = await guardar(db, [{ ...PAOLA, nutricionistaId: 'nico' }], { ahora: AHORA(1) });
  assert.deepStrictEqual((await historial(db)).map((h) => h.lote), [b.lote, a.lote]);
  assert.deepStrictEqual((await historial(db, { antes: 2 })).map((h) => h.lote), [a.lote]);
  // Deshacer el primero: el segundo, del mismo día y del mismo milisegundo, va después.
  assert.deepStrictEqual(await deshacerLote(db, { lote: a.lote, por: 'irene@ejemplo.pe', ahora: AHORA(2) }),
    { ok: false, motivo: 'reemplazado' });
});

test('la siembra no se deshace', async () => {
  const db = d1DePrueba();
  const antes = await contarFilas(db);
  assert.deepStrictEqual(await deshacerLote(db, { lote: 'siembra-2026-11', por: 'r', ahora: AHORA() }), { ok: false, motivo: 'no-existe' });
  assert.deepStrictEqual(await deshacerLote(db, { lote: 'no-hay', por: 'r', ahora: AHORA() }), { ok: false, motivo: 'no-existe' });
  assert.deepStrictEqual(await contarFilas(db), antes);
});

test('la semana y los ajustes: reemplazan el mismo «vale desde» y deshacer devuelve el de antes', async () => {
  const db = d1DePrueba();
  const lunes = { tipo: 'semana-consultorio', dia: 1, valeDesde: '2026-01-01', tramos: [[540, 1200]] };
  const { lote } = await guardar(db, [lunes]);
  let config = await cargarConfig(db, DICIEMBRE);
  assert.deepStrictEqual(config.semana.filter((s) => s.alcance === 'consultorio' && s.dia === 1).map((s) => s.tramos), [[[540, 1200]]]);
  assert.deepStrictEqual(await deshacerLote(db, { lote, por: 'r', ahora: AHORA(5) }), { ok: true });
  config = await cargarConfig(db, DICIEMBRE);
  assert.deepStrictEqual(config.semana.filter((s) => s.alcance === 'consultorio' && s.dia === 1).map((s) => s.id), ['s-consultorio-1']);
});

test('guardar sin nada que cambiar no escribe', async () => {
  const db = d1DePrueba();
  const antes = await contarFilas(db);
  assert.deepStrictEqual(await guardar(db, [{ tipo: 'dia-nutri-quitar', fecha: '2026-12-05', nutricionistaId: 'paola' }]),
    { ok: true, lote: null });
  assert.deepStrictEqual(await contarFilas(db), antes);
  await assert.rejects(guardar(db, [{ ...PAOLA, tramos: [[960, 600]] }]), /16:00 a 10:00/);
});

// Simular y guardar dan lo mismo: se compara el contenido de las filas activas,
// sin ids ni columnas de auditoría.
const CONTENIDO = {
  semana: ['alcance', 'nutricionista_id', 'dia', 'vale_desde', 'tramos', 'modalidad', 'cada_dos_semanas'],
  ajustes: ['clave', 'valor', 'vale_desde'],
  dias: ['fecha', 'alcance', 'nutricionista_id', 'tramos', 'modalidad', 'cerrado', 'consultorio', 'almuerzo_abierto',
    'tope_equipo_min', 'sin_tope'],
};
const contenido = (config) => Object.fromEntries(Object.entries(CONTENIDO).map(([tabla, cols]) => [tabla,
  config[tabla].map((f) => JSON.stringify(cols.map((c) => f[c] ?? null))).sort()]));

const CASOS = {
  'dia-nutri': [[PAOLA], [{ ...PAOLA, tramos: [[840, 960], [540, 660]], modalidad: 'presencial' }]],
  'dia-nutri «no viene»': [[NICO]],
  'dia-nutri-quitar': [[PAOLA], [{ tipo: 'dia-nutri-quitar', fecha: '2026-12-05', nutricionistaId: 'paola' }]],
  'dia-equipo cerrar': [[PAOLA, NICO], [CERRAR]],
  'dia-equipo heredar': [[{ tipo: 'dia-equipo', fecha: '2026-12-05', consultorio: [480, 1140] }],
    [{ tipo: 'dia-equipo', fecha: '2026-12-05', almuerzoAbierto: true, topeEquipoMin: 420 }]],
  'dia-equipo por defecto': [[{ tipo: 'dia-equipo', fecha: '2026-11-28', sinTope: false }]],
  'semana-nutri': [[{ tipo: 'semana-nutri', nutricionistaId: 'paolo', dia: 3, valeDesde: '2026-12-09', tramos: [[600, 720]],
    modalidad: 'ambas', cadaDosSemanas: '2026-12-09' }], [{ tipo: 'semana-nutri', nutricionistaId: 'nico', dia: 5,
    valeDesde: '2026-01-01', tramos: [], modalidad: undefined }]],
  'semana-consultorio': [[{ tipo: 'semana-consultorio', dia: 0, valeDesde: '2026-12-06', tramos: [[540, 780]] }]],
  ajuste: [[{ tipo: 'ajuste', clave: 'almuerzo', valor: null, valeDesde: '2026-12-01' },
    { tipo: 'ajuste', clave: 'tope_nutri_semana', valor: 270, valeDesde: '2026-01-01' }]],
};

for (const [nombre, lotes] of Object.entries(CASOS)) {
  test(`simular y guardar dan lo mismo: ${nombre}`, async () => {
    const db = d1DePrueba();
    const rango = { desde: '2026-11-28', hasta: '2026-12-31' };
    for (const [i, cambios] of lotes.entries()) {
      const simulado = aplicarCambios(await cargarConfig(db, rango), cambios);
      const r = await guardar(db, cambios, { ahora: AHORA(i) });
      assert.equal(r.ok, true);
      assert.deepStrictEqual(contenido(await cargarConfig(db, rango)), contenido(simulado));
    }
  });
}

test('historial: «volver a su horario» deshecho y después un cierre del mismo día no se pierde', async () => {
  const db = d1DePrueba();
  const a = await guardar(db, [PAOLA], { ahora: AHORA(1) });
  const [paola] = await activasDia(db, '2026-12-05');
  const q = await guardar(db, [{ tipo: 'dia-nutri-quitar', fecha: '2026-12-05', nutricionistaId: 'paola' }],
    { por: 'romi@ejemplo.pe', ahora: AHORA(2) });
  assert.deepStrictEqual(await deshacerLote(db, { lote: q.lote, por: 'irene@ejemplo.pe', ahora: AHORA(3) }), { ok: true });
  // La fila revivida queda limpia, como cualquier activa.
  const revivida = await fila(db, paola.id);
  assert.deepStrictEqual([revivida.anulado_en, revivida.anulado_por, revivida.anulado_lote], [null, null, null]);
  const c = await guardar(db, [CERRAR], { por: 'romi@ejemplo.pe', ahora: AHORA(4) });

  const lista = await historial(db);
  assert.deepStrictEqual(lista.map((h) => [h.lote, h.por, h.en, h.deshecho, h.deshechoPor, h.deshechoEn]), [
    [c.lote, 'romi@ejemplo.pe', AHORA(4).toISOString(), false, null, null],
    [q.lote, 'romi@ejemplo.pe', AHORA(2).toISOString(), true, 'irene@ejemplo.pe', AHORA(3).toISOString()],
    [a.lote, 'irene@ejemplo.pe', AHORA(1).toISOString(), false, null, null],
  ]);
  assert.deepStrictEqual(lista[1].cambios.map((f) => [f.tabla, f.rol, f.id]), [['dias', 'anulada', paola.id]]);
  assert.deepStrictEqual(lista[0].cambios.map((f) => [f.rol, f.alcance, f.nutricionista_id]).sort(),
    [['anulada', 'nutri', 'paola'], ['creada', 'equipo', null]]);
});

test('historial: un lote mixto deshecho conserva sus filas aunque después se reemplacen otra vez', async () => {
  const db = d1DePrueba();
  await guardar(db, [PAOLA], { ahora: AHORA(1) });
  const [p1] = await activasDia(db, '2026-12-05');
  const b = await guardar(db, [{ ...PAOLA, tramos: [[660, 720]] }], { por: 'romi@ejemplo.pe', ahora: AHORA(2) });
  const [p2] = await activasDia(db, '2026-12-05');
  assert.deepStrictEqual(await deshacerLote(db, { lote: b.lote, por: 'irene@ejemplo.pe', ahora: AHORA(3) }), { ok: true });
  const c = await guardar(db, [{ ...PAOLA, tramos: [[720, 780]] }], { ahora: AHORA(4) });
  const [p3] = await activasDia(db, '2026-12-05');

  const [deC, deB] = await historial(db);
  assert.deepStrictEqual([deB.lote, deB.deshecho, deB.deshechoPor], [b.lote, true, 'irene@ejemplo.pe']);
  assert.deepStrictEqual(deB.cambios.map((f) => [f.rol, f.id]).sort(), [['anulada', p1.id], ['creada', p2.id]].sort());
  assert.deepStrictEqual(deC.cambios.map((f) => [f.rol, f.id]).sort(), [['anulada', p1.id], ['creada', p3.id]].sort());
  // B ya se deshizo; C es el último del día y se deshace devolviendo p1.
  assert.deepStrictEqual(await deshacerLote(db, { lote: b.lote, por: 'r', ahora: AHORA(5) }), { ok: false, motivo: 'no-existe' });
  assert.deepStrictEqual(await deshacerLote(db, { lote: c.lote, por: 'r', ahora: AHORA(6) }), { ok: true });
  assert.deepStrictEqual((await activasDia(db, '2026-12-05')).map((f) => f.id), [p1.id]);
});
