// Después del pago (encargo del 20-dic-2026, parte 5): qué pantalla ve la persona al volver de Mercado Pago.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pantallaDePago, sigueConsultando, SONDEO } from '../../src/data/destino-pago.js';
import { LO_QUE_SIGUE, LO_QUE_SIGUE_RESERVA, BOTON_WHATSAPP, BOTON_REGISTRO } from '../../src/data/lo-que-sigue.js';

const leer = (ruta) => readFileSync(new URL(`../../${ruta}`, import.meta.url), 'utf8');
const vino = { pagoReal: true, mensual: false };

test('pago aprobado: directo a la página final', () => {
  assert.equal(pantallaDePago({ estado: 'confirmada', ultimo_pago: 'approved' }, vino), 'aceptado');
  assert.equal(sigueConsultando('aceptado'), false);
});

test('pago en revisión: pantalla de espera «Recibimos tu pedido», y se sigue consultando', () => {
  assert.equal(pantallaDePago({ estado: 'pagando', ultimo_pago: 'in_process' }, vino), 'en_revision');
  assert.equal(pantallaDePago({ estado: 'pagando', ultimo_pago: 'pending' }, vino), 'en_revision');
  assert.equal(sigueConsultando('en_revision'), true);
});

test('pago rechazado: «Tu pago no pasó»', () => {
  assert.equal(pantallaDePago({ estado: 'pagando', ultimo_pago: 'rejected' }, vino), 'rechazado');
  assert.equal(sigueConsultando('rechazado'), false);
});

test('estado desconocido o sin respuesta: espera, nunca «Pago aceptado»', () => {
  const raros = [null, undefined, {}, '', 'confirmada', 42, [], { estado: 'inventado' }, { estado: null, ultimo_pago: 'approved' },
    { estado: 'pagando', ultimo_pago: 'approved' }, { estado: 'pagando', ultimo_pago: 'authorized' }, { estado: 'CONFIRMADA' }, { ok: false, error: 'x' }];
  for (const d of raros) {
    assert.equal(pantallaDePago(d, vino), 'espera', JSON.stringify(d));
    assert.equal(pantallaDePago(d, { pagoReal: true, mensual: true }), 'espera', JSON.stringify(d));
  }
  assert.equal(sigueConsultando('espera'), true);
});

test('solo «confirmada» lleva a «Pago aceptado»: que Mercado Pago diga «approved» no alcanza', () => {
  // La web confirma la cita después de cobrar; mientras no lo haga, no se promete nada.
  for (const estado of ['apartada', 'pagando', 'expirada', 'cancelada', undefined]) {
    assert.notEqual(pantallaDePago({ estado, ultimo_pago: 'approved' }, vino), 'aceptado', String(estado));
  }
});

test('pagó pero la hora se ocupó: elige otra, sin pagar de nuevo', () => {
  assert.equal(pantallaDePago({ estado: 'pagada_sin_hora', ultimo_pago: 'approved' }, vino), 'sin_hora');
});

test('volvió de Mercado Pago sin pagar: se le ofrece volver a pagar', () => {
  assert.equal(pantallaDePago({ estado: 'apartada' }, { pagoReal: false, mensual: false }), 'no_completo');
  assert.equal(pantallaDePago({ estado: 'pagando', ultimo_pago: null }, { pagoReal: false, mensual: false }), 'no_completo');
  // Con un número de pago en la dirección hay algo que esperar.
  assert.equal(pantallaDePago({ estado: 'pagando' }, vino), 'espera');
});

test('pago mensual: el primer cobro tarda; no se le dice «no completaste» a quien sí autorizó', () => {
  assert.equal(pantallaDePago({ estado: 'pagando', forma_pago: 'mensual' }, { pagoReal: false, mensual: false }), 'espera');
  // Una respuesta anterior ya dijo que era mensual.
  assert.equal(pantallaDePago({ estado: 'apartada' }, { pagoReal: false, mensual: true }), 'espera');
});

test('se venció el tiempo para pagar', () => {
  assert.equal(pantallaDePago({ estado: 'expirada' }, vino), 'vencida');
  assert.equal(pantallaDePago({ estado: 'expirada', ultimo_pago: 'rejected' }, vino), 'vencida');
  assert.equal(pantallaDePago({ estado: 'expirada', ultimo_pago: null }, { pagoReal: false, mensual: false }), 'vencida');
  assert.equal(sigueConsultando('vencida'), false);
});

test('la espera tiene un máximo: 2 minutos, y después se deja de preguntar', () => {
  assert.deepEqual(SONDEO, { cadaMs: 3000, intentos: 40 });
  assert.equal(SONDEO.cadaMs * SONDEO.intentos, 120000);
});

test('«Lo que sigue» de /agenda/: los tres pasos y el botón, letra por letra', () => {
  assert.deepEqual(LO_QUE_SIGUE, [
    { titulo: 'Revisa tu correo', texto: 'Te llega la invitación para tu calendario.' },
    { titulo: 'Escríbenos por WhatsApp', texto: 'Mándanos un mensajito para notificar al equipo sobre tu reserva.' },
    { titulo: 'Te recordamos tu sesión', texto: 'Te escribimos 24 horas antes.' },
  ]);
  assert.equal(BOTON_WHATSAPP, 'Escribir ahora por WhatsApp');
});

