import { test } from 'node:test';
import assert from 'node:assert/strict';
import { etiqueta, armarEnlace, limpiarPalabra } from '../../src/data/enlace-video.js';
import { LINKS_RESERVA } from '../../src/data/links-reserva.js';

test('etiqueta: canal-tipo-palabra-aammdd, palabra sin tildes', () => {
  assert.equal(etiqueta({ canal: 'ig', pieza: 'reel', palabra: 'Panetón Light', dia: '2026-12-07' }), 'ig-reel-paneton-light-261207');
  assert.equal(etiqueta({ canal: 'ig', pieza: 'reel', palabra: '', dia: '2026-12-07' }), null);
  assert.equal(etiqueta({ canal: 'ig', pieza: 'reel', palabra: 'x', dia: '' }), null);
  assert.equal(limpiarPalabra('  ¡Snacks de CINE!  '), 'snacks-de-cine');
});

test('enlaces de guía, portada y página', () => {
  const o = 'ig-reel-cine-261210';
  assert.equal(armarEnlace({ tipo: 'guia', guia: 'snacks-de-cine' }, o), 'https://www.ajlnutricion.com/guia/snacks-de-cine/ig-reel-cine-261210');
  assert.equal(armarEnlace({ tipo: 'portada' }, o), 'https://www.ajlnutricion.com/v/ig-reel-cine-261210');
  assert.equal(armarEnlace({ tipo: 'pagina', ruta: '/condiciones/' }, o), 'https://www.ajlnutricion.com/v/ig-reel-cine-261210/condiciones/');
  assert.equal(armarEnlace({ tipo: 'pagina', ruta: '/x?y=1' }, o), null);
  assert.equal(armarEnlace({ tipo: 'guia', guia: 'snacks-de-cine' }, '{{cuf}}'), null);
});

test('cada link de reserva del panel se convierte en uno con etiqueta', () => {
  for (const l of LINKS_RESERVA) {
    for (const ruta of [l.ruta, l.rutaMensual].filter(Boolean)) {
      const u = armarEnlace({ tipo: 'reservar', ruta }, 'ig-reel-a-261210');
      assert.match(u, /^https:\/\/www\.ajlnutricion\.com\/v\/ig-reel-a-261210\/reservar\/[a-z0-9_]+(\/\d+(\/mensual)?)?$/, ruta);
      if (ruta.includes('forma=mensual')) assert.ok(u.endsWith('/mensual'));
    }
  }
});
