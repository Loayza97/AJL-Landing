import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sugerirCorreo } from '../../src/data/sugerir-correo.js';

test('«¿Quisiste decir…?»: corrige errores comunes de dominio y deja tranquilos los correos bien escritos', () => {
  const casos = {
    'ana@gmial.com': 'ana@gmail.com', 'ana@gnail.com': 'ana@gmail.com', 'ana@gmail.con': 'ana@gmail.com',
    'ana@gmail': 'ana@gmail.com', 'ana@hotmial.com': 'ana@hotmail.com', 'ana@hotmail.co': 'ana@hotmail.com',
    'ana@yaho.com': 'ana@yahoo.com', 'ana@outlok.es': 'ana@outlook.es', 'ana@icloud.cm': 'ana@icloud.com',
    'Ana@GMAIL.COM': null, 'ana@gmail.com': null, 'ana@empresa.pe': null, 'ana@ajlnutricion.com': null, 'ana@me.co': null, '': null, 'ana': null,
  };
  for (const [entrada, esperado] of Object.entries(casos)) assert.equal(sugerirCorreo(entrada), esperado, entrada);
});
