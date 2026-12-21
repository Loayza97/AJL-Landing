// Detalles de la web remasterizada (encargo del 20-dic-2026, parte 6).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (ruta) => readFileSync(new URL(`../../${ruta}`, import.meta.url), 'utf8');
const sinEspacios = (s) => s.replace(/\s+/g, ' ');
const botones = sinEspacios(leer('src/styles/botones.css'));
const BOTONES = '.btn-primary, .btn-outline, .rs-btn, .pbtn, .enc__agendar';

test('botones: suben 1 px con el cursor encima y se encogen 1,5 % al presionar', () => {
  assert.ok(botones.includes(`:is(${BOTONES}):hover { transform: translateY(-1px); }`));
  assert.ok(botones.includes(`:is(${BOTONES}):active { transform: scale(0.985); }`));
  // En pantallas táctiles no hay cursor: el «subir» no se queda pegado después de tocar.
  assert.match(botones, /@media \(hover: hover\) \{ :is\([^)]*\):hover/);
});

test('botones: quietos para quien pidió menos movimiento, y cuando están desactivados', () => {
  const quieto = botones.slice(botones.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.ok(quieto.includes('transform: none !important'));
  assert.ok(quieto.includes('transition: none !important'));
  assert.ok(botones.includes(':disabled'));
});

test('botones: un solo lugar define el movimiento y lo cargan todas las páginas', () => {
  assert.ok(leer('src/styles/global.css').includes("@import './botones.css';"), 'las páginas con Layout');
  assert.ok(leer('src/styles/reservar.css').includes("@import './botones.css';"), '/agenda/ no usa el Layout: le llega por reservar.css');
  // Ninguna otra hoja le pone su propio salto a estos botones.
  for (const f of ['src/styles/global.css', 'src/components/Plans.astro', 'src/components/Hero.astro', 'src/components/Encabezado.astro']) {
    assert.ok(!/(btn-primary|pbtn|enc__agendar)[^{}]*:(hover|active)\s*\{[^}]*transform/.test(leer(f)), f);
  }
});

test('cajas de «código de operación» y «pago mensual activo»: centradas y sin partirse', () => {
  const css = sinEspacios(leer('src/styles/reservar.css'));
  const regla = css.slice(css.indexOf('.rs-res {'), css.indexOf('}', css.indexOf('.rs-res {')));
  assert.ok(regla.includes('align-items: center') && regla.includes('text-align: center'));
  const valor = css.slice(css.indexOf('.rs-res b {'), css.indexOf('}', css.indexOf('.rs-res b {')));
  assert.ok(valor.includes('white-space: nowrap'), 'el código o el plan no se parte en dos renglones');
  assert.ok(leer('src/pages/reservar/listo.astro').includes('<div class="rs-res"><span>Código de operación</span>'));
  const sus = leer('src/pages/suscribirse/listo.astro');
  assert.ok(sus.includes('Pago mensual activo') && sus.includes('rs-res'));
  assert.ok(!/S\/\s?\d/.test(sus), 'el plan sale de lo que responde el servidor, no está escrito');
});
