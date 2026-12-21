// «¿Para quién es la sesión?» en el paso 4 de /reservar/ (21-dic-2026): dos botones, «Para mí» y «Para otra
// persona», ninguno marcado al inicio. Reemplazan la casilla «La sesión es para mí» y mandan lo mismo que ella:
// con «Para mí», para_mi: true y la fecha en fecha_nacimiento; con «Para otra persona», para_mi: false y la
// fecha (una sola caja en la página) en paciente_fecha_nacimiento.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { datosParaQuien, etiquetaFecha, ERROR_PARA_QUIEN } from '../../src/data/para-quien.js';
import { validarDatos } from '../../src/data/validar-datos.js';

const hoy = '2026-12-21';
const pagador = { nombres: 'Ana', apellido_paterno: 'Prueba', apellido_materno: '', tipo_documento: 'dni', documento: '12345678',
  whatsapp: '+51900000001', email: 'ana@ejemplo.pe', acepto: true };
const paciente = { paciente_nombres: 'Lucía', paciente_apellido_paterno: 'Prueba', paciente_apellido_materno: '',
  paciente_tipo_documento: 'dni', paciente_documento: '87654321', paciente_email: '' };

test('sin elegir: no se puede pagar y el error dice qué falta', () => {
  for (const eleccion of [null, undefined, '', 'nadie']) {
    assert.deepEqual(datosParaQuien(eleccion, '1990-03-27'), { ok: false, error: ERROR_PARA_QUIEN, campo: 'para_quien' });
  }
  assert.equal(ERROR_PARA_QUIEN, 'Elige para quién es la sesión.');
});

test('«Para mí»: para_mi true y la fecha es la de quien paga', () => {
  assert.deepEqual(datosParaQuien('yo', '1990-03-27'),
    { ok: true, para_mi: true, fecha_nacimiento: '1990-03-27', paciente_fecha_nacimiento: '' });
});

test('«Para otra persona»: para_mi false y la fecha es la del paciente', () => {
  assert.deepEqual(datosParaQuien('otra', '2015-06-01'),
    { ok: true, para_mi: false, fecha_nacimiento: '', paciente_fecha_nacimiento: '2015-06-01' });
});

test('lo que se manda en cada caso pasa el mismo validador que con la casilla', () => {
  const { ok: _a, ...yo } = datosParaQuien('yo', '1990-03-27');
  const r1 = validarDatos({ ...pagador, ...paciente, ...yo }, hoy);
  assert.equal(r1.ok, true);
  assert.equal(r1.paraMi, true);
  assert.equal(r1.cliente.nombres, 'Ana');
  assert.equal(r1.cliente.fecha_nacimiento, '1990-03-27');

  const { ok: _b, ...otra } = datosParaQuien('otra', '1990-03-27');
  const r2 = validarDatos({ ...pagador, ...paciente, ...otra }, hoy);
  assert.equal(r2.ok, true);
  assert.equal(r2.paraMi, false);
  assert.equal(r2.cliente.nombres, 'Lucía');
  assert.equal(r2.cliente.fecha_nacimiento, '1990-03-27');
  assert.equal(r2.pagador.nombres, 'Ana');
});

test('la etiqueta de la fecha cambia con la elección', () => {
  assert.equal(etiquetaFecha(null), 'Tu fecha de nacimiento');
  assert.equal(etiquetaFecha('yo'), 'Tu fecha de nacimiento');
  assert.equal(etiquetaFecha('otra'), 'Su fecha de nacimiento');
});
