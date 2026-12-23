// Portada remasterizada (encargo del 20-dic-2026, parte 2). Fija lo que se decidió y lo que la medición
// necesita, para que un cambio de diseño no lo rompa sin querer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { PACIENTES_ATENDIDOS, PACIENTES_NUMERO, LINEA_CONFIANZA } from '../../src/data/confianza.js';

const leer = (ruta) => readFileSync(new URL(`../../${ruta}`, import.meta.url), 'utf8');
const hero = leer('src/components/Hero.astro');
const encabezado = leer('src/components/Encabezado.astro');

test('portada: la línea de confianza aprobada, letra por letra', () => {
  // Espacio que no se parte entre el 1 y los ceros.
  assert.equal(PACIENTES_ATENDIDOS, '+1\u00a0000');
  assert.equal(LINEA_CONFIANZA, '+1\u00a0000 pacientes atendidos');
  assert.equal(PACIENTES_NUMERO, 1000, 'el contador termina en la misma cifra que se escribe');
  assert.equal(PACIENTES_ATENDIDOS.replace(/\D/g, ''), String(PACIENTES_NUMERO));
});

test('portada: la cifra de pacientes se escribe en un solo lugar', () => {
  for (const f of ['src/components/Hero.astro', 'src/components/Testimonials.astro', 'src/pages/testimonios/index.astro', 'src/layouts/Layout.astro']) {
    assert.ok(!/\+\s?(800|1[\s\u00a0.]?000)\s+pacientes/.test(leer(f)), `${f} trae la cifra escrita a mano`);
  }
  assert.ok(hero.includes('<span class="sr-only">{LINEA_CONFIANZA}</span>'), 'los lectores de pantalla leen la cifra final');
  assert.ok(hero.includes('data-hasta={PACIENTES_NUMERO}>{PACIENTES_ATENDIDOS}</span>'), 'el HTML trae la cifra final, no 0');
  assert.ok(leer('src/components/Testimonials.astro').includes('{PACIENTES_ATENDIDOS}'));
});

test('portada: el botón del menú dice «Agendar» y lleva a /reservar/', () => {
  assert.match(encabezado, /<a class="enc__agendar" href="\/reservar\/" data-cta="menu_agendar">Agendar<\/a>/);
  assert.ok(!/>\s*Reservar\s*</.test(encabezado));
  assert.ok(encabezado.includes("experimento: 'menu_agendar', evento: 'click'"), 'su clic se cuenta aparte del botón de la portada');
});

test('portada: el título sube en 0,5 s y se queda quieto con «menos movimiento»', () => {
  assert.match(hero, /\.hero__title \{ animation: hero-sube 0\.5s /);
  const quieto = hero.slice(hero.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(quieto, /\.hero__title, \.hero__sub, \.hero__cta-group \{ animation: none; \}/);
});

test('portada: la medición del botón principal sigue en pie', () => {
  assert.match(hero, /id="hero-cta"/);
  assert.match(hero, /data-cta="hero_primary"/);
  assert.ok(hero.includes("localStorage.getItem('ajl_ab_hero')"), 'reservar.js lee esta clave en cada conteo');
  assert.ok(hero.includes("enviar('vista')") && hero.includes("enviar('click')"));
});

test('portada: la foto del equipo va como imagen, en los tamaños en que se muestra', () => {
  assert.match(hero, /width="1200" height="732"/, 'con medidas, para que la página no salte al cargar');
  for (const f of ['equipo-portada-720.webp', 'equipo-portada-1200.webp', 'equipo-portada-1200.jpg']) {
    assert.ok(hero.includes(`/${f}`) && existsSync(new URL(`../../public/${f}`, import.meta.url)), f);
  }
});

test('portada: la bajada bajo el título (23-dic-2026) y el contador respeta «menos movimiento»', () => {
  assert.ok(hero.includes('<p class="hero__sub">Asesoría nutricional presencial o virtual</p>'));
  assert.ok(!hero.includes('Te mostramos cuánto cuesta'));
  assert.ok(hero.includes("matchMedia('(prefers-reduced-motion: reduce)').matches"));
});
