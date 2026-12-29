// Los enlaces con datos en la ruta: que cada uno caiga donde debe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolverSalto, saltar } from './saltos.mjs';

const resolver = (url) => resolverSalto(new URL(url, 'https://www.ajlnutricion.com').href);

test('saltos: cada forma de enlace cae en su página con la guía y el origen', () => {
  const casos = {
    '/guia/snacks-de-cine/ig-reel-paneton-261207': '/guia/?g=snacks-de-cine&o=ig-reel-paneton-261207',
    '/guia/snacks-de-cine/ig-reel-paneton-261207/': '/guia/?g=snacks-de-cine&o=ig-reel-paneton-261207',
    '/guia/snacks-de-cine': '/guia/?g=snacks-de-cine',
    '/guia/snacks-de-cine/': '/guia/?g=snacks-de-cine',
    '/v/ig-reel-cena-261210': '/?o=ig-reel-cena-261210',
    '/v/ig-reel-cena-261210/': '/?o=ig-reel-cena-261210',
    '/v/ig-reel-cena-261210/reservar': '/reservar?o=ig-reel-cena-261210',
    '/v/ig-reel-cena-261210/reservar/': '/reservar/?o=ig-reel-cena-261210',
    '/v/ig-x-261210/reservar/navidad': '/reservar/?plan=navidad&o=ig-x-261210',
    '/v/ig-x-261210/reservar/constancia/3': '/reservar/?plan=constancia&meses=3&o=ig-x-261210',
    '/v/ig-x-261210/reservar/constancia/3/mensual': '/reservar/?plan=constancia&meses=3&forma=mensual&o=ig-x-261210',
    '/v/ig-x-261210/testimonios/': '/testimonios/?o=ig-x-261210',
  };
  for (const [desde, hacia] of Object.entries(casos)) {
    assert.deepEqual(resolver(desde), { destino: hacia, estado: 302 }, desde);
  }
});

test('saltos: lo que agrega ManyChat o Instagram se descarta en el salto', () => {
  assert.equal(resolver('/guia/g/ig-a-261209?mcp_token=abc&fbclid=x').destino, '/guia/?g=g&o=ig-a-261209');
  assert.equal(resolver('/v/ig-a-261209?mcp_token=abc').destino, '/?o=ig-a-261209');
});

test('saltos: /guia/ sola y las demás páginas no se tocan', () => {
  for (const p of ['/guia/', '/', '/reservar/', '/panel/', '/privacidad/']) assert.equal(resolver(p), null, p);
  assert.equal(resolver('/checkout/constancia').destino, '/reservar/?plan=constancia');
});

test('saltos: plan de 2 días, enlace personal y checkout rellenan el dato', () => {
  const casos = {
    '/plan-2-dias/ig-story-261224': '/plan-2-dias/?o=ig-story-261224',
    '/mis-2-dias/Ab3_x-9/': '/mis-2-dias/?e=Ab3_x-9',
    '/v/ig/plan-2-dias': '/plan-2-dias?o=ig',
  };
  for (const [desde, hacia] of Object.entries(casos)) assert.equal(resolver(desde).destino, hacia, desde);
  assert.deepEqual(resolver('/checkout/constancia/'), { destino: '/reservar/?plan=constancia', estado: 301 });
});

test('saltos: las páginas y sus archivos pasan de largo, y no se sale del sitio', async () => {
  for (const p of ['/plan-2-dias', '/plan-2-dias/', '/mis-2-dias/?e=x', '/mis-2-dias/index.html', '/checkout/']) assert.equal(resolver(p), null, p);
  assert.ok(!resolver('/v/ig//otro.example/x').destino.startsWith('//'));
  const sigue = await saltar({ request: new Request('https://x.pe/guia/'), next: () => 'pagina' });
  assert.equal(sigue, 'pagina');
});

test('saltos: cada familia tiene su función y _redirects no lleva comodines', () => {
  for (const f of ['v', 'guia', 'plan-2-dias', 'mis-2-dias', 'checkout']) assert.ok(existsSync(new URL(`../../functions/${f}/[[ruta]].js`, import.meta.url)), f);
  const reglas = readFileSync(new URL('../../public/_redirects', import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('/'));
  for (const l of reglas) assert.ok(!/[:*]/.test(l), l);
});
