// Desplegables propios de «Documento» y del código de país (21-dic-2026): qué opción queda activa con
// cada tecla. La lógica vive en src/data/lista-teclas.js, sin DOM; src/scripts/desplegable.js la usa.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moverEnLista, buscarPorLetra } from '../../src/data/lista-teclas.js';

test('flechas, Inicio y Fin mueven la opción activa sin salirse de la lista', () => {
  assert.equal(moverEnLista(0, 'ArrowDown', 3), 1);
  assert.equal(moverEnLista(2, 'ArrowDown', 3), 2, 'en la última se queda');
  assert.equal(moverEnLista(1, 'ArrowUp', 3), 0);
  assert.equal(moverEnLista(0, 'ArrowUp', 3), 0, 'en la primera se queda');
  assert.equal(moverEnLista(1, 'Home', 3), 0);
  assert.equal(moverEnLista(0, 'End', 3), 2);
  assert.equal(moverEnLista(0, 'PageDown', 14), 13);
  assert.equal(moverEnLista(13, 'PageUp', 14), 0);
  assert.equal(moverEnLista(1, 'a', 3), null, 'otra tecla: no mueve');
});

test('una letra salta a la siguiente opción que empieza con ella, sin contar la bandera ni las tildes', () => {
  const paises = ['🇵🇪 Perú +51', '🇺🇸 EE.UU. +1', '🇪🇸 España +34', '🇨🇱 Chile +56', '🇨🇴 Colombia +57', '🇨🇦 Canadá +1', '🌐 Otro'];
  assert.equal(buscarPorLetra(paises, 0, 'c'), 3);
  assert.equal(buscarPorLetra(paises, 3, 'c'), 4, 'otra vez la misma letra: la siguiente');
  assert.equal(buscarPorLetra(paises, 5, 'c'), 3, 'da la vuelta');
  assert.equal(buscarPorLetra(paises, 0, 'E'), 1);
  assert.equal(buscarPorLetra(paises, 0, 'o'), 6);
  assert.equal(buscarPorLetra(paises, 0, 'z'), null);
  assert.equal(buscarPorLetra(['DNI', 'Carné de Extranjería', 'Pasaporte'], 0, 'p'), 2);
});
