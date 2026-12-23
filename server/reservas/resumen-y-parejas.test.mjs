// Pedidos de Alejandro del 21-dic-2026 para /reservar/: Parejas igual que la lista de planes, el resumen del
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

// Alejandro, 22-dic-2026 (mockup C2): el Plan Parejas ya no tiene pantalla propia; sus opciones son filas de la
// lista de planes, con el mismo dibujo que las demás y nombradas por sesiones al mes.
test('Parejas en la lista de planes: filas con bolita como las demás, sin precio grande ni botón por fila', () => {
  const lista = sinComentarios(leer('src/components/ListaPlanes.astro'));
  assert.match(lista, /<input type="radio" name=\{nombre\} value=\{o\.id\} data-tipo="pareja" data-meses=\{o\.meses\}/);
  assert.match(lista, /<span class="lp-op-tx"><b[^>]*>\{o\.fila\}<\/b><small[^>]*>\{o\.filaDetalle\}<\/small><\/span>/);
  // El precio a la derecha, con su unidad entera en una línea («al mes, cada uno»; 22-dic-2026).
  assert.match(lista, /<span class="lp-pr"><strong>\{formatoSoles\(o\.precio\)\}<\/strong><span class="lp-u">\{o\.unidad\}<\/span><\/span>/);
  // Y en los planes para ti: el número que cambia con la barra de meses va dentro del precio de la derecha.
  assert.match(lista, /<span class="lp-pr"><strong>S\/<span class="lp-num" data-precios=/);
  assert.ok(!lista.includes('>Elegir<'));
  assert.equal((lista.match(/data-lp-seguir/g) || []).length, 1, 'un solo botón para toda la lista');
  assert.equal(OPCIONES_PAREJA.filter((o) => o.recomendada).length, 1, 'una sola marcada al abrir el grupo');
  assert.equal(OPCIONES_PAREJA[0].fila, '7 sesiones en 3\u00a0meses');
  assert.equal(OPCIONES_PAREJA[0].nombre, '7 sesiones · 3 meses', 'el resumen del paso 4 sigue diciendo cuántas sesiones son');
});

test('bolitas: la pantalla de la transferencia es «Pago»', () => {
  assert.equal(bolitaDe('pt'), 4);
});
