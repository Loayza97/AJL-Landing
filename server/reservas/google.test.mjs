import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { crearGoogle, normalizarEvento, cambioDeEvento, eventoParaMigrar, _limpiarCachesGoogle } from './google.mjs';

const env = { GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 's', GOOGLE_REFRESH_TOKEN: 'r', GOOGLE_CALENDAR_ID: 'cal@group.calendar.google.com' };
beforeEach(() => _limpiarCachesGoogle());

function fetchFalso(rutas) {
  const llamadas = [];
  const f = async (url, init = {}) => {
    llamadas.push({ url: String(url), init });
    const ruta = rutas.find(([patron]) => String(url).includes(patron));
    const [, cuerpo, status = 200] = ruta;
    return new Response(JSON.stringify(typeof cuerpo === 'function' ? cuerpo(url, init) : cuerpo), { status });
  };
  f.llamadas = llamadas;
  return f;
}

test('normaliza eventos con hora, de día completo, propios y transparentes', () => {
  assert.deepEqual(normalizarEvento({ summary: 'nico no viene', start: { date: '2026-10-07' }, end: { date: '2026-10-08' } }),
    { titulo: 'nico no viene', todoElDia: true, desde: '2026-10-07', hasta: '2026-10-08', propio: false, bloquea: true,
      creador: null, panel: false });
  const ev = normalizarEvento({ start: { dateTime: '2026-10-06T15:00:00-05:00' }, end: { dateTime: '2026-10-06T16:00:00-05:00' },
    transparency: 'transparent', extendedProperties: { private: { ajl_reserva_id: 'x' } } });
  assert.equal(ev.titulo, '');
  assert.equal(ev.propio, true);
  assert.equal(ev.bloquea, false);
});

test('normaliza quién creó el evento: su nombre y, si no lo trae, su correo', () => {
  const ev = (creator) => normalizarEvento({ creator, start: { date: '2026-12-08' }, end: { date: '2026-12-09' } }).creador;
  assert.equal(ev({ displayName: 'Romi', email: 'romi@x.pe' }), 'Romi');
  assert.equal(ev({ email: 'romi@x.pe' }), 'romi@x.pe');
  assert.equal(ev({}), null);
  assert.equal(ev(undefined), null);
});

test('normaliza la marca de los avisos del panel', () => {
  const panel = (privado) => normalizarEvento({ start: { date: '2026-12-08' }, end: { date: '2026-12-09' },
    extendedProperties: { private: privado } }).panel;
  assert.equal(panel({ origen: 'panel-disponibilidad' }), true);
  assert.equal(panel({ origen: 'otro' }), false);
  assert.equal(panel({ ajl_reserva_id: 'x' }), false);
  assert.equal(panel(undefined), false);
});

