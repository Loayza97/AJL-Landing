// Pedidos de Alejandro del 21-dic-2026 para /reservar/: el paso `pp` igual que la lista de planes, el resumen del
// paso de datos con las sesiones y el monto según la forma de pago (entero si paga todo, el de cada mes si no).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { d1DePrueba } from './d1-prueba.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';
import { handleApartar } from '../handlers/reservas.mjs';
import { resumenReserva, tituloPareja } from '../../src/data/resumen-reserva.js';
import { OPCIONES_PAREJA } from '../../src/data/pago-parejas.js';
import { bolitaDe } from '../../src/data/pasos-reserva.js';

const leer = (ruta) => readFileSync(new URL(`../../${ruta}`, import.meta.url), 'utf8');
const sinComentarios = (t) => t.replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*\/\/.*$/gm, '');
const env = { SUSCRIPCIONES_ABIERTAS: '1', PAREJAS_ABIERTAS: '1' };

// Lo que ve la persona arriba del formulario, con lo que de verdad responde el servidor al apartar.
async function resumenDe(producto, forma, inicio) {
  const d = { db: d1DePrueba(), nutricionistas, ahora: () => new Date('2026-10-05T15:00:00Z'), sendEmail: async () => true,
    google: { listarEventos: async () => [] } };
  const r = await handleApartar(new Request('https://x/a', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ producto, duracion: 3, forma, modalidad: 'video', inicio }) }), env, d);
  assert.equal(r.status, 200);
  const reserva = await r.json();
  return resumenReserva(reserva, { titulo: (reserva.pareja && tituloPareja(producto, OPCIONES_PAREJA)) || reserva.titulo });
}

test('resumen individual: dice las sesiones; todo ahora muestra el total y mes a mes solo la cuota «al mes»', async () => {
  const completo = await resumenDe('constancia', 'completo', '2026-10-06T17:00:00Z');
  assert.equal(completo.titulo, '2 sesiones al mes · 3 meses');
  assert.deepEqual([completo.precio, completo.sufijo], ['S/1.080', '']);
  const mensual = await resumenDe('constancia', 'mensual', '2026-10-06T17:00:00Z');
  assert.match(mensual.titulo, /^2 sesiones al mes · 3 meses/);
  assert.deepEqual([mensual.precio, mensual.sufijo], ['S/360', 'al mes']);
});

test('resumen Plan Parejas: dice las sesiones; todo ahora el total de los dos, mes a mes solo la cuota «al mes»', async () => {
  const completo = await resumenDe('pareja_constancia', 'completo', '2026-10-06T19:00:00Z');
  assert.equal(completo.titulo, 'Plan Parejas · 7 sesiones · 3 meses');
  assert.deepEqual([completo.precio, completo.sufijo], ['S/1.950', 'los dos']);
  const mensual = await resumenDe('pareja_constancia', 'mensual', '2026-10-06T19:00:00Z');
  assert.equal(mensual.titulo, 'Plan Parejas · 7 sesiones · 3 meses');
  assert.deepEqual([mensual.precio, mensual.sufijo], ['S/650', 'al mes, los dos'], 'nunca el total cuando paga mes a mes');
  assert.equal(tituloPareja('pareja_mes', OPCIONES_PAREJA), 'Plan Parejas · 3 sesiones · 1 mes');
  assert.equal(tituloPareja('constancia', OPCIONES_PAREJA), null);
});

test('paso `pp`: filas con bolita como la lista de planes, la recomendada marcada y un solo «Continuar»', () => {
  const pp = sinComentarios(leer('src/components/PlanParejas.astro'));
  assert.match(pp, /<label class:list=\{\['rs-op', 'pp-op'/);
  assert.match(pp, /<input type="radio" name="pp-plan" value=\{o\.id\} checked=\{o\.recomendada\} data-pp-elegir=\{o\.id\}/);
  assert.match(pp, /<span class="rs-op-tx"><b>\{o\.nombre\}<\/b><small>\{formatoSoles\(o\.precio\)\} \{o\.unidad\}<\/small><small>\{o\.detalle\}<\/small><\/span>/);
  // La etiqueta va a la derecha de la fila (después del texto), no como cinta encima; sin precio grande ni botón por fila.
  assert.ok(pp.indexOf('rs-badge') > pp.indexOf('rs-op-tx'));
  assert.ok(!pp.includes('rs-op-p') && !pp.includes('rs-dur') && !pp.includes('>Elegir<'));
  assert.equal((pp.match(/class="rs-btn rs-seguir"/g) || []).length, 1);
  assert.match(pp, /id="pp-ir" data-pp-compra hidden>Continuar</);
  assert.ok(pp.includes('class="rs-k"'));
  assert.equal(OPCIONES_PAREJA.filter((o) => o.recomendada).length, 1, 'una sola marcada al entrar');
  assert.equal(OPCIONES_PAREJA[0].nombre, '7 sesiones · 3 meses');
});

test('bolitas: la pantalla de la transferencia es «Pago»', () => {
  assert.equal(bolitaDe('pt'), 4);
});

test('paso `pp`: «¿Cómo quieren pagar?» con las filas del paso 2, el cobro mensual primero y marcado, y los montos de los datos', async () => {
  const { lineasFormaPareja } = await import('../../src/data/pago-parejas.js');
  const pp = sinComentarios(leer('src/components/PlanParejas.astro'));
  assert.ok(!/rs-seg\b(?!uir)|rs-seg-op/.test(pp), 'sin el selector deslizante');
  assert.match(pp, /<h2 id="pp-forma-t">¿Cómo quieren pagar\?<\/h2>/);
  assert.match(pp, /<label class="rs-op"><input type="radio" name="forma-pareja" id="pp-mensual" value="mensual" checked/);
  assert.ok(pp.indexOf('id="pp-mensual"') < pp.indexOf('id="pp-completo"'), 'el cobro mensual primero (22-dic-2026)');
  const p2 = sinComentarios(leer('src/pages/reservar/index.astro'));
  assert.match(p2, /<input type="radio" name="forma" value="mensual" checked>/, 'paso 2: el cobro mensual marcado');
  assert.ok(p2.indexOf('name="forma" value="mensual"') < p2.indexOf('name="forma" value="completo"'), 'paso 2: el cobro mensual primero');
  const constancia = OPCIONES_PAREJA.find((o) => o.id === 'pareja_constancia');
  assert.deepEqual(lineasFormaPareja(constancia), {
    completo: { titulo: 'Todo ahora', detalle: 'S/1.950 los dos · con transferencia, Yape o tarjeta' },
    mensual: { titulo: 'Un cobro cada mes', detalle: 'S/650 al mes, los dos, durante 3 meses · solo con tarjeta' },
  });
  assert.equal(lineasFormaPareja(OPCIONES_PAREJA.find((o) => o.id === 'pareja_mes')).mensual, null, '1 mes: sin cobro mensual');
});
