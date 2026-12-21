// Fecha de nacimiento en una sola caja «DD / MM / AAAA» (paso 4 de /reservar/ y /agenda/, 21-dic-2026):
// cómo se arma el valor que va al servidor, cómo se sabe si la fecha existe y qué hace cada tecla del
// teclado de números propio. La lógica vive en src/data/fecha-nacimiento.js, sin DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armarFecha, fechaExiste, estadoFecha, fechaLegible, teclear, LARGOS } from '../../src/data/fecha-nacimiento.js';
import { validarDatos } from '../../src/data/validar-datos.js';

test('armarFecha: AAAA-MM-DD, el mismo formato que mandaban las tres listas', () => {
  assert.equal(armarFecha('27', '03', '1990'), '1990-03-27');
  assert.equal(armarFecha('5', '3', '1990'), '1990-03-05', 'día y mes de un dígito se completan con 0');
  assert.equal(armarFecha(' 05', '12 ', '2001'), '2001-12-05');
});

test('armarFecha: vacío si falta una parte o el año no tiene 4 cifras (el validador lo rechaza)', () => {
  assert.equal(armarFecha('', '03', '1990'), '');
  assert.equal(armarFecha('27', '', '1990'), '');
  assert.equal(armarFecha('27', '03', ''), '');
  assert.equal(armarFecha('27', '03', '199'), '');
  assert.equal(armarFecha('2a', '03', '1990'), '');
  assert.equal(armarFecha('123', '03', '1990'), '');
});

test('armarFecha no esconde una fecha que no existe: la rechaza el validador, como antes', () => {
  assert.equal(armarFecha('31', '02', '1990'), '1990-02-31');
  const datos = { nombres: 'Ana', apellido_paterno: 'Prueba', tipo_documento: 'dni', documento: '12345678',
    whatsapp: '+51900000001', email: 'ana@ejemplo.pe', acepto: true, para_mi: true };
  assert.equal(validarDatos({ ...datos, fecha_nacimiento: armarFecha('31', '02', '1990') }, '2026-12-21').ok, false);
  assert.equal(validarDatos({ ...datos, fecha_nacimiento: armarFecha('28', '2', '1990') }, '2026-12-21').ok, true);
});

test('fechaExiste: días de cada mes y años bisiestos', () => {
  assert.equal(fechaExiste('31', '02', '1990'), false);
  assert.equal(fechaExiste('30', '02', '2000'), false);
  assert.equal(fechaExiste('29', '02', '2000'), true, '2000 es bisiesto');
  assert.equal(fechaExiste('29', '02', '1900'), false, '1900 no lo es');
  assert.equal(fechaExiste('31', '04', '1990'), false);
  assert.equal(fechaExiste('31', '12', '1990'), true);
  assert.equal(fechaExiste('00', '01', '1990'), false);
  assert.equal(fechaExiste('10', '13', '1990'), false);
  assert.equal(fechaExiste('10', '00', '1990'), false);
});

test('estadoFecha: vacía, incompleta, inválida o válida (lo que pinta la caja)', () => {
  assert.equal(estadoFecha('', '', ''), 'vacia');
  assert.equal(estadoFecha('27', '03', '19'), 'incompleta');
  assert.equal(estadoFecha('31', '02', '1990'), 'invalida');
  assert.equal(estadoFecha('27', '03', '1990'), 'valida');
});

test('fechaLegible: «27 de marzo de 1990»', () => {
  assert.equal(fechaLegible('1990-03-27'), '27 de marzo de 1990');
  assert.equal(fechaLegible('2001-12-05'), '5 de diciembre de 2001');
  assert.equal(fechaLegible(''), '');
});

test('teclado: cada parte se llena y salta sola a la siguiente', () => {
  assert.deepEqual(LARGOS, [2, 2, 4]);
  let s = { partes: ['', '', ''], actual: 0 };
  for (const t of '27031990') s = teclear(s.partes, s.actual, t);
  assert.deepEqual(s, { partes: ['27', '03', '1990'], actual: 2 });
  // Con el año lleno, otra cifra no hace nada.
  assert.deepEqual(teclear(s.partes, s.actual, '5'), s);
});

test('teclado: ⌫ borra la última cifra y, con la parte vacía, vuelve a la anterior y borra ahí', () => {
  let s = teclear(['27', '', ''], 1, 'borrar');
  assert.deepEqual(s, { partes: ['2', '', ''], actual: 0 }, 'mes vacío: vuelve al día y borra su última cifra');
  s = teclear(['27', '03', '1'], 2, 'borrar');
  assert.deepEqual(s, { partes: ['27', '03', ''], actual: 2 });
  s = teclear(['', '', ''], 0, 'borrar');
  assert.deepEqual(s, { partes: ['', '', ''], actual: 0 }, 'en el día vacío no hay a dónde volver');
});

test('teclado: una parte ya llena que se vuelve a tocar pasa la cifra a la siguiente', () => {
  assert.deepEqual(teclear(['27', '', ''], 0, '0'), { partes: ['27', '0', ''], actual: 1 });
  assert.deepEqual(teclear(['27', '0', ''], 1, 'x'), { partes: ['27', '0', ''], actual: 1 }, 'solo cifras');
});
