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
  // Ninguna otra hoja les pone su propio salto ni una transición que pise la de botones.css (pasó con
  // «Agendar»: una regla del menú le dejaba solo «transition: color» y el botón saltaba de golpe).
  const CLASES = /\.(btn-primary|btn-outline|rs-btn|pbtn|enc__agendar)\b/;
  for (const f of ['src/styles/global.css', 'src/styles/reservar.css', 'src/components/Plans.astro', 'src/components/Hero.astro', 'src/components/Encabezado.astro', 'src/components/CtaFinal.astro']) {
    for (const [, selector, cuerpo] of leer(f).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!CLASES.test(selector.replace(/:not\([^)]*\)/g, ''))) continue; // lo que va dentro de :not() queda excluido, no afectado
      assert.ok(!/(^|[;\s])transform\s*:/.test(cuerpo), `${f}: «${selector.trim()}» trae su propio transform`);
      assert.ok(!/(^|[;\s])transition\s*:/.test(cuerpo) || /transition:\s*none/.test(cuerpo), `${f}: «${selector.trim()}» trae su propia transición`);
    }
  }
  // Y la regla general de los enlaces del menú deja fuera a «Agendar».
  assert.ok(leer('src/components/Encabezado.astro').includes('.enc__menu a:not(.enc__agendar) { transition:'));
  assert.ok(leer('src/styles/reservar.css').startsWith("@import './botones.css';"), 'un @import que no va primero se ignora');
});

test('cajas de «código de operación» y «pago mensual activo»: centradas y sin partirse', () => {
  const css = sinEspacios(leer('src/styles/reservar.css'));
  const regla = css.slice(css.indexOf('.rs-res {'), css.indexOf('}', css.indexOf('.rs-res {')));
  assert.ok(regla.includes('align-items: center') && regla.includes('text-align: center'));
  assert.ok(css.includes('.rs-res--codigo b { white-space: nowrap; }'), 'el código de operación no se parte');
  assert.ok(!/\.rs-res b \{[^}]*ellipsis/.test(css), 'el nombre del plan no se corta con «…»: lo cortado no se podría leer');
  assert.ok(leer('src/pages/reservar/listo.astro').includes('<div class="rs-res rs-res--codigo"><span>Código de operación</span>'));
  const sus = leer('src/pages/suscribirse/listo.astro');
  assert.ok(sus.includes('Pago mensual activo') && sus.includes('rs-res'));
  assert.ok(!/S\/\s?\d/.test(sus), 'el plan sale de lo que responde el servidor, no está escrito');
});
