// Paso `pp` de /reservar/: tarjetas del Plan Parejas y total de los dos (aprobado por Alejandro el 21-dic-2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OPCIONES_PAREJA, preguntaForma, totalPareja } from '../../src/data/pago-parejas.js';
import { parejaDe } from './pareja.mjs';

const [siete, cinco, mes] = OPCIONES_PAREJA;

test('las tarjetas: 7 sesiones primero (la recomendada), luego 5 y al final 1 mes', () => {
  assert.deepEqual(OPCIONES_PAREJA.map((o) => o.id), ['pareja_constancia', 'pareja_acompanamiento', 'pareja_mes']);
  assert.deepEqual(OPCIONES_PAREJA.map((o) => o.nombre), ['7 sesiones · 3 meses', '5 sesiones · 3 meses', '3 sesiones · 1 mes']);
  assert.deepEqual(OPCIONES_PAREJA.map((o) => o.detalle), ['3 el primer mes, luego cada 15 días', '3 el primer mes, luego 1 al mes', 'Un mes de seguimiento']);
  assert.deepEqual(OPCIONES_PAREJA.map((o) => `S/${o.precio} ${o.unidad}`), ['S/325 al mes, cada uno', 'S/275 al mes, cada uno', 'S/420 cada uno']);
  assert.deepEqual(OPCIONES_PAREJA.map((o) => o.recomendada), [true, false, false]);
});

test('el total de los dos, letra por letra', () => {
  assert.equal(totalPareja(siete, 'mensual'), 'S/650 al mes los dos · 3 cobros automáticos con tarjeta');
  assert.equal(totalPareja(siete, 'completo'), 'S/1.950 los dos, en un solo pago');
  assert.equal(totalPareja(cinco, 'mensual'), 'S/550 al mes los dos · 3 cobros automáticos con tarjeta');
  assert.equal(totalPareja(cinco, 'completo'), 'S/1.650 los dos, en un solo pago');
  assert.equal(totalPareja(mes, 'completo'), 'S/840 los dos, en un solo pago');
  assert.equal(totalPareja(siete, null), '', 'sin elegir forma no hay total');
});

test('la forma de pago se pregunta solo en las de 3 meses y con el pago mensual abierto', () => {
  assert.equal(preguntaForma(siete, true), true);
  assert.equal(preguntaForma(siete, false), false);
  assert.equal(preguntaForma(mes, true), false);
});

test('lo que se muestra es lo que cobra el servidor', () => {
  for (const o of OPCIONES_PAREJA) {
    const d = parejaDe(o.id);
    assert.deepEqual([o.meses, o.total * 100, o.cuota && o.cuota * 100], [d.meses, d.total_centimos, d.cuota_centimos], o.id);
  }
});
