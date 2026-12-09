// Las reglas de public/_redirects se prueban de verdad en la vista previa. Aquí se
// imita lo justo de Cloudflare Pages (gana la primera regla que calza; `:nombre`
// vale por un tramo; `*` por el resto; si el destino trae `?`, se descarta la
// consulta original) para fijar el orden y que cada enlace caiga donde debe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const reglas = readFileSync(new URL('../../public/_redirects', import.meta.url), 'utf8')
  .split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  .map((l) => { const [desde, hacia, estado] = l.split(/\s+/); return { desde, hacia, estado: Number(estado) }; });

function resolver(url) {
  const u = new URL(url, 'https://www.ajlnutricion.com');
  for (const r of reglas) {
    const nombres = [];
    const patron = r.desde.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
      .replace(/:([A-Za-z]\w*)/g, (_, n) => { nombres.push(n); return '([^/]+)'; })
      .replace(/\*/g, () => { nombres.push('splat'); return '(.*)'; });
    const m = u.pathname.match(new RegExp(`^${patron}$`));
    if (!m) continue;
    let destino = r.hacia;
    nombres.forEach((n, i) => { destino = destino.replaceAll(`:${n}`, m[i + 1]); });
    if (!destino.includes('?')) destino += u.search;
    return { destino, estado: r.estado };
  }
  return null;
}

test('_redirects: cada forma de enlace cae en su página con la guía y el origen', () => {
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

test('_redirects: lo que agrega ManyChat o Instagram se descarta en el salto', () => {
  assert.equal(resolver('/guia/g/ig-a-261209?mcp_token=abc&fbclid=x').destino, '/guia/?g=g&o=ig-a-261209');
  assert.equal(resolver('/v/ig-a-261209?mcp_token=abc').destino, '/?o=ig-a-261209');
});

test('_redirects: /guia/ sola y las demás páginas no se tocan', () => {
  for (const p of ['/guia/', '/', '/reservar/', '/panel/', '/privacidad/']) assert.equal(resolver(p), null, p);
  assert.equal(resolver('/checkout/constancia').destino, '/reservar/?plan=constancia');
});

test('_redirects: ningún nombre de comodín es el comienzo de otro en la misma regla, y hay menos de 100', () => {
  assert.ok(reglas.length < 100);
  for (const r of reglas) {
    const n = [...r.desde.matchAll(/:([A-Za-z]\w*)/g)].map((m) => m[1]);
    for (const a of n) for (const b of n) if (a !== b) assert.ok(!b.startsWith(a), `${r.desde}: ${a} / ${b}`);
    assert.ok((r.desde.match(/\*/g) || []).length <= 1, r.desde);
  }
});
