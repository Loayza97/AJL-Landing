// Pantalla de confirmación de /reservar/listo/: la misma para el pago completo, el mensual y el Plan Parejas.
// Spec 2026-12-16-confirmacion-sin-espera (#10) unida con la parte 5 de la web remasterizada (#16), decisión de
// Alejandro del 21-dic-2026 («Fusionemos, hagamos el tercero»): diseño del #16 («✓ Pago aceptado», resumen,
// requisitos y «Lo que sigue») con un solo botón, dorado, «Termina tu registro aquí», que abre WhatsApp de
// pacientes con el mensaje de registro del #10. Sin botones de calendario.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { htmlConfirmada, mensajeRegistro, enlaceRegistro, TEXTO_BOTON } from '../../src/scripts/listo.js';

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
const SIGUE = '<div id="ls-sigue-aqui"></div>';
const textoDe = (href) => decodeURIComponent(new URL(href.replaceAll('&amp;', '&')).searchParams.get('text'));
const hrefDe = (a) => a.match(/href="([^"]+)"/)[1];

function unSoloBoton(html, mensaje) {
  const b = botones(html);
  assert.equal(b.length, 1, html);
  assert.match(b[0], />Termina tu registro aquí<\/a>$/);
  // Dorado: la clase base, sin la variante verde de WhatsApp ni la de contorno.
  assert.match(b[0], /class="rs-btn"/);
  assert.match(b[0], /target="_blank" rel="noopener"/);
  assert.ok(hrefDe(b[0]).startsWith('https://wa.me/51912846283?text='), b[0]);
  assert.equal(textoDe(hrefDe(b[0])), mensaje);
  assert.doesNotMatch(html, /Google Calendar|Otro calendario|\/api\/reservas\/ics|calendar\.google\.com/);
  // Diseño del #16: la etiqueta arriba y el hueco de «Lo que sigue» justo antes del botón.
  assert.ok(html.trimStart().startsWith('<span class="rs-est rs-est--ok">✓ Pago aceptado</span>'), html);
  assert.ok(html.includes(SIGUE), 'falta el hueco de «Lo que sigue»');
  assert.ok(html.indexOf(SIGUE) < html.indexOf(b[0]), '«Lo que sigue» va antes del botón');
}

test('el texto del botón es el decidido', () => {
  assert.equal(TEXTO_BOTON, 'Termina tu registro aquí');
});

test('pago completo: un solo botón «Termina tu registro aquí», sin calendarios, y la nota del correo', () => {
  const html = htmlConfirmada(individual());
  unSoloBoton(html, `Hola, acabo de reservar mi primera sesión en la web y quiero terminar mi registro: ${ETIQUETA}, por videollamada, con Nico. Plan: 2 sesiones al mes · 3 meses.`);
  assert.match(html, /Listo, Ana\. Tu primera sesión está reservada\./);
  assert.match(html, /class="rs-resumen"/);
  assert.match(html, /2 sesiones al mes · 3 meses · S\/1\.080</);
  assert.match(html, /<div><b>martes, 6 de octubre, 12:00 p\. m\.<\/b><\/div>/);
  assert.match(html, /Si necesitas mover tu cita, escríbenos por WhatsApp\./);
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
  assert.ok(html.indexOf('ls-requisitos') < html.indexOf(SIGUE));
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
  assert.match(htmlConfirmada(d), /· con el equipo</);
});
