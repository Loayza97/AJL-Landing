// Plan Parejas en el panel del equipo: lo que se decide sin DOM (tarea 13). Datos inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chipPareja, planDeLinkPareja, agruparSuscripciones, estadoSuscripcion, traspasoPendiente, textoLimite, MSJ_TRASPASO_409 } from './vista-parejas.mjs';

test('chip de pareja: con el nombre de la otra persona, o solo «Pareja»', () => {
  assert.equal(chipPareja({ orden: 1, con: 'Beto Prueba' }), 'Pareja con Beto Prueba');
  assert.equal(chipPareja({ con: 'Beto' }), 'Pareja con Beto');
  assert.equal(chipPareja({ orden: 2, con: null }), 'Pareja');
  assert.equal(chipPareja(undefined), null);
});

test('plan del link de pareja: solo desde la persona 1 de una compra web de pareja que no está cancelada', () => {
  const web = { procedencia: 'web' };
  assert.equal(planDeLinkPareja({ ...web, pareja: { orden: 1 }, producto_id: 'pareja_constancia' }), 'pareja_constancia:3');
  assert.equal(planDeLinkPareja({ ...web, pareja: { orden: 1 }, producto_id: 'pareja_mes' }), 'pareja_mes');
  assert.equal(planDeLinkPareja({ ...web, pareja: { orden: 2 }, producto_id: 'pareja_constancia' }), null);
  assert.equal(planDeLinkPareja({ ...web, pareja: { orden: 1 }, producto_id: 'pareja_constancia', cancelada: true }), null);
  assert.equal(planDeLinkPareja({ ...web, producto_id: 'constancia' }), null);
  assert.equal(planDeLinkPareja({ ...web, pareja: { orden: 1 }, producto_id: 'inventado' }), null);
});

test('plan del link de pareja: una cita que agendó otro link de pareja no ofrece el botón', () => {
  assert.equal(planDeLinkPareja({ procedencia: 'link', pareja: { orden: 1 }, producto_id: 'pareja_constancia' }), null);
  assert.equal(planDeLinkPareja({ pareja: { orden: 1 }, producto_id: 'pareja_constancia' }), null);
});

test('suscripciones: la hija va justo bajo su madre; una hija sin madre en la lista queda suelta', () => {
  const filas = [{ id: 'a' }, { id: 'h1', pareja_de: 'm' }, { id: 'm' }, { id: 'h2', pareja_de: 'ausente' }, { id: 'b' }];
  const r = agruparSuscripciones(filas);
  assert.deepEqual(r.map((x) => [x.fila.id, x.hija, x.suelta]), [['a', false, false], ['m', false, false], ['h1', true, false], ['h2', true, true], ['b', false, false]]);
});

test('estado: el traspaso vencido gana al motivo «paciente_boton»', () => {
  const vencida = { estado: 'cancelada', motivo_cancelacion: 'paciente_boton', traspaso_estado: 'vencido' };
  assert.deepEqual(estadoSuscripcion(vencida), { texto: 'Cancelada', detalle: 'Traspaso vencido: nadie lo cerró a tiempo' });
  assert.doesNotMatch(JSON.stringify(estadoSuscripcion(vencida)), /paciente/i);
  assert.deepEqual(estadoSuscripcion({ estado: 'cancelada', motivo_cancelacion: 'paciente_boton' }), { texto: 'Cancelada', detalle: 'Canceló el paciente' });
  assert.equal(estadoSuscripcion({ estado: 'cancelada', motivo_cancelacion: 'equipo', traspaso_estado: 'hecho' }).detalle, 'Traspaso hecho');
  assert.equal(estadoSuscripcion({ estado: 'activa', traspaso_estado: 'pendiente' }).detalle, 'Traspaso pendiente');
  assert.deepEqual(estadoSuscripcion({ estado: 'activa' }), { texto: 'Activa', detalle: null });
  assert.equal(estadoSuscripcion({ estado: 'cancelada', motivo_cancelacion: 'cobro_fallido' }).detalle, 'Cobro fallido');
});

test('«Traspaso hecho» solo en filas activas con el traspaso pendiente', () => {
  assert.equal(traspasoPendiente({ estado: 'activa', traspaso_estado: 'pendiente' }), true);
  assert.equal(traspasoPendiente({ estado: 'cancelada', traspaso_estado: 'pendiente' }), false);
  assert.equal(traspasoPendiente({ estado: 'activa', traspaso_estado: 'vencido' }), false);
  assert.equal(traspasoPendiente({ estado: 'activa' }), false);
});

test('límite del traspaso: fecha y hora de Lima', () => {
  assert.equal(textoLimite('2026-10-20T15:00:00Z'), 'Límite: mar 20 oct, 10:00 a. m.');
  assert.equal(textoLimite(null), null);
  assert.match(MSJ_TRASPASO_409, /409|ya no/i);
});