test('«Lo que sigue» después del pago: el paso 2 cuadra con el botón «Termina tu registro aquí» (21-dic-2026)', () => {
  assert.deepEqual(LO_QUE_SIGUE_RESERVA, [
    { titulo: 'Revisa tu correo', texto: 'Te llega la invitación para tu calendario.' },
    { titulo: 'Termina tu registro por WhatsApp', texto: 'Mándanos un mensajito para notificar al equipo sobre tu reserva.' },
    { titulo: 'Te recordamos tu sesión', texto: 'Te escribimos 24 horas antes.' },
  ]);
  assert.equal(BOTON_REGISTRO, 'Termina tu registro aquí');
});

test('«Lo que sigue» es un solo componente, usado en la página final y en la agenda', () => {
  for (const pagina of ['src/pages/reservar/listo.astro', 'src/pages/agenda/index.astro']) {
    const s = leer(pagina);
    assert.ok(s.includes('<LoQueSigue'), pagina);
    assert.ok(!s.includes('Revisa tu correo'), `${pagina} no copia los textos`);
  }
  // Cada página elige sus pasos: la final, los del registro; la agenda, los de siempre (sin `pasos`).
  assert.ok(leer('src/pages/reservar/listo.astro').includes('pasos={LO_QUE_SIGUE_RESERVA}'));
  assert.ok(!leer('src/pages/agenda/index.astro').includes('pasos='));
  assert.ok(leer('src/components/reserva/LoQueSigue.astro').includes('pasos = LO_QUE_SIGUE'));
});

test('la página final: un solo botón y sin calendarios (los de /agenda/ se quedan)', () => {
  const pagina = leer('src/pages/reservar/listo.astro');
  for (const s of [pagina, leer('src/scripts/listo.js')]) {
    assert.ok(!/Google Calendar|Otro calendario|\/api\/reservas\/ics|google_calendar/.test(s));
    assert.ok(!s.includes('BOTON_WHATSAPP'), 'la página final no usa el botón de la agenda');
  }
  assert.ok(pagina.includes('htmlConfirmada('), 'la pantalla confirmada la arma src/scripts/listo.js');
  const agenda = leer('src/pages/agenda/index.astro');
  assert.ok(agenda.includes('Agregar a Google Calendar') && agenda.includes('{BOTON_WHATSAPP}'));
});

test('la página final decide con pantallaDePago y no vuelve a escribir la regla', () => {
  const s = leer('src/pages/reservar/listo.astro');
  assert.ok(s.includes('pantallaDePago('));
  assert.ok(leer('src/scripts/listo.js').includes('✓ Pago aceptado'));
  assert.ok(!/estado === 'confirmada'/.test(s), 'la regla vive en src/data/destino-pago.js');
  assert.ok(!/catch\s*\{\s*\}/.test(s), 'ningún catch vacío');
});

test('reserva vencida con un pago todavía en camino: no se le dice «elige tu hora de nuevo»', () => {
  // El servidor revive una reserva vencida si su pago se aprueba después (server/reservas/confirmar.mjs).
  // Decirle «se venció, elige otra hora» la llevaría a pagar dos veces.
  assert.equal(pantallaDePago({ estado: 'expirada', ultimo_pago: 'pending' }, vino), 'en_revision');
  assert.equal(pantallaDePago({ estado: 'expirada', ultimo_pago: 'in_process' }, vino), 'en_revision');
  assert.equal(pantallaDePago({ estado: 'expirada', ultimo_pago: 'approved' }, vino), 'espera', 'ya cobró: falta que la web confirme la cita');
  for (const d of [{ estado: 'expirada', ultimo_pago: 'pending' }, { estado: 'expirada', ultimo_pago: 'approved' }]) {
    assert.equal(sigueConsultando(pantallaDePago(d, vino)), true, JSON.stringify(d));
  }
});

test('la espera agotada no promete nada: mensaje propio, sin «Pago en revisión» ni invitación', () => {
  const s = leer('src/pages/reservar/listo.astro');
  assert.ok(s.includes('function pintarSinConfirmar('), 'pantalla propia para cuando nunca hubo respuesta clara');
  const cuerpo = s.slice(s.indexOf('function pintarSinConfirmar('), s.indexOf('async function consultar('));
  assert.ok(!/Pago en revisión|Pago aceptado|invitación/.test(cuerpo));
  assert.ok(cuerpo.includes('No pagues de nuevo'));
});

test('mientras se espera, la persona lee qué pasa y cuánto puede tardar', () => {
  const s = leer('src/pages/reservar/listo.astro');
  assert.ok(s.includes('Estamos confirmando tu pago…'));
  assert.ok(s.includes('hasta 2 minutos'));
});

test('Culqi no respondió al cobrar: en revisión, aunque venza la hora; nunca «vuelve a pagar» ni «elige otra»', () => {
  const sinPago = { pagoReal: false, mensual: false };
  for (const estado of ['pagando', 'expirada']) {
    for (const ultimo_pago of [null, 'rejected']) assert.equal(pantallaDePago({ estado, ultimo_pago, cobro_en_curso: true }, sinPago), 'en_revision');
  }
  assert.equal(pantallaDePago({ estado: 'confirmada', cobro_en_curso: true }, sinPago), 'aceptado');
});
