// Pantalla de confirmación de /reservar/listo/ (spec 2026-12-16-confirmacion-sin-espera): la misma para el
// pago completo, el mensual y el Plan Parejas, con un solo botón, el de WhatsApp, «Termina tu registro aquí».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { htmlConfirmada, mensajeRegistro, enlaceRegistro, htmlSinHora, bajadaReubicar } from '../../src/scripts/listo.js';

const ETIQUETA = 'martes, 6 de octubre, 12:00 p. m.';
const individual = (o = {}) => ({ estado: 'confirmada', nombre: 'Ana', etiqueta: ETIQUETA, modalidad: 'video', nutricionista: { id: 'nico', nombre: 'Nico' },
  titulo: '2 sesiones al mes · 3 meses', monto_centimos: 108000, forma_pago: 'completo', meet: 'https://meet.google.com/abc-defg-hij',
  google_calendar: 'https://calendar.google.com/calendar/render?action=TEMPLATE', ...o });
const pareja = (o = {}) => individual({ nombre: 'Ana', titulo: 'Plan Parejas · Constancia · 3 meses', monto_centimos: 65000, forma_pago: 'mensual', modalidad: 'presencial',
  pareja: [
    { orden: 1, nombre: 'Ana', etiqueta: ETIQUETA, modalidad: 'presencial', nutricionista: { nombre: 'Nico' }, meet: null, google_calendar: 'https://calendar.google.com/a' },
    { orden: 2, nombre: 'Beto', etiqueta: 'martes, 6 de octubre, 1:00 p. m.', modalidad: 'presencial', nutricionista: { nombre: 'Nico' }, meet: null, google_calendar: 'https://calendar.google.com/b' },
  ], ...o });

const botones = (html) => html.match(/<a\b[^>]*class="rs-btn[^"]*"[^>]*>[^<]*<\/a>/g) ?? [];
const textoDe = (href) => decodeURIComponent(new URL(href.replaceAll('&amp;', '&')).searchParams.get('text'));
const hrefDe = (a) => a.match(/href="([^"]+)"/)[1];

function unSoloBoton(html, mensaje) {
  const b = botones(html);
  assert.equal(b.length, 1, html);
  assert.match(b[0], />Termina tu registro aquí<\/a>$/);
  assert.match(b[0], /class="rs-btn rs-btn--wa"/);
  assert.ok(hrefDe(b[0]).startsWith('https://wa.me/51912846283?text='), b[0]);
  assert.equal(textoDe(hrefDe(b[0])), mensaje);
  assert.doesNotMatch(html, /Google Calendar|Otro calendario|\/api\/reservas\/ics|calendar\.google\.com/);
}

test('pago completo: un solo botón «Termina tu registro aquí», sin calendarios, y la nota del correo', () => {
  const html = htmlConfirmada(individual());
  unSoloBoton(html, `Hola, acabo de reservar mi primera sesión en la web y quiero terminar mi registro: ${ETIQUETA}, por videollamada, con Nico. Plan: 2 sesiones al mes · 3 meses.`);
  assert.match(html, /Listo, Ana\. Tu primera sesión está reservada\./);
  assert.match(html, /class="rs-resumen"/);
  assert.match(html, /2 sesiones al mes · 3 meses · S\/1\.080</);
  assert.match(html, /Te enviamos la invitación y la confirmación a tu correo\./);
  assert.doesNotMatch(html, /al mes</);
  assert.doesNotMatch(html, /recibo/);
});

test('pago mensual: el monto «al mes» y la nota de recibos se quedan', () => {
  const html = htmlConfirmada(individual({ forma_pago: 'mensual', monto_centimos: 36000, modalidad: 'presencial' }));
  unSoloBoton(html, `Hola, acabo de reservar mi primera sesión en la web y quiero terminar mi registro: ${ETIQUETA}, en Lince, con Nico. Plan: 2 sesiones al mes · 3 meses.`);
  assert.match(html, /S\/360 al mes/);
  assert.match(html, /Te llega un recibo con cada cobro\. Desde ese correo puedes cancelar tu plan cuando quieras\./);
});

