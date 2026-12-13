// Mensajes que la web deja escritos en WhatsApp (decisión 5 del 22-nov-2026, opción C):
// todos empiezan igual, porque ese comienzo es la marca de origen que lee el equipo, y el
// final dice desde qué botón escribió la persona. Si alguien cambia una frase, que sea a propósito.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WA_DEFAULT_MESSAGE, WA_DUDA_PLANES_MESSAGE } from '../../src/config.js';
import { planParejas } from '../../src/data/plans.js';

test('WhatsApp: mismo comienzo en todos los mensajes de la web y un final por botón', () => {
  const mensajes = [WA_DEFAULT_MESSAGE, WA_DUDA_PLANES_MESSAGE, planParejas.waMensaje];
  for (const m of mensajes) assert.ok(m.startsWith('Hola, vengo de la web y '), m);
  assert.equal(new Set(mensajes).size, mensajes.length, 'cada botón manda su propia frase');
});

test('WhatsApp: las frases aprobadas, letra por letra', () => {
  assert.equal(WA_DEFAULT_MESSAGE, 'Hola, vengo de la web y quiero ayuda para elegir mi plan.'); // 12-dic-2026
  // El botón de dudas de /reservar/: quien lo toca tiene los planes y sus precios en pantalla.
  assert.equal(WA_DUDA_PLANES_MESSAGE, 'Hola, vengo de la web y tengo una duda sobre los planes.');
});
