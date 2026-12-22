// Pantalla de confirmación de /reservar/listo/: la misma para el pago completo, el mensual y el Plan Parejas.
// Spec 2026-12-16-confirmacion-sin-espera (#10) unida con la parte 5 de la web remasterizada (#16), decisión de
// Alejandro del 21-dic-2026 («Fusionemos, hagamos el tercero»): diseño del #16 («✓ Pago aceptado», resumen,
// requisitos y «Lo que sigue») con un solo botón, dorado, «Termina tu registro aquí», que abre WhatsApp de
// pacientes con el mensaje de registro del #10. Sin botones de calendario.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { htmlConfirmada, mensajeRegistro, enlaceRegistro, TEXTO_BOTON, dondePareja, nombresPareja } from '../../src/scripts/listo.js';

const ETIQUETA = 'martes, 6 de octubre, 12:00 p. m.';
const individual = (o = {}) => ({ estado: 'confirmada', nombre: 'Ana', etiqueta: ETIQUETA, modalidad: 'video', nutricionista: { id: 'nico', nombre: 'Nico' },
  titulo: '2 sesiones al mes · 3 meses', monto_centimos: 108000, forma_pago: 'completo', meet: 'https://meet.google.com/abc-defg-hij',
  google_calendar: 'https://calendar.google.com/calendar/render?action=TEMPLATE', ...o });
const pareja = (o = {}) => individual({ nombre: 'Ana', titulo: 'Plan Parejas · Constancia · 3 meses', monto_centimos: 65000, forma_pago: 'mensual', modalidad: 'presencial',
  pareja: [personaA(), personaB()], ...o });
// Las dos citas del bloque: 12:00 y 1:00 p. m. del martes 6 de octubre de 2026, en Lima (UTC-5).
const personaA = (o = {}) => ({ orden: 1, nombre: 'Ana', etiqueta: ETIQUETA, inicio: '2026-10-06T17:00:00Z', modalidad: 'presencial',
  nutricionista: { id: 'nico', nombre: 'Nico' }, meet: null, google_calendar: 'https://calendar.google.com/a', ...o });
const personaB = (o = {}) => ({ orden: 2, nombre: 'Beto', etiqueta: 'martes, 6 de octubre, 1:00 p. m.', inicio: '2026-10-06T18:00:00Z', modalidad: 'presencial',
  nutricionista: { id: 'nico', nombre: 'Nico' }, meet: null, google_calendar: 'https://calendar.google.com/b', ...o });
