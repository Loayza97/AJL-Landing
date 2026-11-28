import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from './d1-prueba.mjs';
import { DIAS, configDesdeLegado } from './config-prueba.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';

// Siembra de la migración 0023: lo que la web vende hoy, copiado a D1.
const FECHA_SIEMBRA = '2026-11-28';
const filas = async (db, sql) => (await db.prepare(sql).all()).results;

const ajustes = async (db) => Object.fromEntries(
  (await filas(db, 'SELECT clave, valor FROM disp_ajustes WHERE anulado_en IS NULL'))
    .map((f) => [f.clave, JSON.parse(f.valor)]),
);

const semana = async (db, nutri, dia) => {
  const f = await db.prepare(
    `SELECT tramos, modalidad, cada_dos_semanas FROM disp_semana
     WHERE alcance = ?1 AND COALESCE(nutricionista_id, '') = ?2 AND dia = ?3 AND anulado_en IS NULL`,
  ).bind(nutri ? 'nutri' : 'consultorio', nutri ?? '', DIAS.indexOf(dia)).first();
  return f && { ...f, tramos: JSON.parse(f.tramos) };
};

test('siembra: topes, almuerzo y palabras clave', async () => {
  assert.deepStrictEqual(await ajustes(d1DePrueba()), {
    tope_equipo_semana: 360, tope_equipo_sabado: 480,
    tope_nutri_semana: 240, tope_nutri_sabado: 300,
    almuerzo: [780, 840], palabras_clave: true,
  });
});

test('siembra: horario del consultorio', async () => {
  const db = d1DePrueba();
  assert.deepStrictEqual((await semana(db, null, 'lunes')).tramos, [[600, 1200]]);
  assert.deepStrictEqual((await semana(db, null, 'miercoles')).tramos, [[540, 1200]]);
  assert.deepStrictEqual((await semana(db, null, 'sabado')).tramos, [[540, 1140]]);
  assert.deepStrictEqual((await semana(db, null, 'domingo')).tramos, []);
});

test('siembra: ventanas de las nutris, con su modalidad y su alternancia', async () => {
  const db = d1DePrueba();
  assert.deepStrictEqual(await semana(db, 'nico', 'miercoles'),
    { tramos: [[660, 1200]], modalidad: 'ambas', cada_dos_semanas: '2026-10-28' });
  // 'presencial' en el código también se vende por video: en D1 es 'ambas'.
  assert.deepStrictEqual(await semana(db, 'paola', 'viernes'),
    { tramos: [[840, 1200]], modalidad: 'ambas', cada_dos_semanas: null });
  assert.equal((await semana(db, 'paola', 'lunes')).modalidad, 'video');
  assert.equal((await semana(db, 'paolo', 'sabado')).cada_dos_semanas, '2026-10-17');
  assert.equal(await semana(db, 'paola', 'martes'), null);
});

test('siembra: el único cambio de un día es el equipo sin tope el 28-nov-2026', async () => {
  const dias = await filas(d1DePrueba(), `SELECT fecha, alcance, nutricionista_id, tramos, modalidad, cerrado,
    consultorio, almuerzo_abierto, tope_equipo_min, sin_tope, google_evento_id, google_pendiente, anulado_en FROM disp_dia`);
  assert.deepStrictEqual(dias, [{
    fecha: '2026-11-28', alcance: 'equipo', nutricionista_id: null, tramos: null, modalidad: null, cerrado: 0,
    consultorio: null, almuerzo_abierto: 0, tope_equipo_min: null, sin_tope: 1,
    google_evento_id: null, google_pendiente: 0, anulado_en: null,
  }]);
});

test('siembra: todas las filas llevan el lote, el autor y la vigencia de la siembra', async () => {
  const db = d1DePrueba();
  for (const tabla of ['disp_semana', 'disp_ajustes', 'disp_dia']) {
    const todas = await filas(db, `SELECT * FROM ${tabla}`);
    assert.ok(todas.length > 0, tabla);
    for (const f of todas) {
      assert.match(f.id, /^s-/, tabla);
      assert.equal(f.lote, 'siembra-2026-11', f.id);
      assert.equal(f.creado_por, 'migracion', f.id);
      assert.match(f.creado_en, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/, f.id);
      assert.deepStrictEqual([f.anulado_por, f.anulado_en, f.anulado_lote], [null, null, null], f.id);
      if (tabla !== 'disp_dia') assert.equal(f.vale_desde, '2026-01-01', f.id);
    }
  }
});

// ─── Contra la configuración de antes ───────────────────────────────────────
// Comparan la siembra entera con config-prueba.mjs, que arma la misma
// configuración desde los valores que tenía el código (constantes, horario del
// consultorio y ventanas de src/data/nutricionistas.js): ni falta ni sobra una
// fila. La prueba de oro (foto-horas.test.mjs) comprueba además que se venden
// las mismas horas.
const legado = configDesdeLegado({ nutricionistas });

