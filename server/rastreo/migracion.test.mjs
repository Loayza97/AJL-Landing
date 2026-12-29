import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';

const columnas = async (db, tabla) =>
  (await db.prepare(`SELECT name FROM pragma_table_info('${tabla}')`).all()).results.map((c) => c.name);

test('migración 0031: tablas del rastreo y columnas de origen en reservas', async () => {
  const db = d1DePrueba();
  assert.deepEqual(await columnas(db, 'guias'),
    ['id', 'titulo', 'promesa', 'tipo', 'enlace', 'activa', 'creado_por', 'creado_en', 'actualizado_en']);
  assert.deepEqual(await columnas(db, 'rastreo_eventos'),
    ['id', 'creado_en', 'visita', 'evento', 'origen', 'guia_id', 'pagina', 'detalle', 'prueba'], 'desde la 0039, sin el identificador de ManyChat');
  for (const c of ['visita', 'guia_id', 'origen', 'origen_en', 'estado', 'paso', 'nombre', 'email', 'whatsapp',
    'respuestas', 'quiere_taller', 'acepta_novedades', 'permiso_texto', 'permiso_en', 'dispositivo',
    'reconocido', 'prueba', 'creado_en', 'actualizado_en']) {
    assert.ok((await columnas(db, 'guia_registros')).includes(c), c);
  }
  assert.deepEqual(await columnas(db, 'rastreo_dia'), ['dia', 'eventos', 'registros', 'avisos']);
  const reservas = await columnas(db, 'reservas');
  assert.ok(reservas.includes('origen') && reservas.includes('origen_en'));
});