test('listarEventos pide token, pagina, descarta cancelados y cachea 60 s', async () => {
  const f = fetchFalso([
    ['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }],
    ['/events', (url) => (String(url).includes('pageToken=p2')
      ? { items: [{ summary: 'B', start: { date: '2026-10-07' }, end: { date: '2026-10-08' } }] }
      : { items: [{ summary: 'A', start: { date: '2026-10-07' }, end: { date: '2026-10-08' } }, { status: 'cancelled', start: { date: '2026-10-07' }, end: { date: '2026-10-08' } }], nextPageToken: 'p2' })],
  ]);
  const g = crearGoogle(env, f, () => 1000);
  const eventos = await g.listarEventos('2026-10-06T05:00:00Z', '2026-10-13T05:00:00Z');
  assert.deepEqual(eventos.map((e) => e.titulo), ['A', 'B']);
  assert.match(f.llamadas[1].url, /calendars\/cal%40group\.calendar\.google\.com\/events/);
  assert.equal(f.llamadas[1].init.headers.Authorization, 'Bearer AT');
  await g.listarEventos('2026-10-06T05:00:00Z', '2026-10-13T05:00:00Z');
  assert.equal(f.llamadas.length, 3);
});

test('listarParaMigrar trae id, invitados, cita y edición, pagina y no usa la caché', async () => {
  const f = fetchFalso([
    ['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }],
    ['/events', (url) => (String(url).includes('pageToken=p2')
      ? { items: [{ id: 'b', summary: 'B', start: { date: '2026-10-07' }, end: { date: '2026-10-08' }, attendees: [{ email: 'x@y.pe' }] }] }
      : { items: [{ id: 'a', summary: 'A', updated: '2026-10-01T00:00:00.000Z', start: { date: '2026-10-07' }, end: { date: '2026-10-08' } },
        { id: 'c', status: 'cancelled' }], nextPageToken: 'p2' })],
  ]);
  const g = crearGoogle(env, f, () => 1000);
  const eventos = await g.listarParaMigrar('2026-10-06T05:00:00Z', '2026-10-13T05:00:00Z');
  assert.deepEqual(eventos.map(({ id, titulo, invitados, actualizado }) => ({ id, titulo, invitados, actualizado })), [
    { id: 'a', titulo: 'A', invitados: 0, actualizado: '2026-10-01T00:00:00.000Z' },
    { id: 'b', titulo: 'B', invitados: 1, actualizado: null },
  ]);
  await g.listarParaMigrar('2026-10-06T05:00:00Z', '2026-10-13T05:00:00Z');
  assert.equal(f.llamadas.length, 5);
  const cita = eventoParaMigrar({ id: 'r', start: { dateTime: '2026-10-06T15:00:00-05:00' }, end: { dateTime: '2026-10-06T16:00:00-05:00' },
    extendedProperties: { private: { ajl_reserva_id: 'r1' } } });
  assert.equal(cita.reservaId, 'r1');
  assert.equal(cita.propio, true);
});

test('crearEvento por video pide Meet, invita al paciente y marca la reserva', async () => {
  const f = fetchFalso([
    ['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }],
    ['/events?', { id: 'ev1', hangoutLink: 'https://meet.google.com/abc' }],
  ]);
  const g = crearGoogle(env, f);
  const r = await g.crearEvento({ reservaId: 'r1', titulo: '1ra · Ana · Plan', descripcion: 'd', inicioUtc: '2026-10-09T20:00:00Z',
    finUtc: '2026-10-09T21:00:00Z', modalidad: 'video', direccion: 'Lince', invitado: { email: 'ana@x.pe', nombre: 'Ana' } });
  assert.deepEqual(r, { id: 'ev1', meet: 'https://meet.google.com/abc' });
  const { url, init } = f.llamadas[1];
  assert.match(url, /conferenceDataVersion=1/);
  assert.match(url, /sendUpdates=all/);
  const cuerpo = JSON.parse(init.body);
  assert.equal(cuerpo.conferenceData.createRequest.conferenceSolutionKey.type, 'hangoutsMeet');
  assert.equal(cuerpo.extendedProperties.private.ajl_reserva_id, 'r1');
  assert.deepEqual(cuerpo.attendees, [{ email: 'ana@x.pe', displayName: 'Ana' }]);
  assert.equal(cuerpo.location, undefined);
});

test('crearEvento presencial lleva la dirección y no pide Meet', async () => {
  const f = fetchFalso([['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }], ['/events?', { id: 'ev2' }]]);
  const g = crearGoogle(env, f);
  await g.crearEvento({ reservaId: 'r2', titulo: 't', descripcion: 'd', inicioUtc: '2026-10-06T17:00:00Z', finUtc: '2026-10-06T18:00:00Z',
    modalidad: 'presencial', direccion: 'Jr. Almirante 1461, Lince, Lima', invitado: { email: 'a@x.pe', nombre: 'A' } });
  const cuerpo = JSON.parse(f.llamadas[1].init.body);
  assert.equal(cuerpo.location, 'Jr. Almirante 1461, Lince, Lima');
  assert.equal(cuerpo.conferenceData, undefined);
});

test('cambioDeEvento: propio presencial, propio virtual, borrado mínimo y de día completo', () => {
  assert.deepEqual(cambioDeEvento({ id: 'e1', status: 'confirmed', location: 'Jr. Almirante Manuel Villavicencio 1461',
    start: { dateTime: '2026-10-21T10:00:00-05:00' }, end: { dateTime: '2026-10-21T10:30:00-05:00' },
    extendedProperties: { private: { ajl_reserva_id: 'r1' } } }),
  { id: 'e1', borrado: false, reservaId: 'r1', inicio: '2026-10-21T15:00:00Z', fin: '2026-10-21T15:30:00Z', meet: false, ubicacion: true });
  const v = cambioDeEvento({ id: 'e2', hangoutLink: 'https://meet.google.com/x', start: { dateTime: '2026-10-21T14:00:00Z' }, end: { dateTime: '2026-10-21T14:30:00Z' } });
  assert.equal(v.meet, true);
  assert.equal(v.ubicacion, false);
  assert.equal(v.reservaId, null);
  assert.deepEqual(cambioDeEvento({ id: 'e3', status: 'cancelled' }),
    { id: 'e3', borrado: true, reservaId: null, inicio: null, fin: null, meet: false, ubicacion: false });
  assert.equal(cambioDeEvento({ id: 'e4', start: { date: '2026-10-21' }, end: { date: '2026-10-22' } }).inicio, null);
});

test('listarCambios: updatedMin y showDeleted, pagina, incluye borrados y no cachea', async () => {
  const f = fetchFalso([
    ['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }],
    ['/events', (url) => (String(url).includes('pageToken=p2')
      ? { items: [{ id: 'b', status: 'cancelled' }] }
      : { items: [{ id: 'a', start: { dateTime: '2026-10-21T15:00:00Z' }, end: { dateTime: '2026-10-21T15:30:00Z' } }], nextPageToken: 'p2' })],
  ]);
  const g = crearGoogle(env, f, () => 1000);
  const cambios = await g.listarCambios('2026-10-19T16:58:00.000Z');
  assert.deepEqual(cambios.map((c) => [c.id, c.borrado]), [['a', false], ['b', true]]);
  const url = new URL(f.llamadas[1].url);
  assert.equal(url.searchParams.get('updatedMin'), '2026-10-19T16:58:00.000Z');
  assert.equal(url.searchParams.get('showDeleted'), 'true');
  assert.equal(url.searchParams.get('singleEvents'), 'true');
  await g.listarCambios('2026-10-19T16:58:00.000Z');
  assert.equal(f.llamadas.filter((l) => l.url.includes('/events')).length, 4); // 2 páginas × 2 llamadas: sin caché
});

test('listarCambios: error de Google lanza', async () => {
  const f = fetchFalso([
    ['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }],
    ['/events', { error: 'x' }, 500],
  ]);
  await assert.rejects(crearGoogle(env, f, () => 1000).listarCambios('2026-10-19T16:58:00.000Z'), /events\.list 500/);
});

test('listarCambios: con timeoutMs pasa una señal de cancelación; sin él, no', async () => {
  const f = fetchFalso([
    ['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }],
    ['/events', { items: [] }],
  ]);
  const g = crearGoogle(env, f, () => 1000);
  await g.listarCambios('2026-10-19T16:58:00.000Z', { timeoutMs: 3000 });
  await g.listarCambios('2026-10-19T16:58:00.000Z');
  const eventos = f.llamadas.filter((l) => l.url.includes('/events'));
  assert.ok(eventos[0].init.signal instanceof AbortSignal);
  assert.equal(eventos[1].init.signal, undefined);
});

test('actualizarEvento a virtual: PATCH con hora y título nuevos, pide Meet y quita la ubicación', async () => {
  const f = fetchFalso([['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }], ['/events/ev1?', { id: 'ev1', hangoutLink: 'https://meet.google.com/n' }]]);
  const g = crearGoogle(env, f);
  const r = await g.actualizarEvento('ev1', { titulo: 'Ana · 1 de 1', descripcion: 'd', inicioUtc: '2026-10-09T20:00:00Z', finUtc: '2026-10-09T21:00:00Z', modalidad: 'video', direccion: 'Lince', cambiaModalidad: true });
  assert.deepEqual(r, { id: 'ev1', meet: 'https://meet.google.com/n' });
  const { url, init } = f.llamadas[1];
  assert.equal(init.method, 'PATCH');
  assert.match(url, /events\/ev1\?conferenceDataVersion=1&sendUpdates=all/);
  const c = JSON.parse(init.body);
  assert.equal(c.summary, 'Ana · 1 de 1');
  assert.equal(c.start.dateTime, '2026-10-09T20:00:00Z');
  assert.equal(c.location, null);
  assert.equal(c.conferenceData.createRequest.conferenceSolutionKey.type, 'hangoutsMeet');
});

test('actualizarEvento a presencial: dirección y sin Meet', async () => {
  const f = fetchFalso([['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }], ['/events/ev2?', { id: 'ev2' }]]);
  const g = crearGoogle(env, f);
  assert.deepEqual(await g.actualizarEvento('ev2', { titulo: 't', descripcion: 'd', inicioUtc: '2026-10-06T17:00:00Z', finUtc: '2026-10-06T18:00:00Z', modalidad: 'presencial', direccion: 'Jr. X', cambiaModalidad: true }),
    { id: 'ev2', meet: null });
  const c = JSON.parse(f.llamadas[1].init.body);
  assert.equal(c.location, 'Jr. X');
  assert.equal(c.conferenceData, null);
});

test('actualizarEvento sin cambio de modalidad: no toca location ni conferenceData y conserva el Meet', async () => {
  const f = fetchFalso([['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }], ['/events/ev4?', { id: 'ev4', hangoutLink: 'https://meet.google.com/viejo' }]]);
  const g = crearGoogle(env, f);
  const r = await g.actualizarEvento('ev4', { titulo: 't', descripcion: 'd', inicioUtc: '2026-10-06T17:00:00Z', finUtc: '2026-10-06T18:00:00Z', modalidad: 'video', cambiaModalidad: false });
  assert.deepEqual(r, { id: 'ev4', meet: 'https://meet.google.com/viejo' });
  const c = JSON.parse(f.llamadas[1].init.body);
  assert.ok(!('location' in c));
  assert.ok(!('conferenceData' in c));
  assert.equal(c.summary, 't');
});

test('actualizarEvento: 404 o 410 avisan que el evento no existe; 500 es otro error', async () => {
  for (const [status, noExiste] of [[404, true], [410, true], [500, undefined]]) {
    _limpiarCachesGoogle();
    const f = fetchFalso([['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }], ['/events/ev3?', { error: 'x' }, status]]);
    const g = crearGoogle(env, f);
    const e = await g.actualizarEvento('ev3', { titulo: 't', descripcion: 'd', inicioUtc: 'a', finUtc: 'b', modalidad: 'video' }).catch((x) => x);
    assert.ok(e instanceof Error);
    assert.equal(e.noExiste, noExiste, String(status));
  }
});

test('actualizarEvento: un evento borrado a mano (status cancelled) se avisa como inexistente', async () => {
  const f = fetchFalso([['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }], ['/events/ev4?', { id: 'ev4', status: 'cancelled' }]]);
  const g = crearGoogle(env, f);
  const e = await g.actualizarEvento('ev4', { titulo: 't', descripcion: 'd', inicioUtc: 'a', finUtc: 'b', modalidad: 'presencial', direccion: 'Jr. X' }).catch((x) => x);
  assert.ok(e instanceof Error);
  assert.equal(e.noExiste, true);
});

test('eliminarEvento: DELETE con aviso al paciente; 404 o 410 cuentan como ya borrado; 500 falla', async () => {
  const f = fetchFalso([['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }], ['/events/ev5?', {}, 200]]);
  const g = crearGoogle(env, f);
  await g.eliminarEvento('ev5');
  assert.equal(f.llamadas[1].init.method, 'DELETE');
  assert.match(f.llamadas[1].url, /events\/ev5\?sendUpdates=all/);
  for (const [status, falla] of [[404, false], [410, false], [500, true]]) {
    _limpiarCachesGoogle();
    const h = fetchFalso([['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }], ['/events/ev6?', { error: 'x' }, status]]);
    const e = await crearGoogle(env, h).eliminarEvento('ev6').then(() => null, (x) => x);
    assert.equal(e instanceof Error, falla, String(status));
  }
});

const envEquipo = { ...env, CORREOS_EQUIPO: JSON.stringify({ romina: 'ro@x.pe', nico: 'Nico@X.pe', paolo: 'paolo@x.pe' }) };

test('crearEvento invita a la nutricionista de la cita y abre el Meet', async () => {
  const f = fetchFalso([
    ['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }],
    ['/events?', { id: 'ev1', hangoutLink: 'https://meet.google.com/abc-defg-hij', conferenceData: { conferenceId: 'abc-defg-hij' } }],
    ['meet.googleapis.com/v2/spaces/abc-defg-hij', { name: 'spaces/S1' }],
    ['meet.googleapis.com/v2/spaces/S1?', { name: 'spaces/S1', config: { accessType: 'OPEN' } }],
  ]);
  const g = crearGoogle(envEquipo, f);
  const r = await g.crearEvento({ reservaId: 'r1', titulo: 't', descripcion: 'd', inicioUtc: 'a', finUtc: 'b', modalidad: 'video',
    invitado: { email: 'ana@x.pe', nombre: 'Ana' }, nutricionistaId: 'nico' });
  assert.deepEqual(r, { id: 'ev1', meet: 'https://meet.google.com/abc-defg-hij' });
  assert.deepEqual(JSON.parse(f.llamadas[1].init.body).attendees, [{ email: 'ana@x.pe', displayName: 'Ana' }, { email: 'nico@x.pe' }]);
  const patch = f.llamadas[3];
  assert.equal(patch.init.method, 'PATCH');
  assert.match(patch.url, /spaces\/S1\?updateMask=config\.accessType$/);
  assert.deepEqual(JSON.parse(patch.init.body), { config: { accessType: 'OPEN' } });
});

test('crearEvento: si abrir el Meet falla, la cita se crea igual; sin correo de la nutri, solo el paciente', async () => {
  const f = fetchFalso([
    ['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }],
    ['/events?', { id: 'ev1', hangoutLink: 'https://meet.google.com/x', conferenceData: { conferenceId: 'x' } }],
    ['meet.googleapis.com', { error: 'insufficient scopes' }, 403],
  ]);
  const g = crearGoogle(envEquipo, f);
  const r = await g.crearEvento({ reservaId: 'r1', titulo: 't', descripcion: 'd', inicioUtc: 'a', finUtc: 'b', modalidad: 'video',
    invitado: { email: 'ana@x.pe', nombre: 'Ana' }, nutricionistaId: 'paola' });
  assert.deepEqual(r, { id: 'ev1', meet: 'https://meet.google.com/x' });
  assert.deepEqual(JSON.parse(f.llamadas[1].init.body).attendees, [{ email: 'ana@x.pe', displayName: 'Ana' }]);
});

test('crearEvento presencial invita a la nutri y no toca Meet', async () => {
  const f = fetchFalso([['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }], ['/events?', { id: 'ev2' }]]);
  const g = crearGoogle(envEquipo, f);
  await g.crearEvento({ reservaId: 'r2', titulo: 't', descripcion: 'd', inicioUtc: 'a', finUtc: 'b', modalidad: 'presencial', direccion: 'Jr. X',
    invitado: { email: 'a@x.pe', nombre: 'A' }, nutricionistaId: 'paolo' });
  assert.equal(f.llamadas.length, 2);
  assert.deepEqual(JSON.parse(f.llamadas[1].init.body).attendees.map((a) => a.email), ['a@x.pe', 'paolo@x.pe']);
});

test('actualizarEvento reasignado: cambia la nutri invitada y conserva al paciente y a otros invitados', async () => {
  const f = fetchFalso([
    ['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }],
    ['/events/ev5?fields=attendees', { attendees: [{ email: 'ana@x.pe', responseStatus: 'accepted' }, { email: 'nico@x.pe' }, { email: 'mama@x.pe' }] }],
    ['/events/ev5?conferenceDataVersion', { id: 'ev5', hangoutLink: 'https://meet.google.com/m' }],
  ]);
  const g = crearGoogle(envEquipo, f);
  await g.actualizarEvento('ev5', { titulo: 't', descripcion: 'd', inicioUtc: 'a', finUtc: 'b', modalidad: 'video', cambiaModalidad: false, nutricionistaId: 'paolo' });
  const c = JSON.parse(f.llamadas[2].init.body);
  assert.deepEqual(c.attendees, [{ email: 'ana@x.pe', responseStatus: 'accepted' }, { email: 'mama@x.pe' }, { email: 'paolo@x.pe' }]);
});

test('actualizarEvento a virtual abre el Meet nuevo', async () => {
  const f = fetchFalso([
    ['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }],
    ['/events/ev6?', { id: 'ev6', hangoutLink: 'https://meet.google.com/n', conferenceData: { conferenceId: 'n' } }],
    ['meet.googleapis.com/v2/spaces/n', { name: 'spaces/N' }],
    ['meet.googleapis.com/v2/spaces/N?', {}],
  ]);
  const g = crearGoogle(env, f);
  await g.actualizarEvento('ev6', { titulo: 't', descripcion: 'd', inicioUtc: 'a', finUtc: 'b', modalidad: 'video', cambiaModalidad: true });
  assert.equal(f.llamadas.at(-1).init.method, 'PATCH');
  assert.match(f.llamadas.at(-1).url, /spaces\/N\?updateMask/);
});

// ─── Avisos de la pestaña «Disponibilidad» ───

test('crearAviso: día entero, libre, sin invitados, con la marca del panel, el id que se le da y sin avisar a nadie', async () => {
  const f = fetchFalso([
    ['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }],
    ['/events?', (url, init) => ({ ...JSON.parse(init.body), status: 'confirmed' })],
  ]);
  const r = await crearGoogle(env, f).crearAviso({ id: 'panelabc', fecha: '2026-12-31', titulo: 'Cerrado (panel)', cambioId: 'fila-1' });
  assert.deepEqual(r, { id: 'panelabc', existia: false });
  const { url, init } = f.llamadas[1];
  assert.equal(init.method, 'POST');
  assert.match(url, /\/events\?sendUpdates=none$/);
  const cuerpo = JSON.parse(init.body);
  assert.equal(cuerpo.id, 'panelabc');
  assert.equal(cuerpo.summary, 'Cerrado (panel)');
  assert.deepEqual(cuerpo.start, { date: '2026-12-31' });
  assert.deepEqual(cuerpo.end, { date: '2027-01-01' });
  assert.equal(cuerpo.transparency, 'transparent');
  assert.equal(cuerpo.attendees, undefined);
  assert.equal(cuerpo.conferenceData, undefined);
  assert.deepEqual(cuerpo.extendedProperties, { private: { origen: 'panel-disponibilidad', ajl_disp_id: 'fila-1' } });
});

test('crearAviso: 409 (ese id ya existe en el calendario) no es un error; 500 sí', async () => {
  const ya = fetchFalso([['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }], ['/events?', { error: {} }, 409]]);
  assert.deepEqual(await crearGoogle(env, ya).crearAviso({ id: 'panelx', fecha: '2026-12-05', titulo: 't', cambioId: 'f' }),
    { id: 'panelx', existia: true });
  _limpiarCachesGoogle();
  const cae = fetchFalso([['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }], ['/events?', { error: {} }, 500]]);
  await assert.rejects(crearGoogle(env, cae).crearAviso({ id: 'panelx', fecha: '2026-12-05', titulo: 't', cambioId: 'f' }), /500/);
});

test('leerAviso: el estado, el título y la marca; 404 es null y 410 cuenta como borrado', async () => {
  const f = fetchFalso([
    ['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }],
    ['/events/vivo', { id: 'vivo', status: 'confirmed', summary: 'Nico no viene (panel)',
      extendedProperties: { private: { origen: 'panel-disponibilidad', ajl_disp_id: 'f1' } } }],
    ['/events/borrado', { id: 'borrado', status: 'cancelled' }],
    ['/events/nada', { error: {} }, 404],
    ['/events/ido', { error: {} }, 410],
    ['/events/roto', { error: {} }, 500],
  ]);
  const g = crearGoogle(env, f);
  assert.deepEqual(await g.leerAviso('vivo'), { cancelado: false, titulo: 'Nico no viene (panel)', panel: true, cambioId: 'f1' });
  assert.equal((await g.leerAviso('borrado')).cancelado, true);
  assert.equal(await g.leerAviso('nada'), null);
  assert.equal((await g.leerAviso('ido')).cancelado, true);
  await assert.rejects(g.leerAviso('roto'), /500/);
  assert.equal(f.llamadas[1].init.method ?? 'GET', 'GET');
});

test('actualizarAviso: PATCH del título sin avisar a nadie; si ya estaba borrado, avisa que no existe', async () => {
  const f = fetchFalso([
    ['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }],
    ['/events/vivo', { id: 'vivo', status: 'confirmed' }],
    ['/events/borrado', { id: 'borrado', status: 'cancelled' }],
  ]);
  const g = crearGoogle(env, f);
  assert.deepEqual(await g.actualizarAviso('vivo', { titulo: 'Cerrado (panel)' }), { id: 'vivo' });
  assert.equal(f.llamadas[1].init.method, 'PATCH');
  assert.match(f.llamadas[1].url, /\/events\/vivo\?sendUpdates=none$/);
  assert.deepEqual(JSON.parse(f.llamadas[1].init.body), { summary: 'Cerrado (panel)' });
  const e = await g.actualizarAviso('borrado', { titulo: 'x' }).then(() => null, (x) => x);
  assert.equal(e.noExiste, true);
});

test('eliminarEvento sin aviso: sendUpdates=none, y dice si lo borró, si ya estaba borrado (410) o si no existía (404)', async () => {
  const f = fetchFalso([
    ['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }],
    ['/events/uno', {}, 200],
    ['/events/ido', { error: {} }, 410],
    ['/events/nada', { error: {} }, 404],
  ]);
  const g = crearGoogle(env, f);
  assert.equal(await g.eliminarEvento('uno', { avisar: false }), 'borrado');
  assert.match(f.llamadas[1].url, /\/events\/uno\?sendUpdates=none$/);
  assert.equal(await g.eliminarEvento('ido', { avisar: false }), 'ya-borrado');
  assert.equal(await g.eliminarEvento('nada', { avisar: false }), 'no-existe');
  await g.eliminarEvento('uno');
  assert.match(f.llamadas.at(-1).url, /sendUpdates=all/);
});

test('eliminarEvento con etag manda If-Match; 412 es «cambiado» y no se borra', async () => {
  const f = fetchFalso([
    ['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }],
    ['/events/uno', {}, 200],
    ['/events/otro', { error: {} }, 412],
  ]);
  const g = crearGoogle(env, f);
  assert.equal(await g.eliminarEvento('uno', { avisar: false, etag: '"abc"' }), 'borrado');
  assert.equal(f.llamadas[1].init.headers['If-Match'], '"abc"');
  assert.equal(await g.eliminarEvento('otro', { avisar: false, etag: '"abc"' }), 'cambiado');
  await g.eliminarEvento('uno', { avisar: false });
  assert.equal(f.llamadas.at(-1).init.headers['If-Match'], undefined);
  // Sin etag, un 412 sigue siendo un error.
  assert.ok(await g.eliminarEvento('otro', { avisar: false }).then(() => false, () => true));
});

test('listarDespues: series enteras (sin singleEvents), sin fin y a lo sumo maxPaginas páginas', async () => {
  const f = fetchFalso([
    ['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }],
    ['/events', (url) => ({ items: [{ id: `p${f.llamadas.length}`, summary: 'Feriado', start: { date: '2028-01-10' }, end: { date: '2028-01-11' },
      recurrence: ['RRULE:FREQ=YEARLY'] }], nextPageToken: 'mas' })],
  ]);
  const g = crearGoogle(env, f);
  const r = await g.listarDespues('2028-01-05T05:00:00Z', { maxPaginas: 2 });
  assert.equal(r.completo, false);
  assert.equal(r.eventos.length, 2);
  assert.equal(r.eventos[0].repite, true);
  assert.match(f.llamadas[1].url, /singleEvents=false/);
  assert.doesNotMatch(f.llamadas[1].url, /timeMax/);
  assert.equal(f.llamadas.length, 3);
});

test('crearAviso con `hasta` ya pasado no manda nada a Google', async () => {
  const f = fetchFalso([['oauth2.googleapis.com/token', { access_token: 'AT', expires_in: 3600 }], ['/events?', {}]]);
  const g = crearGoogle(env, f, () => 5000);
  const e = await g.crearAviso({ id: 'panelx', fecha: '2026-12-05', titulo: 't', cambioId: 'f', hasta: 4999 }).then(() => null, (x) => x);
  assert.equal(e.tarde, true);
  assert.equal(f.llamadas.filter((l) => l.url.includes('/events')).length, 0);
  assert.deepEqual(await g.crearAviso({ id: 'panelx', fecha: '2026-12-05', titulo: 't', cambioId: 'f', hasta: 5000 }), { id: 'panelx', existia: false });
});
