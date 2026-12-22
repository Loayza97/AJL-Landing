// Las opciones del Plan Parejas de la lista de planes (ListaPlanes.astro) y los textos de «¿Cómo quieren pagar?» del paso 4.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OPCIONES_PAREJA } from '../../src/data/pago-parejas.js';
import { lineasForma, reservaConForma } from '../../src/data/resumen-reserva.js';
import { parejaDe } from './pareja.mjs';

test('las opciones: 2 sesiones al mes primero (la recomendada), luego 1 al mes y al final la de 1 mes', () => {
  assert.deepEqual(OPCIONES_PAREJA.map((o) => o.id), ['pareja_constancia', 'pareja_acompanamiento', 'pareja_mes']);
  // El nombre del resumen del paso 4 («Plan Parejas · 7 sesiones · 3 meses»).
  assert.deepEqual(OPCIONES_PAREJA.map((o) => o.nombre), ['7 sesiones · 3 meses', '5 sesiones · 3 meses', '3 sesiones · 1 mes']);
  assert.deepEqual(OPCIONES_PAREJA.map((o) => `S/${o.precio} ${o.unidad}`), ['S/325 al mes, cada uno', 'S/275 al mes, cada uno', 'S/420 cada uno']);
  assert.deepEqual(OPCIONES_PAREJA.map((o) => o.recomendada), [true, false, false]);
});

// Alejandro, 22-dic-2026 (mockup C2): las filas de Parejas se nombran como los planes individuales, por sesiones al mes.
test('las filas de la lista de planes se nombran por sesiones al mes, y debajo dicen cuántas sesiones son', () => {
  assert.deepEqual(OPCIONES_PAREJA.map((o) => o.fila), ['Parejas · 2 sesiones al mes', 'Parejas · 1 sesión al mes', 'Parejas · 3 sesiones en el mes']);
  assert.deepEqual(OPCIONES_PAREJA.map((o) => o.filaDetalle),
    ['7 sesiones: 3 el primer mes, luego cada 15 días', '5 sesiones: 3 el primer mes, luego 1 al mes', 'Un mes de seguimiento']);
  assert.deepEqual(OPCIONES_PAREJA.map((o) => o.meses), [3, 3, 1]);
});

// «¿Cómo quieres pagar?» va en el paso 4 con los montos que cotizó el servidor (`formas`).
test('las dos filas de la forma de pago, letra por letra, para uno y para dos', () => {
  const uno = lineasForma({ completo: { monto_centimos: 195000 }, mensual: { monto_centimos: 32500, cobros: 6 } });
  assert.deepEqual(uno.mensual, { titulo: 'Un cobro cada mes', detalle: 'S/325 al mes, durante 6 meses · solo con tarjeta' });
  assert.deepEqual(uno.completo, { titulo: 'Todo ahora', detalle: 'S/1.950 · con transferencia, Yape o tarjeta' });
  const dos = lineasForma({ completo: { monto_centimos: 195000 }, mensual: { monto_centimos: 65000, cobros: 3 } }, { pareja: true });
  assert.deepEqual(dos.mensual, { titulo: 'Un cobro cada mes', detalle: 'S/650 al mes, los dos, durante 3 meses · solo con tarjeta' });
  assert.deepEqual(dos.completo, { titulo: 'Todo ahora', detalle: 'S/1.950 los dos · con transferencia, Yape o tarjeta' });
});

test('la reserva con una forma lleva el monto que el servidor cotizó para esa forma', () => {
  const r = { token: 't', forma_pago: 'completo', monto_centimos: 195000, cobros: null,
    formas: { completo: { monto_centimos: 195000 }, mensual: { monto_centimos: 32500, cobros: 6 } } };
  assert.deepEqual(
    (({ forma, forma_pago, monto_centimos, cobros }) => ({ forma, forma_pago, monto_centimos, cobros }))(reservaConForma(r, 'mensual')),
    { forma: 'mensual', forma_pago: 'mensual', monto_centimos: 32500, cobros: 6 });
  assert.deepEqual(
    (({ forma, monto_centimos, cobros }) => ({ forma, monto_centimos, cobros }))(reservaConForma(r, 'completo')),
    { forma: 'completo', monto_centimos: 195000, cobros: null });
  assert.equal(reservaConForma({ ...r, formas: { completo: { monto_centimos: 195000 }, mensual: null } }, 'mensual').monto_centimos, 195000,
    'si el servidor no ofrece esa forma, la reserva queda tal cual');
  assert.equal(r.forma_pago, 'completo', 'no cambia la reserva original');
});

test('lo que se muestra es lo que cobra el servidor', () => {
  for (const o of OPCIONES_PAREJA) {
    const d = parejaDe(o.id);
    assert.deepEqual([o.meses, o.total * 100, o.cuota && o.cuota * 100], [d.meses, d.total_centimos, d.cuota_centimos], o.id);
  }
});
