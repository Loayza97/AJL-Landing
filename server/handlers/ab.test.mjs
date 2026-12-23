import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { handleAb, resultadosAb, resultadosVideo } from './ab.mjs';

const t0 = new Date('2026-10-12T15:00:00Z');
const post = (cuerpo) => new Request('https://x.test/api/ab', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(cuerpo) });

test('ab: registra vista y click de una versión válida; rechaza lo demás', async () => {
  const deps = { db: d1DePrueba(), ahora: () => t0 };
  assert.equal((await handleAb(post({ evento: 'vista', variante: 'a' }), {}, deps)).status, 204);
  assert.equal((await handleAb(post({ evento: 'click', variante: 'b' }), {}, deps)).status, 204);
  for (const malo of [{ evento: 'compra', variante: 'a' }, { evento: 'vista', variante: 'c' }, {}]) {
    assert.equal((await handleAb(post(malo), {}, deps)).status, 400, JSON.stringify(malo));
  }
  assert.equal((await handleAb(new Request('https://x.test/api/ab'), {}, deps)).status, 405);
  const { results } = await deps.db.prepare('SELECT experimento, variante, evento FROM ab_eventos ORDER BY id').all();
  assert.deepEqual(results, [
    { experimento: 'hero_cta', variante: 'a', evento: 'vista' },
    { experimento: 'hero_cta', variante: 'b', evento: 'click' },
  ]);
});

test('ab: el video de la portada registra play, 50 % y 100 % por el mismo camino', async () => {
  const deps = { db: d1DePrueba(), ahora: () => t0 };
  for (const evento of ['play', 'p50', 'p100']) {
    assert.equal((await handleAb(post({ experimento: 'video_como_trabajamos', evento, variante: 'a' }), {}, deps)).status, 204, evento);
  }
  for (const malo of [
    { experimento: 'video_como_trabajamos', evento: 'vista', variante: 'a' }, // eventos del botón, no del video
    { experimento: 'video_como_trabajamos', evento: 'p75', variante: 'a' },
    { experimento: 'video_como_trabajamos', evento: 'play', variante: 'c' },
    { experimento: 'hero_cta', evento: 'play', variante: 'a' }, // eventos del video, no del botón
    { experimento: 'otro', evento: 'play', variante: 'a' },
  ]) {
    assert.equal((await handleAb(post(malo), {}, deps)).status, 400, JSON.stringify(malo));
  }
  const { results } = await deps.db.prepare('SELECT experimento, variante, evento FROM ab_eventos ORDER BY id').all();
  assert.deepEqual(results, [
    { experimento: 'video_como_trabajamos', variante: 'a', evento: 'play' },
    { experimento: 'video_como_trabajamos', variante: 'a', evento: 'p50' },
    { experimento: 'video_como_trabajamos', variante: 'a', evento: 'p100' },
  ]);
});

test('resultadosVideo: plays, 50 % y 100 % del video por versión del botón', async () => {
  const db = d1DePrueba();
  const deps = { db, ahora: () => t0 };
  for (const [evento, variante, n] of [['play', 'a', 3], ['p50', 'a', 2], ['p100', 'a', 1], ['play', 'b', 2], ['vista', 'b', 7]]) {
    const experimento = evento === 'vista' ? undefined : 'video_como_trabajamos';
    for (let i = 0; i < n; i++) await handleAb(post({ experimento, evento, variante }), {}, deps);
  }
  assert.deepEqual(await resultadosVideo(db), [
    { variante: 'a', plays: 3, mitad: 2, completos: 1 },
    { variante: 'b', plays: 2, mitad: 0, completos: 0 },
  ]);
});

