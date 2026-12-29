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

// El navegador de una pestaña, lo justo para correr src/scripts/rastreo.js tal cual.
async function abrirPagina(pathname, almacen) {
  const enviados = [];
  const antes = ['location', 'sessionStorage', 'document', 'navigator'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  const poner = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  poner('location', { pathname });
  poner('sessionStorage', { getItem: (k) => almacen.get(k) ?? null, setItem: (k, v) => almacen.set(k, String(v)) });
  poner('document', { addEventListener() {} });
  poner('navigator', { sendBeacon: (_, cuerpo) => { enviados.push(cuerpo); return true; } });
  try {
    await import(`../../src/scripts/rastreo.js?pagina=${encodeURIComponent(pathname)}-${Math.random()}`);
    const { codigoDeVisita } = await import('../../src/scripts/visita.js');
    return { enviados: await Promise.all(enviados.map(async (b) => JSON.parse(await b.text()))), visita: codigoDeVisita() };
  } finally {
    for (const [k, d] of antes) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
  }
}

test('rastreo: la llegada a /plan-2-dias/ cuenta una vez, también al pasar a otra página', async () => {
  const { handlePlanDosDias } = await import('./plan-dos-dias.mjs');
  const deps = { db: d1DePrueba(), ahora: () => t0 };
  const pestana = new Map([['ajl_origen', JSON.stringify({ o: 'ig-reel-a-261209', en: t0.toISOString(), v: 'visita01abc' })]]);
  const plan = await abrirPagina('/plan-2-dias/', pestana);
  assert.deepEqual(plan.enviados, [], 'la general calla en el plan');
  assert.equal(plan.visita, 'visita01abc', 'el plan usa el código general');
  await handlePlanDosDias(new Request(`https://www.ajlnutricion.com/api/plan-2-dias?v=${plan.visita}&o=ig-reel-a-261209`), {}, deps);
  assert.deepEqual((await abrirPagina('/', pestana)).enviados, []);
  assert.deepEqual((await eventos(deps.db)).map((e) => [e.visita, e.evento, e.pagina]), [['visita01abc', 'visita', '/plan-2-dias/']]);
  // En otra página, sin pasar por el plan, la general la sigue anotando.
  const otra = new Map([['ajl_origen', JSON.stringify({ o: 'ig-a', en: t0.toISOString(), v: 'visita02abc' })]]);
  assert.equal((await abrirPagina('/', otra)).enviados.length, 1);
});

test('visita: sin almacenamiento o sin código todavía, hay uno y no cambia', async () => {
  const una = await abrirPagina('/guia/', new Map());
  assert.match(una.visita, /^[A-Za-z0-9_-]{6,40}$/);
});
