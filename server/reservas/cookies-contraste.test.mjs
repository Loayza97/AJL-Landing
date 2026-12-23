// «Rechazar» del aviso de cookies tiene que leerse igual de bien que «Aceptar» (23-dic-2026: quedó dorado sobre
// amarillo, casi ilegible). Mide el contraste con los colores reales de tokens.css. Los dos van en amarillo con letra
// oscura (decisión de Alejandro del 21-dic-2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (ruta) => readFileSync(new URL(`../../${ruta}`, import.meta.url), 'utf8');
const tokens = leer('src/styles/tokens.css');
const banner = leer('src/components/CookieBanner.astro');

const token = (nombre) => {
  const m = tokens.match(new RegExp(`--${nombre}:\\s*([^;]+);`));
  assert.ok(m, `falta --${nombre}`);
  const v = m[1].trim();
  const ref = v.match(/^var\(--([\w-]+)\)$/);
  return ref ? token(ref[1]) : v;
};
const luz = (hex) => {
  const [r, g, b] = hex.replace('#', '').match(/../g).map((x) => parseInt(x, 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contraste = (a, b) => { const [x, y] = [luz(a), luz(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const regla = (sel) => {
  const m = banner.match(new RegExp(`${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`));
  assert.ok(m, `falta la regla ${sel}`);
  return Object.fromEntries(m[1].split(';').map((d) => d.split(':').map((x) => x.trim())).filter((d) => d[0]));
};
const color = (v) => token(v.match(/^var\(--([\w-]+)\)$/)[1]);

const global = leer('src/styles/global.css');
const primario = Object.fromEntries(global.match(/\.btn-primary \{([^}]*)\}/)[1].split(';')
  .map((d) => d.split(':').map((x) => x.trim())).filter((d) => d[0] && d[1]));

test('cookies: «Rechazar» lleva el mismo relleno y la misma letra que «Aceptar» (.btn-primary), y se lee', () => {
  const r = regla('.cookie-banner .btn-outline');
  assert.equal(r.background, primario.background);
  assert.equal(r.color, primario.color);
  assert.equal(r['border-color'], r.background, 'el borde no se distingue del relleno: mismo tamaño visual');
  assert.ok(contraste(color(r.color), color(r.background)) >= 4.5, `contraste ${contraste(color(r.color), color(r.background)).toFixed(2)} < 4.5`);
});

test('cookies: al pasar el cursor, «Rechazar» sigue legible', () => {
  const r = regla('.cookie-banner .btn-outline:hover');
  assert.ok(contraste(color(r.color), color(r.background)) >= 4.5);
});

test('cookies: los dos botones van en dos columnas iguales (mismo ancho)', () => {
  const r = regla('.cookie-banner__acciones');
  assert.equal(r.display, 'grid');
  assert.equal(r['grid-template-columns'], '1fr 1fr');
});

test('cookies: el aviso corto sigue nombrando lo que exige el consentimiento y enlaza al detalle', () => {
  const texto = banner.match(/<p class="cookie-banner__text">([\s\S]*?)<\/p>/)[1].replace(/\s+/g, ' ');
  for (const palabra of ['cookies', 'anuncios', 'grabar', 'Solo si aceptas']) assert.ok(texto.includes(palabra), `falta «${palabra}»`);
  assert.match(texto, /href="\/privacidad\/#s9"/);
  // Lo que salió del aviso sigue en la política: mapas de calor y cómo cambiar de opinión desde el pie.
  const politica = leer('src/pages/privacidad.astro');
  assert.ok(politica.includes('id="s9"'));
  assert.ok(politica.includes('9.4. Mapas de calor y grabación de sesiones'));
  assert.ok(politica.includes('9.5. Cómo controlar las cookies y revocar tu consentimiento'));
});

test('cookies: botones bajos con 44 px de zona táctil, y en celular el WhatsApp sube sobre el aviso', () => {
  assert.equal(regla('.cookie-banner__btn')['min-height'], '36px');
  assert.equal(regla('.cookie-banner__btn::after').inset, '-4px 0');
  const layout = leer('src/layouts/Layout.astro');
  assert.ok(layout.includes("raiz.classList.toggle('con-aviso-cookies', abierto)"));
  assert.ok(!/banner\.style\.display = '(flex|none)'/.test(layout.replace("banner.style.display = abierto ? 'flex' : 'none'", '')), 'todo pasa por mostrarAviso()');
  assert.ok(leer('src/styles/global.css').includes('html.con-aviso-cookies .wa-float'));
});