test('Plan Parejas: una tarjeta por persona, un solo botón con los dos y sin calendarios', () => {
  const html = htmlConfirmada(pareja());
  unSoloBoton(html, `Hola, acabamos de reservar el Plan Parejas en la web y queremos terminar nuestro registro: Ana, ${ETIQUETA}, en Lince, con Nico; `
    + 'Beto, martes, 6 de octubre, 1:00 p. m., en Lince, con Nico. Plan: Plan Parejas · Constancia · 3 meses.');
  assert.match(html, /Listo\. Las dos sesiones están reservadas\./);
  assert.equal((html.match(/data-orden="/g) ?? []).length, 2);
  assert.match(html, /id="ls-requisitos"/);
  assert.match(html, /S\/650 al mes por los dos/);
  assert.match(html, /Desde ese correo puedes cancelar el plan de uno o de los dos\./);
  assert.match(html, /Cada uno recibe en su correo la invitación y la confirmación de su cita\./);
});

test('las notas ya no prometen confirmar la cita por WhatsApp: hablan del registro', () => {
  for (const html of [htmlConfirmada(individual()), htmlConfirmada(pareja())]) {
    assert.doesNotMatch(html, /para confirmar tu cita|para confirmar las citas/);
    assert.match(html, /registro/);
  }
});

test('los datos de la reserva van escapados', () => {
  const html = htmlConfirmada(individual({ nombre: '<b>Ana</b>', titulo: 'T"<x>' }));
  assert.doesNotMatch(html, /<b>Ana<\/b>|<x>/);
  assert.match(html, /&lt;b&gt;Ana&lt;\/b&gt;/);
});

test('sin nombre ni nutricionista: el mensaje no se rompe', () => {
  const d = individual({ nombre: null, nutricionista: null });
  assert.equal(mensajeRegistro(d), `Hola, acabo de reservar mi primera sesión en la web y quiero terminar mi registro: ${ETIQUETA}, por videollamada, con el equipo. Plan: 2 sesiones al mes · 3 meses.`);
  assert.ok(enlaceRegistro(d).startsWith('https://wa.me/51912846283?text=Hola'));
  assert.match(htmlConfirmada(d), /Listo\. Tu primera sesión está reservada\./);
});

// (a) 17-dic: pagada sin hora. Solo con la autorización del mensual (sin el primer cobro), «Tu pago quedó autorizado».
test('pagada sin hora: «Tu pago está confirmado» o, solo con la autorización, «Tu pago quedó autorizado»; el resto igual', () => {
  const sinHora = { estado: 'pagada_sin_hora', forma_pago: 'mensual' };
  const conCobro = htmlSinHora({ ...sinHora, pago_autorizado: false }, 'tok&1');
  assert.match(conCobro, /<h1>Tu pago está confirmado\.<\/h1>/);
  const autorizado = htmlSinHora({ ...sinHora, pago_autorizado: true }, 'tok&1');
  assert.match(autorizado, /<h1>Tu pago quedó autorizado\.<\/h1>/);
  assert.doesNotMatch(autorizado, /confirmado/);
  for (const h of [conCobro, autorizado]) {
    assert.match(h, /La hora que elegiste se ocupó mientras pagabas\. No tienes que pagar de nuevo\./);
    assert.match(h, /href="\/reservar\/reubicar\/\?r=tok%261"[^>]*>Elegir otra hora<\/a>/);
  }
  const par = htmlSinHora({ ...pareja(), ...sinHora, pago_autorizado: true }, 'tokA');
  assert.match(par, /<h1>Tu pago quedó autorizado\.<\/h1>/);
  assert.match(par, /elige otro para los dos/);
  assert.match(par, />Elegir otro bloque<\/a>/);
});

test('reubicar: la bajada dice «autorizado» solo con la autorización del mensual', () => {
  assert.equal(bajadaReubicar({ pago_autorizado: false }), 'Tu pago ya está confirmado. Solo falta la hora.');
  assert.equal(bajadaReubicar({ pago_autorizado: true }), 'Tu pago quedó autorizado. Solo falta la hora.');
  assert.match(bajadaReubicar({ ...pareja(), pago_autorizado: true }), /^Tu pago quedó autorizado\. Solo falta la hora: cada horario es un bloque de 2 horas/);
  assert.match(bajadaReubicar(pareja()), /^Tu pago ya está confirmado\. Solo falta la hora: cada horario/);
});