test('migración 0031: el evento solo admite los cinco nombres y (visita, guía) es única', async () => {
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

// ─── 0039: leads y capturas ───
// Una base con las migraciones hasta la 0038 y datos con esa forma; `aplicar` corre la 0039 encima.
const DIR = new URL('../../db/d1/', import.meta.url);
const LA_0039 = '0039_leads_y_capturas.sql';
function baseAntesDeLa0039(datos) {
  const d = new DatabaseSync(':memory:'); // llaves foráneas activas, como en D1
  for (const f of readdirSync(DIR).filter((x) => x.endsWith('.sql') && x < LA_0039).sort()) d.exec(readFileSync(new URL(f, DIR), 'utf8'));
  d.exec(datos);
  return { d, aplicar: () => d.exec(readFileSync(new URL(LA_0039, DIR), 'utf8')) };
}
const n = (d, desde) => d.prepare(`SELECT COUNT(*) AS n FROM ${desde}`).get().n;
const tablasDe = (d) => d.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name);
const persona = (clave, email, prueba) => `INSERT INTO personas (clave, estado, paso, nombre, email, primer_recurso, prueba, creado_en, actualizado_en)
  VALUES ('${clave}', 'completa', 'reto', 'Rosa', '${email}', 'plan-2-dias', ${prueba}, '2026-12-01', '2026-12-01');`;
const serie = (personaId, prueba) => `INSERT INTO recurso_secuencias (persona_id, recurso, empezo_en, prueba) VALUES (${personaId}, 'plan-2-dias', '2026-12-01', ${prueba});`;

test('0039: aplica sobre datos de prueba; guías, eventos y conteos quedan intactos', () => {
  const { d, aplicar } = baseAntesDeLa0039(`
    INSERT INTO guias (id, titulo, promesa, tipo, enlace, creado_en, actualizado_en) VALUES ('guia-1', 'Guía', '', 'archivo', 'https://example.com/g.pdf', '2026-12-01', '2026-12-01');
    INSERT INTO guia_registros (visita, guia_id, estado, paso, creado_en, actualizado_en) VALUES ('v-guia-1', 'guia-1', 'parcial', 'nombre', '2026-12-01', '2026-12-01');
    ${persona('k1', 'rosa@example.com', 1)}
    ${serie(1, 1)}
    INSERT INTO recurso_correos (persona_id, recurso, numero, modo, estado, creado_en) VALUES (1, 'plan-2-dias', 0, 'simulado', 'enviado', '2026-12-01');
    INSERT INTO lista_clase (persona_id, prueba, creado_en) VALUES (1, 1, '2026-12-01');
    INSERT INTO llamada_pasos (creado_en, visita, paso, persona_id, prueba) VALUES ('2026-12-01', 'v-ll-1', 'vio', 1, 1);
    INSERT INTO llamada_pasos (creado_en, visita, paso, prueba) VALUES ('2026-12-02', 'v-ll-2', 'vio', 0);
    INSERT INTO rastreo_eventos (creado_en, visita, evento, manychat_id) VALUES ('2026-12-01', 'v-1', 'visita', '123456789');
    INSERT INTO recurso_reenvios (huella, enviado, creado_en) VALUES ('h1', 1, '2026-12-01');
    INSERT INTO rastreo_dia (dia, eventos, registros) VALUES ('2026-12-01', 5, 2);`);
  aplicar();
  const tablas = tablasDe(d);
  for (const fuera of ['personas', 'lista_clase', 'candado_0039']) assert.ok(!tablas.includes(fuera), `${fuera} no existe`);
  for (const nueva of ['leads', 'lead_identificadores', 'lead_permisos', 'recursos', 'capturas']) assert.ok(tablas.includes(nueva), `${nueva} existe`);
  for (const [tabla, filas] of [['guias', 1], ['guia_registros', 1], ['llamada_pasos', 2], ['rastreo_eventos', 1], ['recurso_reenvios', 1]]) {
    assert.equal(n(d, tabla), filas, `${tabla} sigue`);
  }
  assert.equal(d.prepare('SELECT tipo FROM recurso_reenvios').get().tipo, 'reenvio', 'lo que había son reenvíos');
  assert.deepEqual({ ...d.prepare('SELECT eventos, registros, avisos FROM rastreo_dia').get() }, { eventos: 5, registros: 2, avisos: 0 });
  const columnasDe = (t) => d.prepare(`SELECT name FROM pragma_table_info('${t}')`).all().map((c) => c.name);
  assert.ok(!columnasDe('rastreo_eventos').includes('manychat_id'), 'los eventos ya no guardan el identificador de ManyChat');
  assert.ok(!columnasDe('llamada_pasos').includes('persona_id'), 'los pasos ya no apuntan a una persona');
  assert.deepEqual(d.prepare('SELECT id, tipo FROM recursos ORDER BY id').all().map((r) => `${r.id}:${r.tipo}`),
    ['clase:lista', 'llamada:herramienta', 'plan-2-dias:herramienta']);
  assert.equal(n(d, 'leads') + n(d, 'capturas'), 0, 'ninguna persona de prueba pasa a las tablas nuevas');
  assert.deepEqual(d.prepare('PRAGMA foreign_key_check').all(), [], 'ninguna llave rota');
});

test('la guía de publicación nombra todas las migraciones del funnel y avisa que la 0039 borra', () => {
  const guia = readFileSync(new URL('../../docs/PUBLICAR-RECURSO-PLAN-2-DIAS.md', import.meta.url), 'utf8');
  const produccion = guia.slice(guia.indexOf('## 3. Producción'), guia.indexOf('### Variables'));
  for (const f of readdirSync(DIR).filter((x) => x.endsWith('.sql') && x >= '0031' && x < '0040')) assert.ok(produccion.includes(f.replace('.sql', '')), `falta ${f}`);
  assert.match(produccion, /La 0039 borra/);
  assert.doesNotMatch(guia, /no tocan datos existentes|FROM personas/);
});

test('0039: se niega a correr si hay una sola fila que no es de prueba, y no borra nada', () => {
  const real = baseAntesDeLa0039(persona('k1', 'rosa@example.com', 1) + persona('k2', 'luis@example.com', 0) + serie(2, 0));
  assert.throws(real.aplicar, /CHECK constraint failed/, 'la migración falla en el candado');
  assert.equal(n(real.d, 'personas'), 2, 'las dos personas siguen ahí');
  assert.equal(n(real.d, 'recurso_secuencias'), 1, 'y su serie también');
  const tablas = tablasDe(real.d);
  assert.ok(tablas.includes('lista_clase') && !tablas.includes('leads'), 'ninguna tabla se borró ni se creó');
  // Una fila que no es de prueba en una tabla hija, aunque su persona sí lo sea, también lo cierra.
  assert.throws(baseAntesDeLa0039(persona('k1', 'rosa@example.com', 1) + serie(1, 0)).aplicar, /CHECK constraint failed/);
});
