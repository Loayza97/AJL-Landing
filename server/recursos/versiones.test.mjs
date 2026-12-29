// Versiones de lo que se guarda con cada persona: fórmula, banco de menús y avisos aceptados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import menus, { VERSION_MENU } from '../../src/data/menus-dos-dias.js';
import { VERSION_FORMULA, VERSION_PERMISOS } from '../../src/data/plan-dos-dias.js';
import { VERSION_LLAMADA, VERSION_CLASE, VERSION_CLASE_DIRECTO, VERSION_AGENDA } from '../../src/data/llamada.js';

// Candado: la huella del banco de cada versión. Si el banco cambia, estrena versión en
// src/data/menus-dos-dias.js y se anota aquí la huella nueva (las anteriores no se borran).
const HUELLAS = {
  'menu-2026-12-27': '5d2c023e0c8f3c2452400c46a151d4dc0fe04583aad4d9beef53a69e340515e1',
};

test('menús: el banco no cambia sin estrenar versión', () => {
  const huella = createHash('sha256').update(JSON.stringify(menus)).digest('hex');
  assert.equal(huella, HUELLAS[VERSION_MENU], 'cambió el banco o la versión: ver HUELLAS');
});

test('fórmula y avisos: cada uno tiene su versión', () => {
  for (const v of [VERSION_FORMULA, VERSION_PERMISOS, VERSION_LLAMADA, VERSION_CLASE, VERSION_CLASE_DIRECTO, VERSION_AGENDA]) {
    assert.match(v, /^[a-z0-9-]+-\d{4}-\d{2}-\d{2}[a-z]?$/);
  }
});
