// El panel también atiende suscripciones de Culqi («Sincronizar», «Traspaso hecho», «No se cobró, liberar»).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEquipoDeps } from './deps.mjs';
import { conPasarela } from '../pagos/pasarela.mjs';

test('las dependencias del panel saben hablar con Culqi', () => {
  const deps = makeEquipoDeps({ CULQI_SECRET_KEY: 'sk_test_x' });
  assert.equal(typeof deps.culqi.buscarCargo, 'function');
  assert.equal(typeof conPasarela(deps, { pasarela: 'culqi' }).mp.cancelarSuscripcion, 'function');
});
