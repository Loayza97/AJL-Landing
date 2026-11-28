import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeReservasDeps } from './deps.mjs';
import { makeEquipoDeps } from '../equipo/deps.mjs';

const env = { DB: {}, RESEND_API_KEY: 'x' };

test('enSegundoPlano usa ctx.waitUntil cuando el contexto lo trae (Pages Functions)', () => {
  const programadas = [];
  const ctx = { waitUntil: (p) => programadas.push(p) };
  const deps = makeReservasDeps(env, ctx);
  const p = Promise.resolve('ok');
  deps.enSegundoPlano(p);
  assert.deepEqual(programadas, [p]);
});

test('enSegundoPlano sin contexto (tests u otros runtimes): no lanza, deja correr la promesa', async () => {
  const deps = makeReservasDeps(env);
  const p = Promise.resolve('ok');
  assert.equal(await deps.enSegundoPlano(p), 'ok');
});

// ─── DISPONIBILIDAD_CALENDARIO: quién puede escribir los avisos del panel (R34) ───

const pedido = (url) => ({ request: new Request(url) });
const PROD = 'https://www.ajlnutricion.com/api/equipo/disponibilidad?mes=2026-12';

for (const [nombre, armar] of [['makeReservasDeps', makeReservasDeps], ['makeEquipoDeps', makeEquipoDeps]]) {
  test(`${nombre}: calendarioAvisos solo con DISPONIBILIDAD_CALENDARIO = "1"`, () => {
    assert.equal(armar({ ...env, DISPONIBILIDAD_CALENDARIO: '1' }, pedido(PROD)).calendarioAvisos, true);
    for (const valor of [undefined, null, '', '0', 'true', 'si', ' 1', '1 ', 1, true]) {
      assert.equal(armar({ ...env, DISPONIBILIDAD_CALENDARIO: valor }, pedido(PROD)).calendarioAvisos, false, JSON.stringify(valor));
    }
    assert.equal(armar(env, pedido(PROD)).calendarioAvisos, false);
  });

  // R37: `wrangler pages dev` lee las [vars] de producción; en local la variable está prendida.
  test(`${nombre}: con la variable, solo escribe un pedido que llegó a www.ajlnutricion.com o ajlnutricion.com`, () => {
    const con = { ...env, DISPONIBILIDAD_CALENDARIO: '1' };
    for (const url of [PROD, 'https://ajlnutricion.com/api/reservas/salud-agenda', 'https://www.ajlnutricion.com/api/reservas/salud-agenda']) {
      assert.equal(armar(con, pedido(url)).calendarioAvisos, true, url);
    }
    for (const url of ['http://localhost:8788/api/equipo/disponibilidad', 'http://127.0.0.1:8788/api/equipo/disponibilidad/guardar',
      'https://ajl-nutricion.pages.dev/api/equipo/disponibilidad', 'https://preview.ajl-nutricion.pages.dev/api/equipo/disponibilidad/migrar',
      'https://abc123.ajl-nutricion.pages.dev/api/reservas/salud-agenda', 'https://www.ajlnutricion.com.evil.example/api/x',
      'https://evil.example/www.ajlnutricion.com', 'https://otro.ajlnutricion.com/api/x']) {
      assert.equal(armar(con, pedido(url)).calendarioAvisos, false, url);
    }
    // Sin pedido (scripts, pruebas, sin contexto): nunca.
    assert.equal(armar(con).calendarioAvisos, false);
    assert.equal(armar(con, {}).calendarioAvisos, false);
    assert.equal(armar(con, { request: { url: 'no es una url' } }).calendarioAvisos, false);
  });
}

// Cada ruta que puede escribir en el calendario le pasa el contexto (con el pedido) a las dependencias.
test('rutas que escriben en el calendario pasan ctx (con el pedido) a sus dependencias', () => {
  for (const ruta of ['equipo/disponibilidad.js', 'equipo/disponibilidad/guardar.js', 'equipo/disponibilidad/deshacer.js',
    'equipo/disponibilidad/migrar.js', 'reservas/salud-agenda.js']) {
    const js = readFileSync(new URL(`../../functions/api/${ruta}`, import.meta.url), 'utf8');
    assert.match(js, /make(Equipo|Reservas)Deps\(ctx\.env, ctx\)/, ruta);
  }
});

test('wrangler.toml: DISPONIBILIDAD_CALENDARIO = "1" solo en las [vars] de producción', () => {
  const toml = readFileSync(new URL('../../wrangler.toml', import.meta.url), 'utf8');
  let tabla = '';
  const donde = [];
  for (const linea of toml.split('\n').map((l) => l.trim())) {
    if (linea.startsWith('#')) continue;
    if (linea.startsWith('[')) tabla = linea;
    else if (linea.includes('DISPONIBILIDAD_CALENDARIO')) donde.push([tabla, linea]);
  }
  assert.deepEqual(donde, [['[vars]', 'DISPONIBILIDAD_CALENDARIO = "1"']]);
  // El entorno de prueba tiene sus propias variables: no las hereda.
  assert.ok(toml.includes('\n[env.preview.vars]\n'));
});
