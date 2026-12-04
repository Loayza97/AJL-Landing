// Plan Parejas (22-nov-2026): se muestra en la web y se compra por WhatsApp.
// Estas pruebas fijan el catálogo de venta web (parejas se cotiza por producto,
// no por `plans`) y que las cifras son las de la decisión del 22-nov.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plans, planParejas } from '../../src/data/plans.js';
import { cotizar, cotizarConOferta } from './catalogo.mjs';
import { condicionesSuscripcion, penalidadAlCancelar } from '../suscripciones/calculo.mjs';
import { CONDICIONES_VERSION } from '../../src/data/condiciones.js';
import { PRODUCTOS_PAREJA, esPareja, parejaDe, inicioSegunda } from './pareja.mjs';

test('el Plan Parejas no está en `plans`, pero sus tres productos sí se cotizan', () => {
  assert.equal(Object.hasOwn(plans, planParejas.id), false);
  for (const d of [1, 3, 6]) {
    assert.equal(cotizar(planParejas.id, d), null);
    assert.equal(condicionesSuscripcion(planParejas.id, d), null);
  }
  assert.deepEqual(planParejas.paquetes.map((o) => o.id), ['pareja_acompanamiento', 'pareja_constancia']);
  assert.equal(planParejas.mesSuelto.id, 'pareja_mes');
  assert.equal(planParejas.mesSuelto.internalName, 'Pareja 1 mes');
  assert.deepEqual(PRODUCTOS_PAREJA, ['pareja_acompanamiento', 'pareja_constancia', 'pareja_mes']);
  assert.equal(esPareja('pareja_mes'), true);
  assert.equal(esPareja('basico'), false);
  assert.equal(parejaDe('basico'), null);
  assert.deepEqual(parejaDe('pareja_constancia'), { id: 'pareja_constancia', internalName: 'Pareja Constancia', sesiones: 7, meses: 3, total_centimos: 195000, cuota_centimos: 65000 });
  assert.deepEqual(parejaDe('pareja_mes'), { id: 'pareja_mes', internalName: 'Pareja 1 mes', sesiones: 3, meses: 1, total_centimos: 84000, cuota_centimos: null });
});

test('cotizar parejas: total de la pareja y mitad por persona', () => {
  const c = cotizar('pareja_constancia', 3, 'completo');
  assert.equal(c.monto_centimos, 195000); assert.equal(c.por_persona_centimos, 97500); assert.equal(c.pareja, true);
  assert.equal(c.titulo, 'Plan Parejas · Constancia, 3 meses');
  assert.equal(cotizar('pareja_acompanamiento', 3, 'completo').monto_centimos, 165000);
  assert.equal(cotizar('pareja_acompanamiento', 3, 'completo').titulo, 'Plan Parejas · Acompañamiento, 3 meses');
  assert.equal(cotizar('pareja_mes', 1, 'completo').monto_centimos, 84000);
  assert.equal(cotizar('pareja_mes', 1, 'completo').titulo, 'Plan Parejas · 1 mes');
  const m = cotizar('pareja_constancia', 3, 'mensual');
  assert.equal(m.monto_centimos, 65000); assert.equal(m.por_persona_centimos, 32500);
  assert.equal(m.precio_mes_centimos, 84000); assert.equal(m.cobros, 3);
  assert.equal(m.forma, 'mensual'); assert.equal(m.precio_3m_centimos, null);
  assert.equal(m.peso, 1); assert.equal(m.requiereDni, true); assert.equal(m.duracion_meses, 3);
  assert.equal(cotizar('pareja_acompanamiento', 3, 'mensual').monto_centimos, 55000);
});

test('combinaciones de pareja que no existen', () => {
  assert.equal(cotizar('pareja_mes', 1, 'mensual'), null);
  assert.equal(cotizar('pareja_constancia', 1, 'completo'), null);
  assert.equal(cotizar('pareja_constancia', 6, 'mensual'), null);
});

test('penalidad por persona y de la pareja', () => {
  const pena = (producto, personas, cobros) => {
    const c = condicionesSuscripcion(producto, 3, personas);
    return penalidadAlCancelar({ cuota_centimos: c.cuota_centimos, precio_mes_centimos: c.precio_mes_centimos,
      precio_3m_centimos: null, cobros_aprobados: cobros, duracion_meses: 3 });
  };
  assert.equal(pena('pareja_acompanamiento', 1, 1), 14500); assert.equal(pena('pareja_acompanamiento', 1, 2), 29000);
  assert.equal(pena('pareja_constancia', 1, 1), 9500); assert.equal(pena('pareja_constancia', 1, 2), 19000);
  assert.equal(pena('pareja_constancia', 2, 1), 19000); assert.equal(pena('pareja_constancia', 1, 3), 0);
});

test('sin `personas`, condicionesSuscripcion cuenta a la pareja (2)', () => {
  assert.equal(condicionesSuscripcion('pareja_constancia', 3).cuota_centimos, 65000);
});

test('Black Friday no rebaja parejas', () => {
  const ahoraBf = new Date('2026-12-01T12:00:00-05:00'); // dentro de la oferta (ver blackfriday.test.mjs)
  assert.equal(cotizarConOferta('pareja_mes', 1, 'completo', ahoraBf).monto_centimos, 84000);
});

test('inicioSegunda suma los minutos de cada uno', () => {
  assert.equal(inicioSegunda('2026-10-06T21:00:00Z', 60), '2026-10-06T22:00:00Z');
  assert.equal(inicioSegunda('2026-10-06T21:00:00Z', 30), '2026-10-06T21:30:00Z');
});

test('precios de la decisión del 22-nov: 275 / 325 al mes cada uno, mes suelto 420', () => {
  const [cinco, siete] = planParejas.paquetes;
  assert.deepEqual([cinco.sesiones, cinco.cadaUno, cinco.totalLosDos], [5, 275, 1650]);
  assert.deepEqual([siete.sesiones, siete.cadaUno, siete.totalLosDos], [7, 325, 1950]);
  assert.equal(planParejas.mesSuelto.cadaUno, 420);
});

test('«los dos» es siempre el doble de «cada uno», y 3 cuotas dan el total', () => {
  for (const o of planParejas.paquetes) {
    assert.equal(o.losDos, 2 * o.cadaUno);
    assert.equal(o.totalLosDos, 3 * o.losDos);
  }
  assert.equal(planParejas.mesSuelto.losDos, 2 * planParejas.mesSuelto.cadaUno);
});

test('solo el de 7 sesiones lleva «Recomendado» y el mensaje lleva la marca de origen', () => {
  assert.deepEqual(planParejas.paquetes.filter((o) => o.highlight).map((o) => o.sesiones), [7]);
  assert.match(planParejas.waMensaje, /vengo de la web/);
  assert.match(planParejas.waMensaje, /Plan Parejas/);
});

test('el «desde» del paso 1 de /reservar/ es la cuota más baja por persona: S/275', async () => {
  const { planParejasDesde } = await import('../../src/data/plans.js');
  assert.equal(planParejasDesde(), 275);
});

test('textos de parejas al día', () => {
  const t = JSON.stringify(planParejas);
  assert.ok(t.includes('Cada uno tiene su sesión, una después de la otra.'));
  assert.ok(t.includes('Sesiones 1 a 1 en Lince o virtuales, y controles virtuales'));
  assert.ok(t.includes('Cada uno con su chat con nuestro equipo'));
  assert.ok(!t.includes('las demás, juntos'));
});
test('subió la versión de las condiciones', () => assert.ok(CONDICIONES_VERSION > '2026-11-30'));