// Cuántas tarjetas de resumen hay, y los renglones de la de Parejas como texto: lo que va entre etiquetas desde
// .rs-resumen hasta el hueco de los requisitos (Intl puede usar espacios duros).
const cuantasTarjetas = (html) => (html.match(/class="rs-resumen/g) ?? []).length;
const renglones = (html) => html.slice(html.indexOf('<div class="rs-resumen'), html.indexOf('<div id="ls-requisitos">'))
  .replace(/<[^>]+>/g, '\n').split('\n').map((t) => t.replace(/[\u00a0\u202f]/g, ' ').trim()).filter(Boolean);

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

test('Plan Parejas: una sola tarjeta para los dos, un solo botón con los dos y sin calendarios', () => {
  const html = htmlConfirmada(pareja());
  unSoloBoton(html, `Hola, acabamos de reservar el Plan Parejas en la web y queremos terminar nuestro registro: Ana, ${ETIQUETA}, en Lince, con Nico; `
    + 'Beto, martes, 6 de octubre, 1:00 p. m., en Lince, con Nico. Plan: Plan Parejas · Constancia · 3 meses.');
  assert.match(html, /Listo\. Las dos sesiones están reservadas\./);
  // Alejandro, 22-dic-2026: «debería decir los dos nombres en una sola tarjeta, Ana y Luis, aunque hay citas diferentes».
  assert.equal(cuantasTarjetas(html), 1, html);
  // El día, la modalidad y quién atiende, una vez; de cada persona, solo su hora; el plan y el monto, al final de la tarjeta.
  assert.deepEqual(renglones(html), [
    'Ana y Beto', 'martes, 6 de octubre', 'Ana · 12:00 p. m.', 'Beto · 1:00 p. m.', 'Presencial · con Nico',
    'Plan Parejas · Constancia · 3 meses · S/650 al mes por los dos',
  ]);
  assert.match(html, /<div class="rs-resumen rs-resumen--pareja"><b>Ana y Beto<\/b>/);
  assert.doesNotMatch(html, /class="rs-lead"/, 'el plan y el monto ya no van sueltos debajo de los requisitos');
  assert.doesNotMatch(html, /data-donde=/, 'el «dónde» es el mismo: va una vez, al final de la tarjeta');
  assert.match(html, /id="ls-requisitos"/);
  assert.match(html, /Desde ese correo puedes cancelar el plan de uno o de los dos\./);
  assert.match(html, /Cada uno recibe en su correo la invitación y la confirmación de su cita\./);
  assert.ok(html.indexOf('rs-resumen') < html.indexOf('ls-requisitos') && html.indexOf('ls-requisitos') < html.indexOf(SIGUE));
});

test('Plan Parejas con pago completo: el monto de los dos, sin «al mes»', () => {
  const html = htmlConfirmada(pareja({ forma_pago: 'completo', monto_centimos: 195000 }));
  assert.equal(renglones(html).at(-1), 'Plan Parejas · Constancia · 3 meses · S/1.950 por los dos');
  assert.doesNotMatch(html, /recibo/);
});

test('Plan Parejas: lo que no coincide se dice completo por persona, sin inventar un dato común', () => {
  // Otro día: no hay renglón de fecha común; cada quien lleva la fecha completa que mandó el servidor.
  const otroDia = htmlConfirmada(pareja({ pareja: [personaA(), personaB({ etiqueta: 'jueves, 8 de octubre, 1:00 p. m.', inicio: '2026-10-08T18:00:00Z' })] }));
  assert.deepEqual(renglones(otroDia).slice(0, 4), ['Ana y Beto', `Ana · ${ETIQUETA}`, 'Beto · jueves, 8 de octubre, 1:00 p. m.', 'Presencial · con Nico']);
  // Sin `inicio` legible no se puede saber si es el mismo día: se muestra la fecha completa de cada quien.
  const sinInicio = htmlConfirmada(pareja({ pareja: [personaA({ inicio: undefined }), personaB({ inicio: 'no es una fecha' })] }));
  assert.deepEqual(renglones(sinInicio).slice(1, 3), [`Ana · ${ETIQUETA}`, 'Beto · martes, 6 de octubre, 1:00 p. m.']);
  // Otra modalidad y otra persona del equipo: modalidad, quién atiende y dónde, bajo cada persona.
  const distinta = htmlConfirmada(pareja({ pareja: [personaA(), personaB({ modalidad: 'video', nutricionista: { id: 'romi', nombre: 'Romi' } })] }));
  assert.equal(cuantasTarjetas(distinta), 1);
  assert.deepEqual(renglones(distinta).slice(0, 6), ['Ana y Beto', 'martes, 6 de octubre', 'Ana · 12:00 p. m.', 'Presencial · con Nico', 'Beto · 1:00 p. m.', 'Virtual · con Romi']);
  assert.match(distinta, /<div class="rs-persona"><div>Ana · 12:00 p\.\sm\.<\/div><div>Presencial · con Nico<\/div><div data-donde="1"><\/div><\/div>/);
  assert.match(distinta, /<div class="rs-persona"><div>Beto · 1:00 p\.\sm\.<\/div><div>Virtual · con Romi<\/div><div data-donde="2"><\/div><\/div>/);
  assert.equal((distinta.match(/Presencial · con Nico/g) ?? []).length, 1);
  // Misma modalidad, otra persona del equipo: el «dónde» sí es común.
  const otraNutri = htmlConfirmada(pareja({ pareja: [personaA(), personaB({ nutricionista: { id: 'romi', nombre: 'Romi' } })] }));
  assert.match(otraNutri, /<div>Presencial · con Nico<\/div><\/div><div class="rs-persona"><div>Beto · 1:00 p\.\sm\.<\/div><div>Presencial · con Romi<\/div><\/div>/);
  assert.doesNotMatch(otraNutri, /data-donde=/);
});

test('Plan Parejas: el «dónde» va una vez si es el mismo y por persona si no', () => {
  const video = (o) => ({ modalidad: 'video', ...o });
  // Presencial: la misma dirección para los dos.
  assert.deepEqual(dondePareja([personaA(), personaB()]), [{ orden: null, modalidad: 'presencial', meet: null }]);
  // Virtual sin link todavía, o con el mismo link: una vez.
  assert.deepEqual(dondePareja([personaA(video()), personaB(video())]), [{ orden: null, modalidad: 'video', meet: null }]);
  assert.deepEqual(dondePareja([personaA(video({ meet: 'https://meet.google.com/a' })), personaB(video({ meet: 'https://meet.google.com/a' }))]),
    [{ orden: null, modalidad: 'video', meet: 'https://meet.google.com/a' }]);
  // Virtual, cada cita con su link: el texto una vez y un link por persona.
  assert.deepEqual(dondePareja([personaA(video({ meet: 'https://meet.google.com/a' })), personaB(video({ meet: 'https://meet.google.com/b' }))]),
    [{ orden: null, modalidad: 'video', enlaces: [{ nombre: 'Ana', meet: 'https://meet.google.com/a' }, { nombre: 'Beto', meet: 'https://meet.google.com/b' }] }]);
  // Una con link y la otra todavía no, o modalidades distintas: cada quien el suyo.
  assert.deepEqual(dondePareja([personaA(video({ meet: 'https://meet.google.com/a' })), personaB(video())]),
    [{ orden: 1, modalidad: 'video', meet: 'https://meet.google.com/a' }, { orden: 2, modalidad: 'video', meet: null }]);
  assert.deepEqual(dondePareja([personaA(), personaB(video())]),
    [{ orden: 1, modalidad: 'presencial', meet: null }, { orden: 2, modalidad: 'video', meet: null }]);
  const html = htmlConfirmada(pareja({ pareja: [personaA(video({ meet: 'https://meet.google.com/a' })), personaB(video())] }));
  assert.match(html, /<div class="rs-persona"><div>Ana · 12:00 p\.\sm\.<\/div><div data-donde="1"><\/div><\/div>/);
  assert.match(html, /<div data-donde="2"><\/div><\/div><div>Virtual · con Nico<\/div>/);
});

test('Plan Parejas: los dos nombres en el título, con «e» antes del sonido «i» y sin romperse si falta uno', () => {
  assert.equal(nombresPareja([{ orden: 1, nombre: 'Ana' }, { orden: 2, nombre: 'Luis' }]), 'Ana y Luis');
  assert.equal(nombresPareja([{ orden: 1, nombre: 'Ana' }, { orden: 2, nombre: 'Irene' }]), 'Ana e Irene');
  assert.equal(nombresPareja([{ orden: 1, nombre: 'Ana' }, { orden: 2, nombre: 'Hilda' }]), 'Ana e Hilda');
  assert.equal(nombresPareja([{ orden: 1, nombre: 'Ana' }, { orden: 2, nombre: 'Iara' }]), 'Ana y Iara');
  assert.equal(nombresPareja([{ orden: 1, nombre: null }, { orden: 2, nombre: null }]), 'Paciente 1 y Paciente 2');
  const html = htmlConfirmada(pareja({ pareja: [personaA({ nombre: '<i>Ana</i>' }), personaB({ nombre: null })] }));
  assert.match(html, /<b>&lt;i&gt;Ana&lt;\/i&gt; y Paciente 2<\/b>/);
  assert.doesNotMatch(html, /<i>Ana<\/i>/);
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