test('siembra = configuración de antes: topes, almuerzo y palabras clave', async () => {
  assert.deepStrictEqual(await ajustes(d1DePrueba()),
    Object.fromEntries(legado.ajustes.map((a) => [a.clave, a.valor])));
});

test('siembra = configuración de antes: la semana entera del consultorio y de cada nutri', async () => {
  const clave = (f) => `${f.alcance}|${f.nutricionista_id ?? ''}|${f.dia}`;
  const ordenar = (lista) => lista.sort((a, b) => clave(a).localeCompare(clave(b)));
  const campos = ({ alcance, nutricionista_id, dia, tramos, modalidad, cada_dos_semanas, vale_desde }) => (
    { alcance, nutricionista_id, dia, tramos, modalidad, cada_dos_semanas, vale_desde });
  const sembrado = (await filas(d1DePrueba(), 'SELECT * FROM disp_semana'))
    .map((f) => campos({ ...f, tramos: JSON.parse(f.tramos) }));
  assert.equal(sembrado.filter((f) => f.alcance === 'consultorio').length, 7);
  assert.deepStrictEqual(ordenar(sembrado), ordenar(legado.semana.map(campos)));
});

test('siembra = configuración de antes: fechas sin tope, y ninguna apertura por venir queda fuera', async () => {
  const sinTope = await filas(d1DePrueba(), "SELECT fecha FROM disp_dia WHERE alcance = 'equipo' AND sin_tope = 1 ORDER BY fecha");
  assert.deepStrictEqual(sinTope.map((f) => f.fecha), legado.dias.filter((d) => d.sin_tope).map((d) => d.fecha).sort());
  const porVenir = nutricionistas.flatMap((n) => n.aperturas ?? []).filter((a) => a.fecha >= FECHA_SIEMBRA);
  assert.deepStrictEqual(porVenir, []);
});

// ─── Reglas de la base ──────────────────────────────────────────────────────
// Cada fila base es válida y no choca con la siembra: así un rechazo se debe
// solo a lo que cambia la prueba.
const BASE = {
  disp_semana: { alcance: 'nutri', nutricionista_id: 'nico', dia: 1, vale_desde: '2026-12-07', tramos: '[]', modalidad: 'ambas' },
  disp_ajustes: { clave: 'tope_equipo_semana', valor: '300', vale_desde: '2026-12-07' },
  disp_dia: { fecha: '2026-12-05', alcance: 'nutri', nutricionista_id: 'paola', tramos: '[]' },
};
const DE_CONSULTORIO = { alcance: 'consultorio', nutricionista_id: null, modalidad: null };
const DE_EQUIPO = { alcance: 'equipo', nutricionista_id: null, tramos: null };

let serie = 0;
const insertar = (db, tabla, cambios = {}) => {
  serie += 1;
  const fila = { id: `p-${serie}`, lote: 'l', creado_por: 'a@x.pe', creado_en: 'x', ...BASE[tabla], ...cambios };
  const columnas = Object.keys(fila);
  return db.prepare(`INSERT INTO ${tabla} (${columnas.join(', ')}) VALUES (${columnas.map((_, i) => `?${i + 1}`).join(', ')})`)
    .bind(...Object.values(fila)).run();
};

test('CHECK de disp_semana: alcance, día, modalidad y nutricionista según el alcance', async () => {
  const db = d1DePrueba();
  await insertar(db, 'disp_semana');
  await insertar(db, 'disp_semana', { ...DE_CONSULTORIO, vale_desde: '2026-12-07' });
  const otra = { vale_desde: '2026-12-14' };
  for (const malo of [
    { alcance: 'equipo', nutricionista_id: null, modalidad: null },
    { dia: 7 }, { dia: -1 },
    { modalidad: 'virtual' },
    { nutricionista_id: null },
    { modalidad: null },
    { ...DE_CONSULTORIO, nutricionista_id: 'nico' },
    { ...DE_CONSULTORIO, modalidad: 'ambas' },
  ]) {
    await assert.rejects(insertar(db, 'disp_semana', { ...otra, ...malo }), /CHECK constraint failed/, JSON.stringify(malo));
  }
});

test('CHECK de disp_ajustes: solo las claves conocidas', async () => {
  const db = d1DePrueba();
  await insertar(db, 'disp_ajustes');
  await assert.rejects(insertar(db, 'disp_ajustes', { clave: 'tope_domingo' }), /CHECK constraint failed/);
});