test('migración 0020: conserva las filas e ids del botón y acepta los eventos del video', () => {
  const sqlite = new DatabaseSync(':memory:');
  const dir = new URL('../../db/d1/', import.meta.url);
  const migraciones = readdirSync(dir).filter((x) => x.endsWith('.sql')).sort();
  const i = migraciones.indexOf('0020_ab_video.sql');
  assert.ok(i > 0, 'falta la migración 0020_ab_video.sql');
  for (const f of migraciones.slice(0, i)) sqlite.exec(readFileSync(new URL(f, dir), 'utf8'));
  const insertar = sqlite.prepare("INSERT INTO ab_eventos (experimento, variante, evento, creado_en) VALUES ('hero_cta', ?, ?, 'x')");
  insertar.run('a', 'vista');
  insertar.run('b', 'click');
  assert.throws(() => insertar.run('a', 'play'), /CHECK/); // antes de la 0020, el video no entra
  sqlite.exec(readFileSync(new URL(migraciones[i], dir), 'utf8'));
  assert.deepEqual(sqlite.prepare('SELECT id, variante, evento FROM ab_eventos ORDER BY id').all().map((f) => ({ ...f })), [
    { id: 1, variante: 'a', evento: 'vista' },
    { id: 2, variante: 'b', evento: 'click' },
  ]);
  sqlite.prepare("INSERT INTO ab_eventos (experimento, variante, evento, creado_en) VALUES ('video_como_trabajamos', 'a', 'p100', 'x')").run();
  assert.throws(() => insertar.run('a', 'compra'), /CHECK/);
  assert.equal(sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'ab_eventos_exp'").get()?.name, 'ab_eventos_exp');
});

test('resultadosAb: vistas, clics y reservas pagadas por versión', async () => {
  const db = d1DePrueba();
  const deps = { db, ahora: () => t0 };
  for (const [evento, variante, n] of [['vista', 'a', 4], ['click', 'a', 1], ['vista', 'b', 5], ['click', 'b', 2]]) {
    for (let i = 0; i < n; i++) await handleAb(post({ evento, variante }), {}, deps);
  }
  const fila = (id, estado, variante) => db.prepare(
    `INSERT INTO reservas (id, token, producto, duracion_meses, monto_centimos, peso_tope, nutricionista_id, inicio_utc, fecha_lima,
       modalidad, estado, creado_en, actualizado_en, variante)
     VALUES (?1, ?1, 'constancia', 3, 108000, 1, 'nico', ?2, '2026-10-20', 'video', ?3, 'x', 'x', ?4)`,
  ).bind(id, `2026-10-20T1${id.length}:00:00Z`, estado, variante).run();
  await fila('r', 'confirmada', 'b');
  await fila('rr', 'expirada', 'b');
  await fila('rrr', 'confirmada', null);
  assert.deepEqual(await resultadosAb(db), [
    { variante: 'a', vistas: 4, clics: 1, reservas_pagadas: 0 },
    { variante: 'b', vistas: 5, clics: 2, reservas_pagadas: 1 },
  ]);
});

test('ab: el video del paso 1 de /reservar/ cuenta aparte lo visto con sonido y en silencio (29-nov-2026)', async () => {
  const deps = { db: d1DePrueba(), ahora: () => t0 };
  const bien = [['video_reservar', 'vista'], ['video_reservar', 'play'], ['video_reservar', 'p50'], ['video_reservar', 'p100'],
    ['video_reservar_silencio', 'p50'], ['video_reservar_silencio', 'p100']];
  for (const [experimento, evento] of bien) {
    assert.equal((await handleAb(post({ experimento, evento, variante: 'b' }), {}, deps)).status, 204, `${experimento} ${evento}`);
  }
  for (const [experimento, evento] of [['video_reservar', 'click'], ['video_reservar_silencio', 'play'], ['video_reservar_silencio', 'vista']]) {
    assert.equal((await handleAb(post({ experimento, evento, variante: 'b' }), {}, deps)).status, 400, `${experimento} ${evento}`);
  }
});

test('ab: quien entra directo a /reservar/ no tiene versión del botón y aun así cuenta en el video del paso 1', async () => {
  const deps = { db: d1DePrueba(), ahora: () => t0 };
  assert.equal((await handleAb(post({ experimento: 'video_reservar', evento: 'vista', variante: '-' }), {}, deps)).status, 204);
  assert.equal((await handleAb(post({ experimento: 'video_reservar_silencio', evento: 'p50', variante: '-' }), {}, deps)).status, 204);
  // El botón y el video de la portada siguen exigiendo versión: ahí siempre hay una.
  const malos = [{ evento: 'vista', variante: '-' }, { experimento: 'video_como_trabajamos', evento: 'play', variante: '-' },
    { experimento: 'video_reservar', evento: 'vista', variante: 'c' }, { experimento: 'video_reservar', evento: 'vista' }];
  for (const cuerpo of malos) assert.equal((await handleAb(post(cuerpo), {}, deps)).status, 400, JSON.stringify(cuerpo));
  const { results } = await deps.db.prepare('SELECT experimento, variante, evento FROM ab_eventos ORDER BY id').all();
  assert.deepEqual(results, [
    { experimento: 'video_reservar', variante: '-', evento: 'vista' },
    { experimento: 'video_reservar_silencio', variante: '-', evento: 'p50' },
  ]);
});

test('ab: el paso 4 de /reservar/ cuenta hasta dónde llega cada hora apartada, con o sin versión del botón (29-nov-2026)', async () => {
  const deps = { db: d1DePrueba(), ahora: () => t0 };
  const bien = [['reservar_p4', 'vista'], ['reservar_p4_escribe', 'vista'], ['reservar_p4_contacto', 'vista'],
    ['reservar_p4', 'click'], ['reservar_p4_enviado', 'vista']];
  for (const [experimento, evento] of bien) {
    assert.equal((await handleAb(post({ experimento, evento, variante: '-' }), {}, deps)).status, 204, `${experimento} ${evento} -`);
    assert.equal((await handleAb(post({ experimento, evento, variante: 'a' }), {}, deps)).status, 204, `${experimento} ${evento} a`);
  }
  for (const [experimento, evento] of [['reservar_p4', 'play'], ['reservar_p4_escribe', 'click'], ['reservar_p4_contacto', 'p50'], ['reservar_p4_enviado', 'click'], ['reservar_p4_otro', 'vista']]) {
    assert.equal((await handleAb(post({ experimento, evento, variante: '-' }), {}, deps)).status, 400, `${experimento} ${evento}`);
  }
  const { results } = await deps.db.prepare("SELECT experimento, evento, COUNT(*) AS n FROM ab_eventos GROUP BY 1, 2 ORDER BY 1, 2").all();
  assert.deepEqual(results, [
    { experimento: 'reservar_p4', evento: 'click', n: 2 },
    { experimento: 'reservar_p4', evento: 'vista', n: 2 },
    { experimento: 'reservar_p4_contacto', evento: 'vista', n: 2 },
    { experimento: 'reservar_p4_enviado', evento: 'vista', n: 2 },
    { experimento: 'reservar_p4_escribe', evento: 'vista', n: 2 },
  ]);
});

test('ab: el clic al cupón de Navidad de la portada cuenta aparte del botón (12-dic-2026)', async () => {
  const deps = { db: d1DePrueba(), ahora: () => t0 };
  assert.equal((await handleAb(post({ experimento: 'hero_navidad', evento: 'click', variante: 'a' }), {}, deps)).status, 204);
  for (const d of [{ experimento: 'hero_navidad', evento: 'vista', variante: 'a' }, { experimento: 'hero_navidad', evento: 'click', variante: '-' }]) {
    assert.equal((await handleAb(post(d), {}, deps)).status, 400, JSON.stringify(d));
  }
  const { results } = await deps.db.prepare('SELECT experimento, variante, evento FROM ab_eventos ORDER BY id').all();
  assert.deepEqual(results, [{ experimento: 'hero_navidad', variante: 'a', evento: 'click' }]);
});

test('ab: /reservar/ cuenta quién llega al paso 1, al calendario y quién elige una hora (20-dic-2026)', async () => {
  const deps = { db: d1DePrueba(), ahora: () => t0 };
  for (const experimento of ['reservar_p1', 'reservar_p3', 'reservar_hora']) {
    assert.equal((await handleAb(post({ experimento, evento: 'vista', variante: '-' }), {}, deps)).status, 204, `${experimento} -`);
    assert.equal((await handleAb(post({ experimento, evento: 'vista', variante: 'b' }), {}, deps)).status, 204, `${experimento} b`);
  }
  for (const [experimento, evento] of [['reservar_p1', 'click'], ['reservar_p3', 'play'], ['reservar_hora', 'click'], ['reservar_p2', 'vista']]) {
    assert.equal((await handleAb(post({ experimento, evento, variante: '-' }), {}, deps)).status, 400, `${experimento} ${evento}`);
  }
  const { results } = await deps.db.prepare('SELECT experimento, evento, COUNT(*) AS n FROM ab_eventos GROUP BY 1, 2 ORDER BY 1, 2').all();
  assert.deepEqual(results, [
    { experimento: 'reservar_hora', evento: 'vista', n: 2 },
    { experimento: 'reservar_p1', evento: 'vista', n: 2 },
    { experimento: 'reservar_p3', evento: 'vista', n: 2 },
  ]);
});

test('embudo de /reservar/ por día: la consulta de scripts/embudo-reserva.sql cuenta cada paso en su día de Lima', async () => {
  const db = d1DePrueba();
  const el = (iso) => ({ db, ahora: () => new Date(iso) });
  const manda = async (iso, experimento, evento = 'vista', n = 1) => {
    for (let i = 0; i < n; i++) assert.equal((await handleAb(post({ experimento, evento, variante: '-' }), {}, el(iso))).status, 204);
  };
  // 20-dic en Lima (UTC−5): 10 llegan, 6 ven el calendario, 3 eligen hora, 2 llegan al paso 4, 1 envía.
  await manda('2026-12-20T15:00:00Z', 'reservar_p1', 'vista', 10);
  await manda('2026-12-20T15:00:00Z', 'reservar_p3', 'vista', 6);
  await manda('2026-12-20T15:00:00Z', 'reservar_hora', 'vista', 3);
  await manda('2026-12-20T15:00:00Z', 'reservar_p4', 'vista', 2);
  await manda('2026-12-20T15:00:00Z', 'reservar_p4', 'click', 2); // el clic a «Pagar» no es una llegada al paso 4
  await manda('2026-12-20T15:00:00Z', 'reservar_p4_enviado', 'vista', 1);
  await manda('2026-12-20T15:00:00Z', 'video_reservar', 'vista', 4); // otra medición: no entra
  // 21-dic a las 03:00 UTC todavía es 20-dic a las 22:00 en Lima; a las 06:00 UTC ya es 21-dic.
  await manda('2026-12-21T03:00:00Z', 'reservar_p1');
  await manda('2026-12-21T06:00:00Z', 'reservar_p1', 'vista', 2);
  const sql = readFileSync(new URL('../../scripts/embudo-reserva.sql', import.meta.url), 'utf8');
  const { results } = await db.prepare(sql).all();
  assert.deepEqual(results, [
    { dia: '2026-12-21', paso1: 2, paso3: 0, hora: 0, paso4: 0, enviado: 0 },
    { dia: '2026-12-20', paso1: 11, paso3: 6, hora: 3, paso4: 2, enviado: 1 },
  ]);
});

test('ab: el botón «Agendar» del menú cuenta aparte del botón de la portada (20-dic-2026)', async () => {
  const deps = { db: d1DePrueba(), ahora: () => t0 };
  // Con versión (pasó por la portada) y sin ella (entró directo a /testimonios/).
  assert.equal((await handleAb(post({ experimento: 'menu_agendar', evento: 'click', variante: 'b' }), {}, deps)).status, 204);
  assert.equal((await handleAb(post({ experimento: 'menu_agendar', evento: 'click', variante: '-' }), {}, deps)).status, 204);
  assert.equal((await handleAb(post({ experimento: 'menu_agendar', evento: 'vista', variante: 'a' }), {}, deps)).status, 400);
  const { results } = await deps.db.prepare('SELECT experimento, variante, evento FROM ab_eventos ORDER BY id').all();
  assert.deepEqual(results, [
    { experimento: 'menu_agendar', variante: 'b', evento: 'click' },
    { experimento: 'menu_agendar', variante: '-', evento: 'click' },
  ]);
});

test('ab: el enlace a testimonios de la portada cuenta su clic (23-dic-2026)', async () => {
  const deps = { db: d1DePrueba(), ahora: () => t0 };
  assert.equal((await handleAb(post({ experimento: 'hero_testimonios', evento: 'click', variante: 'a' }), {}, deps)).status, 204);
  assert.equal((await handleAb(post({ experimento: 'hero_testimonios', evento: 'vista', variante: 'a' }), {}, deps)).status, 400);
  assert.equal((await handleAb(post({ experimento: 'hero_testimonios', evento: 'click', variante: '-' }), {}, deps)).status, 400);
  const { results } = await deps.db.prepare('SELECT experimento, variante, evento FROM ab_eventos ORDER BY id').all();
  assert.deepEqual(results, [{ experimento: 'hero_testimonios', variante: 'a', evento: 'click' }]);
});
