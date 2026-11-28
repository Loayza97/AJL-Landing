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

for (const [nombre, armar] of [['makeReservasDeps', makeReservasDeps], ['makeEquipoDeps', makeEquipoDeps]]) {
  test(`${nombre}: calendarioAvisos solo con DISPONIBILIDAD_CALENDARIO = "1"`, () => {
    assert.equal(armar({ ...env, DISPONIBILIDAD_CALENDARIO: '1' }).calendarioAvisos, true);
    for (const valor of [undefined, null, '', '0', 'true', 'si', ' 1', '1 ', 1, true]) {
      assert.equal(armar({ ...env, DISPONIBILIDAD_CALENDARIO: valor }).calendarioAvisos, false, JSON.stringify(valor));
    }
    assert.equal(armar(env).calendarioAvisos, false);
  });
}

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
