// El contacto de ManyChat tiene que llegar al registro aunque la persona abra la dirección visible en otro navegador.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { handlePlanDosDias } from '../handlers/plan-dos-dias.mjs';
import { saltar } from './saltos.mjs';
import { abrirMc, cerrarMc, HORAS_MARCA } from './marca-mc.mjs';

const SITIO = 'https://www.ajlnutricion.com';
const env = { HUELLA_SECRETO: 'secreto-de-prueba' };
const MC = '123456789';

const salto = async (ruta, e = env) => (await saltar({ request: new Request(`${SITIO}${ruta}`), env: e })).headers.get('location');

// El script del <head> en un navegador sin nada guardado: la dirección que queda y lo que guarda la pestaña.
function navegadorNuevo(direccion) {
  const layout = readFileSync(new URL('../../src/layouts/Layout.astro', import.meta.url), 'utf8');
  const codigo = [...layout.matchAll(/<script is:inline>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((c) => c.includes('ajl_origen'));
  const u = new URL(direccion, SITIO);
  const guarda = new Map();
  let queda = u.pathname + u.search;
  new Function('location', 'sessionStorage', 'history', 'document', 'window', codigo)(u,
    { getItem: (k) => guarda.get(k) ?? null, setItem: (k, v) => guarda.set(k, String(v)) },
    { replaceState: (_a, _b, x) => { queda = x; } }, {}, {});
  return { queda, guarda };
}

test('cambio de navegador: el registro conserva la etiqueta y el contacto, y la dirección no lleva el ID', async () => {
  const enInstagram = navegadorNuevo(await salto(`/plan-2-dias/ig-story-261229/${MC}`));
  assert.ok(!enInstagram.queda.includes(MC));
  const { guarda } = navegadorNuevo(enInstagram.queda); // «abrir en el navegador»
  const origen = JSON.parse(guarda.get('ajl_origen'));
  const db = d1DePrueba();
  const r = await handlePlanDosDias(new Request(`${SITIO}/api/plan-2-dias`, { method: 'POST', body: JSON.stringify({
    accion: 'paso', paso: 'email', visita: origen.v, o: origen.o, oe: origen.en, k: guarda.get('ajl_mck'),
    nombre: 'Prueba', valor: 'prueba@example.com', consentimiento: true,
  }) }), env, { db, ahora: () => new Date() });
  assert.equal(r.status, 200);
  const c = await db.prepare('SELECT origen, manychat_id FROM capturas').first();
  assert.deepEqual([c.origen, c.manychat_id], ['ig-story-261229', MC]);
});

test('marca: distinta en cada clic, caduca y no abre si la tocan o falta el secreto', async () => {
  const t = Date.UTC(2026, 11, 29);
  const a = await cerrarMc(MC, 's', t);
  assert.notEqual(a, await cerrarMc(MC, 's', t));
  assert.equal(await abrirMc(a, 's', t), MC);
  assert.equal(await abrirMc(a, 's', t + HORAS_MARCA * 3600000), null);
  assert.equal(await abrirMc(a, 'otro', t), null);
  assert.equal(await abrirMc(a.slice(0, -2) + (a.endsWith('AA') ? 'BB' : 'AA'), 's', t), null);
  assert.equal(await abrirMc(a, undefined, t), null);
});

test('salto: sin secreto queda como antes; un {{ID}} sin rellenar se descarta', async () => {
  assert.equal(await salto(`/plan-2-dias/ig-a-261229/${MC}`, {}), `/plan-2-dias/?o=ig-a-261229&mc=${MC}`);
  assert.equal(await salto('/plan-2-dias/ig-a-261229/%7B%7Bid%7D%7D'), '/plan-2-dias/?o=ig-a-261229');
});
