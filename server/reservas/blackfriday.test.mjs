import test from 'node:test';
import assert from 'node:assert/strict';
import { BF_INICIO, BF_FIN, BF_FIN_TEXTO, bfActivo, descuentoDe, descuentoMaxDe, descuentoMaxGlobal, precioMesBf } from '../../src/data/blackfriday.js';
import { cotizar, cotizarConOferta } from './catalogo.mjs';

const dentro = new Date('2026-12-01T12:00:00-05:00'); // el día que se añadió al extender la campaña
const ultimo = new Date('2026-12-01T23:59:59-05:00');
const medianoche = new Date('2026-12-02T00:00:00-05:00');

test('la campaña termina exactamente a las 00:00 del 2-dic, hora de Lima (extendida un día el 29-nov-2026)', () => {
  assert.equal(BF_FIN, '2026-12-02T00:00:00-05:00');
  assert.match(BF_FIN_TEXTO, /^martes 1 de diciembre, 11:59 p\. m\./);
  assert.equal(bfActivo(Date.parse(BF_INICIO) - 1), false);
  assert.equal(bfActivo(dentro.getTime()), true);
  assert.equal(bfActivo(ultimo.getTime()), true);
  assert.equal(bfActivo(medianoche.getTime()), false);
});

test('porcentajes: mes 10, paquetes como en el Cyber', () => {
  assert.deepEqual([1, 3, 6].map((m) => descuentoDe('acompanamiento', m)), [10, 16, 22]);
  assert.deepEqual([1, 3, 6].map((m) => descuentoDe('constancia', m)), [10, 18, 26]);
  assert.deepEqual([1, 3, 6].map((m) => descuentoDe('transformacion', m)), [10, 15, 22]);
  assert.equal(descuentoMaxDe('constancia'), 26);
  assert.equal(descuentoMaxGlobal(), 26);
  assert.equal(descuentoDe('basico', 1), 0);
});

test('precio del mes con descuento; sin descuento para lo que no es plan mensual', () => {
  assert.deepEqual(['acompanamiento', 'constancia', 'transformacion'].map(precioMesBf), [288, 396, 540]);
  assert.equal(precioMesBf('basico'), null);
  assert.equal(precioMesBf('evaluacion'), null);
  assert.equal(precioMesBf('constructor'), null);
});

test('cobro: solo el mes de pago único, y solo dentro de la ventana', () => {
  assert.equal(cotizarConOferta('constancia', 1, 'completo', dentro).monto_centimos, 39600);
  assert.equal(cotizarConOferta('constancia', 1, 'completo', ultimo).monto_centimos, 39600);
  assert.equal(cotizarConOferta('constancia', 1, 'completo', medianoche).monto_centimos, 44000);
  for (const [p, m, f] of [['constancia', 3, 'completo'], ['constancia', 6, 'completo'], ['constancia', 3, 'mensual'],
    ['basico', 1, 'completo'], ['evaluacion', 1, 'completo']]) {
    assert.deepEqual(cotizarConOferta(p, m, f, dentro), cotizar(p, m, f), `${p} ${m} ${f}`);
  }
  assert.equal(cotizarConOferta('no-existe', 1, 'completo', dentro), null);
});

test('el precio regular no cambia: de él salen los paquetes y la penalidad', () => {
  assert.equal(cotizar('constancia', 1).monto_centimos, 44000);
  assert.equal(cotizar('constancia', 6, 'mensual').precio_mes_centimos, 44000);
});
