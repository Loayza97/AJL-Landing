import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkReserva, linkParejas, conCodigo, consejoPago, destinoLink, LINKS_RESERVA } from '../../src/data/links-reserva.js';

test('links de reserva: con meses va al calendario', () => {
  assert.equal(linkReserva('constancia', 3), '/reservar/?plan=constancia&meses=3');
  assert.deepEqual(destinoLink('constancia', '3'), { paso: 'p3', plan: 'constancia', meses: 3 });
});

// Desde el 22-dic-2026 no hay pantalla de duración: el paso 1 trae la barra de meses.
test('links de reserva: sin meses o con meses que no existen, al paso 1 con ese plan marcado', () => {
  assert.deepEqual(destinoLink('constancia', null), { paso: 'p1', plan: 'constancia' });
  assert.deepEqual(destinoLink('constancia', '4'), { paso: 'p1', plan: 'constancia' });
});

test('links de reserva: pago único al calendario, plan desconocido al paso 1', () => {
  assert.deepEqual(destinoLink('basico'), { paso: 'p3', plan: 'basico' });
  assert.deepEqual(destinoLink('evaluacion', '3'), { paso: 'p3', plan: 'evaluacion' });
  assert.deepEqual(destinoLink('otro', '3'), { paso: 'p1' });
  assert.deepEqual(destinoLink('toString'), { paso: 'p1' });
  assert.deepEqual(destinoLink(null), { paso: 'p1' });
});

test('links de reserva: 3 planes × 3 duraciones + básico + evaluación', () => {
  assert.equal(LINKS_RESERVA.length, 11);
  for (const l of LINKS_RESERVA) {
    const q = new URLSearchParams(l.ruta.split('?')[1]);
    assert.equal(destinoLink(q.get('plan'), q.get('meses')).paso, 'p3', l.ruta);
  }
  assert.ok(LINKS_RESERVA.some((l) => l.ruta === '/reservar/?plan=transformacion&meses=6'));
});

// La forma de pago se elige en el paso 4 (22-dic-2026): el link viejo con &forma=mensual sigue abriendo el
// calendario, y la forma del link ya no decide nada.
test('links de reserva: &forma=mensual de un link viejo se ignora en el destino', () => {
  assert.equal(linkReserva('constancia', 3, 'mensual'), '/reservar/?plan=constancia&meses=3&forma=mensual');
  assert.deepEqual(destinoLink('constancia', '3', 'mensual'), { paso: 'p3', plan: 'constancia', meses: 3 });
  assert.deepEqual(destinoLink('constancia', '1', 'mensual'), { paso: 'p3', plan: 'constancia', meses: 1 });
  assert.deepEqual(destinoLink('basico', null, 'mensual'), { paso: 'p3', plan: 'basico' });
  const c = LINKS_RESERVA.find((l) => l.ruta === '/reservar/?plan=constancia&meses=3');
  assert.equal(c.rutaMensual, '/reservar/?plan=constancia&meses=3&forma=mensual');
  assert.equal(LINKS_RESERVA.find((l) => l.ruta === '/reservar/?plan=basico').rutaMensual, undefined);
});

test('links de reserva: el mes a mes no tiene «Copiar (mensual)» (cobraría sin fin)', () => {
  for (const p of ['acompanamiento', 'constancia', 'transformacion']) {
    assert.equal(LINKS_RESERVA.find((l) => l.ruta === `/reservar/?plan=${p}&meses=1`).rutaMensual, null, p);
    assert.ok(LINKS_RESERVA.find((l) => l.ruta === `/reservar/?plan=${p}&meses=3`).rutaMensual, p);
  }
});

// Ya no hay pantalla propia del Plan Parejas (22-dic-2026): la opción elegida en la portada va directo a su
// calendario, con sus meses; sin opción, al paso 1 con el grupo de Parejas abierto.
test('?plan=parejas: con una opción va a su calendario; sin opción (o con una que no existe), al paso 1 con Parejas abierto', () => {
  assert.deepEqual(destinoLink('parejas', null, null, 'pareja_constancia'), { paso: 'p3', plan: 'pareja_constancia', pareja: true, meses: 3 });
  assert.deepEqual(destinoLink('parejas', null, null, 'pareja_acompanamiento'), { paso: 'p3', plan: 'pareja_acompanamiento', pareja: true, meses: 3 });
  assert.deepEqual(destinoLink('parejas', null, null, 'pareja_mes'), { paso: 'p3', plan: 'pareja_mes', pareja: true, meses: 1 });
  assert.deepEqual(destinoLink('parejas', null, null, 'otra'), { paso: 'p1', parejas: true });
  assert.deepEqual(destinoLink('parejas'), { paso: 'p1', parejas: true });
  assert.deepEqual(destinoLink('parejas', '3', 'mensual'), { paso: 'p1', parejas: true });
  assert.deepEqual(destinoLink('navidad'), { paso: 'p1', parejas: true }, 'la oferta de Navidad terminó: su link abre Parejas');
  assert.deepEqual(destinoLink('constancia', '3', null, 'pareja_mes'), { paso: 'p3', plan: 'constancia', meses: 3 });
});

test('link de Culqi: el de siempre más su código, y el consejo no habla de Mercado Pago', () => {
  for (const ruta of [linkReserva('constancia', 3), linkReserva('evaluacion'), linkParejas('pareja_mes')]) {
    const q = new URLSearchParams(conCodigo(ruta, 'aB_-1234567890').split('?')[1]);
    assert.equal(q.get('k'), 'aB_-1234567890');
    q.delete('k');
    assert.equal(q.toString(), new URLSearchParams(ruta.split('?')[1]).toString());
  }
  assert.match(consejoPago('mercadopago'), /cuenta de Mercado Pago entra con ella\.$/);
  assert.doesNotMatch(consejoPago('culqi'), /Mercado Pago/);
});
