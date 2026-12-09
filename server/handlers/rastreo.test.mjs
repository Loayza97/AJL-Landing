import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { handleRastreo } from './rastreo.mjs';
import { reservarCupo, esPrueba, TOPE_EVENTOS } from '../rastreo/topes.mjs';

const t0 = new Date('2026-12-09T15:00:00Z');
const PROD = 'https://www.ajlnutricion.com/api/rastreo';
const post = (cuerpo, { url = PROD, ua = 'Mozilla/5.0 Instagram', cookie } = {}) => new Request(url, {
  method: 'POST', headers: { 'Content-Type': 'text/plain', 'User-Agent': ua, ...(cookie ? { Cookie: cookie } : {}) },
  body: JSON.stringify(cuerpo),
});
const eventos = async (db) => (await db.prepare('SELECT visita, evento, origen, pagina, detalle, prueba FROM rastreo_eventos ORDER BY id').all()).results;

test('rastreo: anota la llegada y el toque a WhatsApp de una pestaña con origen', async () => {
  const deps = { db: d1DePrueba(), ahora: () => t0 };
  assert.equal((await handleRastreo(post({ visita: 'v123456', evento: 'visita', origen: 'ig-reel-a-261209', pagina: '/' }), {}, deps)).status, 204);
  assert.equal((await handleRastreo(post({ visita: 'v123456', evento: 'whatsapp', origen: 'ig-reel-a-261209', pagina: '/reservar/', detalle: 'navidad' }), {}, deps)).status, 204);
  assert.deepEqual(await eventos(deps.db), [
    { visita: 'v123456', evento: 'visita', origen: 'ig-reel-a-261209', pagina: '/', detalle: null, prueba: 0 },
    { visita: 'v123456', evento: 'whatsapp', origen: 'ig-reel-a-261209', pagina: '/reservar/', detalle: 'navidad', prueba: 0 },
  ]);
});

test('rastreo: sin origen válido, robot o evento desconocido no se anota nada', async () => {
  const deps = { db: d1DePrueba(), ahora: () => t0 };
  assert.equal((await handleRastreo(post({ visita: 'v123456', evento: 'visita', origen: '{{cuf_1}}' }), {}, deps)).status, 204);
  assert.equal((await handleRastreo(post({ visita: 'v123456', evento: 'visita', origen: 'ig-a' }, { ua: 'facebookexternalhit/1.1' }), {}, deps)).status, 204);
  assert.equal((await handleRastreo(post({ visita: 'v123456', evento: 'compra', origen: 'ig-a' }), {}, deps)).status, 400);
  assert.equal((await handleRastreo(post({ visita: 'x', evento: 'visita', origen: 'ig-a' }), {}, deps)).status, 400);
  assert.equal((await handleRastreo(new Request(PROD), {}, deps)).status, 405);
  assert.deepEqual(await eventos(deps.db), []);
});

test('rastreo: fuera del dominio de producción o con el aparato del equipo, queda como prueba', async () => {
  const deps = { db: d1DePrueba(), ahora: () => t0 };
  await handleRastreo(post({ visita: 'v123456', evento: 'visita', origen: 'ig-a' }, { url: 'https://rastreo-origen.ajl-landing.pages.dev/api/rastreo' }), {}, deps);
  await handleRastreo(post({ visita: 'v654321', evento: 'visita', origen: 'ig-a' }, { cookie: 'x=1; ajl_equipo_guia=1' }), {}, deps);
  assert.deepEqual((await eventos(deps.db)).map((e) => e.prueba), [1, 1]);
  assert.equal(esPrueba(new Request(PROD)), false);
});

test('rastreo: con el tope de eventos del día alcanzado no se escribe ninguna fila', async () => {
  const db = d1DePrueba();
  const deps = { db, ahora: () => t0 };
  await db.prepare('INSERT INTO rastreo_dia (dia, eventos) VALUES (?1, ?2)').bind('2026-12-09', TOPE_EVENTOS).run();
  assert.equal((await handleRastreo(post({ visita: 'v123456', evento: 'visita', origen: 'ig-a' }), {}, deps)).status, 204);
  assert.deepEqual(await eventos(db), []);
  assert.equal((await db.prepare('SELECT eventos FROM rastreo_dia').first()).eventos, TOPE_EVENTOS);
  // Otro día vuelve a haber cupo.
  assert.equal(await reservarCupo(db, '2026-12-10', 'eventos', TOPE_EVENTOS), true);
});

test('topes: la cuenta sube de uno en uno y se detiene en el tope', async () => {
  const db = d1DePrueba();
  assert.equal(await reservarCupo(db, '2026-12-09', 'registros', 2), true);
  assert.equal(await reservarCupo(db, '2026-12-09', 'registros', 2), true);
  assert.equal(await reservarCupo(db, '2026-12-09', 'registros', 2), false);
  assert.equal((await db.prepare('SELECT registros FROM rastreo_dia').first()).registros, 2);
});