test('CHECK de disp_dia: alcance, modalidad y nutricionista según el alcance', async () => {
  const db = d1DePrueba();
  await insertar(db, 'disp_dia', { modalidad: 'presencial' });
  await insertar(db, 'disp_dia', DE_EQUIPO);
  const otro = { fecha: '2026-12-12' };
  for (const malo of [
    { alcance: 'consultorio', nutricionista_id: null },
    { modalidad: 'virtual' },
    { nutricionista_id: null },
    { ...DE_EQUIPO, nutricionista_id: 'paola' },
  ]) {
    await assert.rejects(insertar(db, 'disp_dia', { ...otro, ...malo }), /CHECK constraint failed/, JSON.stringify(malo));
  }
});

// Una sola fila activa por clave; las anuladas quedan guardadas y no estorban.
// En el consultorio y en el equipo la nutricionista es NULL, y aun así chocan.
for (const [nombre, tabla, propio, distinto] of [
  ['disp_semana, de una nutri', 'disp_semana', {}, { nutricionista_id: 'paola' }],
  ['disp_semana, del consultorio', 'disp_semana', DE_CONSULTORIO, { dia: 2 }],
  ['disp_ajustes', 'disp_ajustes', {}, { clave: 'tope_equipo_sabado' }],
  ['disp_dia, de una nutri', 'disp_dia', {}, { nutricionista_id: 'nico' }],
  ['disp_dia, del equipo', 'disp_dia', DE_EQUIPO, { fecha: '2026-12-12' }],
]) {
  test(`índice único parcial de ${nombre}`, async () => {
    const db = d1DePrueba();
    await insertar(db, tabla, { ...propio, id: 'primera' });
    await assert.rejects(insertar(db, tabla, propio), /UNIQUE constraint failed/);
    await insertar(db, tabla, { ...propio, ...distinto });
    await db.prepare(`UPDATE ${tabla} SET anulado_en = 'x', anulado_por = 'a@x.pe', anulado_lote = 'l2' WHERE id = 'primera'`).run();
    await insertar(db, tabla, propio);
    await insertar(db, tabla, { ...propio, anulado_en: 'x' });
    await assert.rejects(insertar(db, tabla, propio), /UNIQUE constraint failed/);
  });
}

test('disp_dia_google: índice parcial de los avisos pendientes', async () => {
  const f = await d1DePrueba().prepare("SELECT partial FROM pragma_index_list('disp_dia') WHERE name = 'disp_dia_google'").first();
  assert.deepStrictEqual(f, { partial: 1 });
});

test('lotes: la siembra no tiene lote en disp_lotes ni filas en disp_lote_filas', async () => {
  const db = d1DePrueba();
  assert.deepStrictEqual(await filas(db, 'SELECT * FROM disp_lotes'), []);
  assert.deepStrictEqual(await filas(db, 'SELECT * FROM disp_lote_filas'), []);
});

test('CHECK de disp_lotes y disp_lote_filas', async () => {
  const db = d1DePrueba();
  let orden = 0;
  const lote = (id, extra = '', o = (orden += 1)) => db.prepare(`INSERT INTO disp_lotes (lote, por, en, orden${extra ? ', deshecho_por' : ''})
    VALUES (?1, 'a@x.pe', 'x', ?2${extra ? ', ?3' : ''})`).bind(id, o, ...(extra ? [extra] : [])).run();
  await lote('l1');
  // El orden de los lotes es una columna propia, obligatoria y sin repetir (no el rowid).
  await assert.rejects(lote('l3', '', 1), /UNIQUE constraint failed/);
  await assert.rejects(db.prepare("INSERT INTO disp_lotes (lote, por, en) VALUES ('l4', 'a@x.pe', 'x')").run(),
    /NOT NULL constraint failed: disp_lotes.orden/);
  // Quién deshizo y cuándo van juntos.
  await assert.rejects(lote('l2', 'b@x.pe'), /CHECK constraint failed/);
  await assert.rejects(lote('l1'), /UNIQUE constraint failed|PRIMARY KEY/);
  const enlace = (tabla, rol, lote_ = 'l1') => db.prepare(
    'INSERT INTO disp_lote_filas (lote, tabla, fila_id, rol) VALUES (?1, ?2, ?3, ?4)',
  ).bind(lote_, tabla, 'f1', rol).run();
  await enlace('dias', 'creada');
  await assert.rejects(enlace('dias', 'anulada'), /UNIQUE constraint failed|PRIMARY KEY/);
  await assert.rejects(enlace('otra', 'creada'), /CHECK constraint failed/);
  await assert.rejects(enlace('semana', 'cambiada'), /CHECK constraint failed/);
  await assert.rejects(enlace('semana', 'creada', 'no-hay'), /FOREIGN KEY constraint failed/);
});
