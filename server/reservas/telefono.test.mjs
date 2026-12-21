import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAISES, PAISES_FRECUENTES, PAIS_INICIAL, buscarPaises, codigoDePais } from '../../src/data/paises.js';
import { telefonoCompleto, paisDeTelefono, numeroParaPegar, whatsappCompleto } from '../../src/data/telefono.js';

test('Perú es el país inicial y el número se arma con +51', () => {
  assert.equal(PAIS_INICIAL, 'PE');
  assert.deepEqual(PAISES_FRECUENTES[0], ['🇵🇪', 'Perú', '51', 'PE']);
  assert.equal(telefonoCompleto('PE', '987 654 321'), '+51987654321');
  assert.equal(telefonoCompleto('CA', '416 555 0100'), '+14165550100');
  assert.equal(telefonoCompleto('51', '987 654 321'), '+51987654321');
  assert.equal(telefonoCompleto('34', '0612345678'), '+34612345678');
  assert.equal(telefonoCompleto('', '+44 7700 900123'), '+447700900123');
  assert.equal(telefonoCompleto('51', '+1 305 555 0100'), '+13055550100');
});

test('país según el código del número: el más largo gana y sin + queda vacío', () => {
  assert.equal(paisDeTelefono('+51947560349'), 'Perú');
  assert.equal(paisDeTelefono('+593991234567'), 'Ecuador');
  assert.equal(paisDeTelefono('+5491122334455'), 'Argentina');
  assert.equal(paisDeTelefono('+1 305 555 0101'), 'EE.UU.');
  assert.equal(paisDeTelefono('+81312345678'), 'Japón');
  assert.equal(paisDeTelefono('+77012345678'), 'Rusia');
  assert.equal(paisDeTelefono('+999312345678'), '');
  assert.equal(paisDeTelefono('947560349'), '');
  assert.equal(paisDeTelefono(null), '');
});

test('número para pegar en la base: Perú sin +51; otros con código y espacio para que Sheets no borre el +', () => {
  assert.equal(numeroParaPegar('+51920399842'), '920399842');
  assert.equal(numeroParaPegar('+593991234567'), '+593 991234567');
  assert.equal(numeroParaPegar('+81312345678'), '+81 312345678');
  assert.equal(numeroParaPegar(null), '');
});

test('whatsappCompleto: en Perú hacen falta los 9 dígitos; en otros países, lo que acepta el formulario', () => {
  assert.equal(whatsappCompleto('51', '987 654 321'), true);
  assert.equal(whatsappCompleto('51', '987 654'), false);        // a medio escribir
  assert.equal(whatsappCompleto('51', ''), false);
  assert.equal(whatsappCompleto('51', '+1 305 555 0100'), true); // escribió su propio código
  assert.equal(whatsappCompleto('34', '612345678'), true);
  assert.equal(whatsappCompleto('34', '6123'), false);
  assert.equal(whatsappCompleto('', '+44 7700 900123'), true);
  assert.equal(whatsappCompleto('', '7700'), false);
});

// La lista completa (21-dic-2026) no puede cambiar lo que la base maestra ya recibía de los países de antes.
test('los países de la lista corta de antes dan el mismo nombre y el mismo número para pegar', () => {
  const antes = { 51: 'Perú', 1: 'EE.UU.', 34: 'España', 56: 'Chile', 54: 'Argentina', 57: 'Colombia', 593: 'Ecuador', 591: 'Bolivia',
    52: 'México', 58: 'Venezuela', 55: 'Brasil', 39: 'Italia' };
  for (const [codigo, nombre] of Object.entries(antes)) {
    assert.equal(paisDeTelefono(`+${codigo}987654321`), nombre);
    assert.equal(numeroParaPegar(`+${codigo}987654321`), codigo === '51' ? '987654321' : `+${codigo} 987654321`);
  }
});

test('lista de países: 200, cada uno con su ISO, y solo +1, +7 y +39 se comparten', () => {
  assert.equal(PAISES.length, 200);
  assert.equal(new Set(PAISES.map((p) => p[3])).size, 200);
  const cuantos = {};
  for (const [, , c] of PAISES) { assert.match(c, /^\d{1,3}$/); cuantos[c] = (cuantos[c] ?? 0) + 1; }
  assert.deepEqual(Object.keys(cuantos).filter((c) => cuantos[c] > 1), ['1', '7', '39']);
  assert.deepEqual(PAISES_FRECUENTES.map((p) => p[3]), ['PE', 'US', 'ES', 'CA', 'GB', 'CL', 'MX', 'PA']);
  assert.equal(codigoDePais('GB'), '44');
  assert.equal(codigoDePais('51'), '51');
  assert.equal(codigoDePais(''), '');
});

test('buscador de países: por nombre sin tildes, por código y por otros nombres', () => {
  const isos = (t) => buscarPaises(t).map((p) => p[3]);
  assert.equal(isos('').length, 200);
  assert.deepEqual(isos('panam'), ['PA']);
  assert.deepEqual(isos('CANADÁ'), ['CA']);
  assert.deepEqual(isos('+507'), ['PA']);
  assert.equal(isos('44')[0], 'GB');
  assert.deepEqual(isos('Inglaterra'), ['GB']);
  assert.deepEqual(isos('usa'), ['US']);
  assert.deepEqual(isos('qatar'), ['QA']);
  assert.equal(isos('guinea')[0], 'GN', 'primero los que empiezan con lo escrito');
  assert.deepEqual(isos('zzz'), []);
});
