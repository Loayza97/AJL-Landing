import { test } from 'node:test';
import assert from 'node:assert/strict';
import { correoConfirmacion, correoEquipoConfirmada, correoResumenNoPagadas, correoCitaAgenda } from './correos.mjs';
import { icsDeReserva } from './ics.mjs';
import { crearSendEmail } from '../correo.mjs';

test('los correos escapan lo que escribe el paciente', () => {
  const c = correoEquipoConfirmada({ nombre: '<script>x</script>', whatsapp: '+51', email: 'a@x.pe', dni: null, titulo: 'T',
    etiqueta: 'E', modalidad: 'video', nutricionista: 'Nico', monto: 1080, calendarioPendiente: true, novedades: false });
  assert.ok(!c.html.includes('<script>'));
  assert.ok(c.html.includes('&lt;script&gt;'));
  assert.match(c.html, /a mano/);
});

test('correo al equipo: muestra el tipo de documento y la fecha de nacimiento', () => {
  const ce = correoEquipoConfirmada({ nombre: 'Ana', whatsapp: '+51', email: 'a@x.pe', dni: 'X0012345', tipo_documento: 'ce',
    fecha_nacimiento: '1990-02-28', titulo: 'T', etiqueta: 'E', modalidad: 'video', nutricionista: 'Nico', monto: 1080,
    calendarioPendiente: false, novedades: false });
  assert.match(ce.html, /CE X0012345/);
  assert.match(ce.html, /Fecha de nacimiento: 1990-02-28/);

  const sinTipo = correoEquipoConfirmada({ nombre: 'Ana', whatsapp: '+51', email: 'a@x.pe', dni: '12345678', tipo_documento: undefined,
    fecha_nacimiento: undefined, titulo: 'T', etiqueta: 'E', modalidad: 'video', nutricionista: 'Nico', monto: 1080,
    calendarioPendiente: false, novedades: false });
  assert.match(sinTipo.html, /DNI 12345678/);
  assert.ok(!sinTipo.html.includes('Fecha de nacimiento'));
});

test('confirmación por video incluye el Meet; presencial, la dirección', () => {
  const v = correoConfirmacion({ nombre: 'Ana', titulo: 'T', etiqueta: 'jueves', modalidad: 'video', direccion: 'Lince', meet: 'https://meet/x', nutricionista: 'Nico', urlIcs: 'https://i' });
  assert.match(v.html, /https:\/\/meet\/x/);
  const p = correoConfirmacion({ nombre: 'Ana', titulo: 'T', etiqueta: 'jueves', modalidad: 'presencial', direccion: 'Jr. Almirante', meet: null, nutricionista: 'Nico', urlIcs: 'https://i' });
  assert.match(p.html, /Jr\. Almirante/);
});

test('ics con horas UTC y texto escapado', () => {
  const t = icsDeReserva({ uid: 'r1', titulo: 'Sesión, AJL', inicioUtc: '2026-10-06T17:00:00Z', finUtc: '2026-10-06T18:00:00Z',
    ubicacion: 'Lince; Lima', descripcion: 'a\nb', ahora: new Date('2026-10-05T15:00:00Z') });
  assert.match(t, /DTSTART:20261006T170000Z/);
  assert.match(t, /SUMMARY:Sesión\\, AJL/);
  assert.match(t, /LOCATION:Lince\\; Lima/);
  assert.match(t, /\r\nEND:VCALENDAR\r\n$/);
});

test('sendEmail devuelve false si la red falla, sin lanzar', async () => {
  const send = crearSendEmail({ RESEND_API_KEY: 'k' }, async () => { throw new Error('red'); });
  assert.equal(await send({ from: 'a', to: 'b', subject: 's', html: 'h' }), false);
});

test('resumen de no pagados: escapa nombres y arma el link de WhatsApp', () => {
  const c = correoResumenNoPagadas({ fecha: '2026-10-09', personas: [
    { nombre: '<b>Ana</b>', whatsapp: '+51987654321', titulo: '2 sesiones al mes · 6 meses', etiqueta: 'martes 6 de octubre · 12:00', modalidad: 'presencial', nutricionista: 'Nico' },
  ] });
  assert.match(c.subject, /1 persona/);
  assert.ok(!c.html.includes('<b>Ana</b>'));
  assert.ok(c.html.includes('&lt;b&gt;Ana&lt;/b&gt;'));
  assert.ok(c.html.includes('https://wa.me/51987654321'));
});

test('correo de cita de link: duración real y sin hablar de plan ni de pago', () => {
  const c = correoCitaAgenda({ nombre: '<b>Lu</b>', titulo: 'Control de 30 min', etiqueta: 'miércoles, 14 de octubre, 10:30', duracion: 30,
    modalidad: 'video', direccion: 'Lince', meet: null, nutricionista: 'Nico', urlIcs: 'https://x/ics' });
  assert.match(c.html, /30 min/);
  assert.match(c.html, /&lt;b&gt;Lu/);
  assert.doesNotMatch(c.html, /Plan:|pago/i);
});

test('requisitos según modalidad en los correos al paciente (2026-10-23)', async () => {
  const { correoConfirmacion, correoCitaAgenda } = await import('./correos.mjs');
  const base = { nombre: 'Ana', titulo: 'Plan', etiqueta: 'jueves', direccion: 'Lince', meet: null, nutricionista: 'Nico', urlIcs: 'https://x' };
  const pres = correoConfirmacion({ ...base, modalidad: 'presencial' }).html;
  assert.match(pres, /Requisitos para tu consulta presencial/);
  assert.match(pres, /bra deportivo/);
  assert.doesNotMatch(pres, /pesarte y tallarte/);
  const virt = correoCitaAgenda({ ...base, duracion: 30, modalidad: 'video' }).html;
  assert.match(virt, /Requisitos para tu consulta virtual/);
  assert.match(virt, /pesarte y tallarte/);
  assert.doesNotMatch(virt, /bra deportivo/);
});

test('sendEmail: replyTo va a Resend como reply_to; sin él no se manda', async () => {
  const cuerpos = [];
  const fetchFalso = async (_u, o) => { cuerpos.push(JSON.parse(o.body)); return { ok: true }; };
  const send = crearSendEmail({ RESEND_API_KEY: 'x' }, fetchFalso);
  await send({ from: 'a@b.c', to: 'd@e.f', subject: 's', html: 'h', replyTo: 'equipo@ajlnutricion.com' });
  await send({ from: 'a@b.c', to: 'd@e.f', subject: 's', html: 'h' });
  assert.equal(cuerpos[0].reply_to, 'equipo@ajlnutricion.com');
  assert.equal('reply_to' in cuerpos[1], false);
});
