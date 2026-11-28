import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calcularFoto, RUTA_FOTO } from '../../scripts/foto-horas.mjs';

test('la foto coincide con el motor', () => {
  assert.deepStrictEqual(calcularFoto(), JSON.parse(readFileSync(RUTA_FOTO, 'utf8')));
});
