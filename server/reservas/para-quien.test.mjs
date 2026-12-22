// «¿Para quién es la sesión?» en el paso 4 de /reservar/ (21-dic-2026): dos botones, «Para mí» y «Para otra
// persona», ninguno marcado al inicio. Las fechas no dependen de la elección: cada persona tiene su caja.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { datosParaQuien, ERROR_PARA_QUIEN } from '../../src/data/para-quien.js';

test('sin elegir: no se puede pagar y el error dice qué falta', () => {
  for (const eleccion of [null, undefined, '', 'nadie']) {
    assert.deepEqual(datosParaQuien(eleccion), { ok: false, error: ERROR_PARA_QUIEN, campo: 'para_quien' });
  }
  assert.equal(ERROR_PARA_QUIEN, 'Elige para quién es la sesión.');
});

test('«Para mí» y «Para otra persona» deciden para_mi', () => {
  assert.deepEqual(datosParaQuien('yo'), { ok: true, para_mi: true });
  assert.deepEqual(datosParaQuien('otra'), { ok: true, para_mi: false });
});
