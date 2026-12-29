import { test } from 'node:test';
import assert from 'node:assert/strict';
import { origenValido, origenDeUtm } from '../../src/data/origen.js';

test('origen: acepta la forma canal-tipo-palabra-fecha y otras formas simples', () => {
  for (const o of ['ig-reel-paneton-261207', 'ig-story-261208a', 'tt-video-paneton-261207', 'ig-bio-evergreen', 'ig']) {
    assert.equal(origenValido(o), o);
  }
});

test('origen: rechaza lo que no tiene forma válida, sin romper', () => {
  for (const o of ['', 'a', 'IG-reel', 'ig_reel', 'ig--reel', '-ig', 'ig-', '9ig', '{{cuf_123}}', 'ig reel', 'pan-tón',
    'x'.repeat(65), null, undefined, 12, {}]) {
    assert.equal(origenValido(o), null, String(o));
  }
  assert.equal(origenValido('x'.repeat(64)), 'x'.repeat(64));
});

test('origen: traduce UTM sin origen y limpia lo que no es letra o número', () => {
  assert.equal(origenDeUtm({ source: 'ig', medium: 'bio', campaign: 'evergreen' }), 'ig-bio-evergreen');
  assert.equal(origenDeUtm({ source: 'IG', medium: 'Stories', campaign: 'navidad_2026' }), 'ig-stories-navidad-2026');
  assert.equal(origenDeUtm({ source: 'ig', campaign: 'oferta.dic' }), 'ig-oferta-dic');
  assert.equal(origenDeUtm({ source: 'ig' }), 'ig');
  assert.equal(origenDeUtm({ source: '__', medium: '', campaign: null }), null);
  assert.equal(origenDeUtm({}), null);
  assert.equal(origenDeUtm({ source: '2026' }), null); // no empieza con letra
});
