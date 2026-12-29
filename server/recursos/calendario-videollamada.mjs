// ─── Calendario de las videollamadas ───────────────
// Un calendario propio donde cada videollamada crea su evento (con Meet) y que, a la vez, bloquea las horas ya ocupadas.
// Sin su variable no se conecta ningún calendario.
//
// Interfaz (la misma para Google y para el simulado):
//   ocupados(desdeIso, hastaIso) → [{ desde, hasta }]   horas que no se ofrecen
//   crear({ id, inicio, fin, nombre, email })  → { eventoId, meet, invitada }
//   mover(eventoId, { inicio, fin })    → void
//   borrar(eventoId)                    → void
//
// Variable VIDEOLLAMADA_CALENDARIO:
//   sin valor → ninguno (hoy) · 'simulado' → en memoria, solo local · 'google' → Google Calendar.
// Con 'google':
//   VIDEOLLAMADA_CALENDAR_ID          el calendario de las videollamadas, aparte del de la clínica. Ahí se CREAN las
//                                     videollamadas, y sus horas ocupadas no se ofrecen.
//   VIDEOLLAMADA_CALENDARIOS_BLOQUEO  opcional: ids separados por coma de calendarios que SOLO se consultan
//                                     para bloquear horas (p. ej. el de la clínica, por sus consultas).
//                                     Nunca se escribe en ellos.
//   Credenciales: las OAuth que ya usa la web (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN).
//   Esa cuenta tiene que poder editar el de las videollamadas y ver la disponibilidad de los de bloqueo.
// Si cualquiera de los calendarios no responde, no se ofrece ninguna hora.
// Probado contra Google solo en preview (25-dic-2026): crear y borrar. Mover, solo con respuestas simuladas.
//
// Google invita a la persona (28-dic-2026): al crear se la añade como invitada con su correo y
// Google le manda su invitación; al cambiar, la actualización; al cancelar, la cancelación (sendUpdates=all).
// La invitada ve todo el evento: por eso el título lleva solo su primer nombre, la descripción es un texto fijo
// y no van su WhatsApp, sus respuestas, enlaces internos ni notas. No puede invitar a otros, ver otros invitados
// ni editar el evento. Si Google rechaza la invitación, el evento se crea sin invitada: la cita y nuestro correo
// siguen.

import { AGENDA } from '../../src/data/videollamada.js';

const API = 'https://www.googleapis.com/calendar/v3';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const TITULO = (nombre, prueba) => `${prueba ? 'PRUEBA · ' : ''}Videollamada AJL${nombre ? ` · ${nombre}` : ''}`;
// Google devuelve las horas con su desfase (-05:00): se comparan en UTC.
const enUtc = (t) => new Date(t).toISOString();
// Lo único que dice el evento, también para la invitada.
export const DESCRIPCION_EVENTO = `Videollamada de ${AGENDA.duracionMin} minutos con AJL Nutrición. Para cambiarla o cancelarla, usa los botones del correo que te enviamos.`;
const CORREO_INVITADA = /^[^\s@<>,;"']+@[^\s@<>,;"']+\.[^\s@<>,;"']+$/;
export const correoInvitable = (email) => (CORREO_INVITADA.test(String(email || '').trim()) ? String(email).trim() : null);
// Lo que la invitada puede hacer: nada más que ver y responder.
const PERMISOS_INVITADA = { guestsCanInviteOthers: false, guestsCanSeeOtherGuests: false, guestsCanModify: false };
// Un día entero de Google («2026-12-26») va de medianoche a medianoche de Lima.
const horaDe = (x) => enUtc(x.dateTime || `${x.date}T00:00:00-05:00`);

export const calendariosDeBloqueo = (env = {}) => String(env.VIDEOLLAMADA_CALENDARIOS_BLOQUEO || '')
  .split(',').map((x) => x.trim()).filter((x) => x && x !== env.VIDEOLLAMADA_CALENDAR_ID);

export function crearCalendarioGoogle(env, fetchImpl = fetch) {
  const cal = encodeURIComponent(env.VIDEOLLAMADA_CALENDAR_ID || '');
  const consultar = [env.VIDEOLLAMADA_CALENDAR_ID, ...calendariosDeBloqueo(env)];
  let tok = null;
  async function token() {
    if (tok && tok.vence > Date.now() + 60000) return tok.valor;
    const r = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
        refresh_token: env.GOOGLE_REFRESH_TOKEN, grant_type: 'refresh_token' }),
    });
    if (!r.ok) throw new Error(`Google token ${r.status}`);
    const d = await r.json();
    tok = { valor: d.access_token, vence: Date.now() + d.expires_in * 1000 };
    return tok.valor;
  }
  const llamar = async (url, opciones = {}) => {
    const r = await fetchImpl(url, { ...opciones, headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json', ...(opciones.headers || {}) } });
    if (!r.ok && !(opciones.method === 'DELETE' && (r.status === 404 || r.status === 410))) {
      throw Object.assign(new Error(`Google ${opciones.method || 'GET'} ${r.status}`), { status: r.status });
    }
    return r.status === 204 || opciones.method === 'DELETE' ? null : r.json();
  };
  // Lo ocupado de un calendario leyendo sus eventos: sin los cancelados, los marcados «Disponible» ni los rechazados.
  async function eventosDe(id, desde, hasta) {
    const lista = [];
    let pageToken = '';
    do {
      const q = new URLSearchParams({ timeMin: desde, timeMax: hasta, singleEvents: 'true', maxResults: '250',
        fields: 'nextPageToken,items(status,transparency,start,end,attendees(self,responseStatus))', ...(pageToken ? { pageToken } : {}) });
      const d = await llamar(`${API}/calendars/${encodeURIComponent(id)}/events?${q}`);
      for (const e of d.items || []) {
        if (e.status === 'cancelled' || e.transparency === 'transparent') continue;
        if (e.attendees?.some((a) => a.self && a.responseStatus === 'declined')) continue;
        lista.push({ desde: horaDe(e.start), hasta: horaDe(e.end) });
      }
      pageToken = d.nextPageToken || '';
    } while (pageToken);
    return lista;
  }
  return {
    // El de las videollamadas y los de bloqueo en una sola consulta. Si uno no responde (sin acceso, no existe),
    // falla todo: mejor no ofrecer horas que ofrecer una que choca con una consulta.
    // freeBusy pide un permiso que la web no tiene (tiene calendar.events): con 403 se leen los eventos.
    async ocupados(desde, hasta) {
      let d;
      try {
        d = await llamar(`${API}/freeBusy`, { method: 'POST', body: JSON.stringify({ timeMin: desde, timeMax: hasta, timeZone: 'America/Lima', items: consultar.map((id) => ({ id })) }) });
      } catch (e) {
        if (e.status !== 403) throw e;
        return (await Promise.all(consultar.map((id) => eventosDe(id, desde, hasta)))).flat();
      }
      const lista = [];
      for (const id of consultar) {
        const c = d?.calendars?.[id];
        if (!c || c.errors?.length) throw new Error(`Google freeBusy sin acceso a un calendario (${consultar.indexOf(id) === 0 ? 'principal' : 'de bloqueo'})`);
        for (const b of c.busy || []) lista.push({ desde: enUtc(b.start), hasta: enUtc(b.end) });
      }
      return lista;
    },
    async crear({ id, inicio, fin, nombre, email = null, prueba = false }) {
      const invitada = correoInvitable(email);
      const cuerpo = (conInvitada) => JSON.stringify({
        summary: TITULO(nombre, prueba),
        description: DESCRIPCION_EVENTO,
        start: { dateTime: inicio, timeZone: 'America/Lima' },
        end: { dateTime: fin, timeZone: 'America/Lima' },
        // Privada: solo la ve la copia de quien atiende, no la invitada.
        extendedProperties: { private: { ajl_videollamada_id: String(id) } },
        // Aviso 1 h y 30 min antes. Google los guarda por usuario: solo le suenan a la cuenta que crea el evento.
        reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 60 }, { method: 'popup', minutes: 30 }] },
        conferenceData: { createRequest: { requestId: `videollamada-${id}-${Date.parse(inicio)}`, conferenceSolutionKey: { type: 'hangoutsMeet' } } },
        ...PERMISOS_INVITADA,
        ...(conInvitada ? { attendees: [{ email: invitada }] } : {}),
      });
      const url = (enviar) => `${API}/calendars/${cal}/events?conferenceDataVersion=1&sendUpdates=${enviar ? 'all' : 'none'}`;
      let d;
      let invitadaOk = Boolean(invitada);
      try {
        d = await llamar(url(invitadaOk), { method: 'POST', body: cuerpo(invitadaOk) });
      } catch (e) {
        // Google rechazó el pedido con invitada (p. ej. un correo que no acepta): se crea sin ella.
        // Si el problema es de acceso (401/403) o de Google (5xx), reintentar no sirve: sube el error.
        if (!invitadaOk || !(e.status >= 400 && e.status < 500) || e.status === 401 || e.status === 403) throw e;
        console.warn(`Calendario: Google rechazó la invitación (${e.status}); el evento se crea sin invitada.`);
        invitadaOk = false;
        d = await llamar(url(false), { method: 'POST', body: cuerpo(false) });
      }
      // Sin datos de la persona: sirve para comprobar en el registro que Google guardó los avisos.
      console.log('Calendario: evento creado, avisos (min)', (d.reminders?.overrides || []).map((r) => r.minutes).join(','), invitadaOk ? 'con invitada' : 'sin invitada');
      return { eventoId: d.id, meet: d.hangoutLink || null, invitada: invitadaOk };
    },
    async mover(eventoId, { inicio, fin }) {
      // sendUpdates=all: si tiene invitada, Google le avisa del nuevo horario; si no, no sale nada.
      await llamar(`${API}/calendars/${cal}/events/${encodeURIComponent(eventoId)}?sendUpdates=all`, {
        method: 'PATCH',
        body: JSON.stringify({ start: { dateTime: inicio, timeZone: 'America/Lima' }, end: { dateTime: fin, timeZone: 'America/Lima' } }),
      });
    },
    async borrar(eventoId) {
      await llamar(`${API}/calendars/${cal}/events/${encodeURIComponent(eventoId)}?sendUpdates=all`, { method: 'DELETE' });
    },
  };
}

// En memoria. `ocupados`: bloques fijos; `diario`: un tramo ocupado todos los días (hora de Lima),
// para ver en local que esas horas no se ofrecen. `falla`: método que lanza error (pruebas).
// `bloqueos`: calendarios que solo bloquean horas, cada uno { ocupados: [...], falla: true|false }.
// `invitaciones`: lo que Google le habría mandado a la invitada ({ tipo, para, eventoId }); falla 'invitar' = la rechaza.
export function crearCalendarioSimulado({ ocupados = [], diario = null, falla = null, bloqueos = [] } = {}) {
  const eventos = new Map();
  const invitaciones = [];
  let n = 0;
  const fallar = (m) => { if (falla === m) throw new Error(`calendario simulado: falla en ${m}`); };
  return {
    eventos,
    invitaciones,
    async ocupados(desde, hasta) {
      fallar('ocupados');
      if (bloqueos.some((b) => b.falla)) throw new Error('calendario simulado: un calendario de bloqueo no responde');
      const lista = [...ocupados, ...bloqueos.flatMap((b) => b.ocupados || []), ...[...eventos.values()].map((e) => ({ desde: e.inicio, hasta: e.fin }))];
      if (diario) {
        const [a, b] = diario;
        const dia0 = new Date(Date.parse(desde) - 5 * 3600000);
        for (let k = 0; k <= 3; k++) {
          const base = Date.UTC(dia0.getUTCFullYear(), dia0.getUTCMonth(), dia0.getUTCDate() + k) + 5 * 3600000;
          const hm = (s) => { const [h, m] = s.split(':').map(Number); return (h * 60 + m) * 60000; };
          lista.push({ desde: new Date(base + hm(a)).toISOString(), hasta: new Date(base + hm(b)).toISOString() });
        }
      }
      return lista.filter((o) => Date.parse(o.hasta) > Date.parse(desde) && Date.parse(o.desde) < Date.parse(hasta));
    },
    async crear({ id, inicio, fin, nombre, email = null, prueba = false }) {
      fallar('crear');
      const eventoId = `sim-${++n}`;
      const invitada = falla === 'invitar' ? null : correoInvitable(email);
      eventos.set(eventoId, { id, inicio, fin, titulo: TITULO(nombre, prueba), descripcion: DESCRIPCION_EVENTO, invitada, ...PERMISOS_INVITADA });
      if (invitada) invitaciones.push({ tipo: 'invitacion', para: invitada, eventoId });
      return { eventoId, meet: `https://meet.google.com/sim-${n}`, invitada: Boolean(invitada) };
    },
    async mover(eventoId, { inicio, fin }) {
      fallar('mover');
      const e = eventos.get(eventoId);
      if (!e) throw new Error('evento no existe');
      eventos.set(eventoId, { ...e, inicio, fin });
      if (e.invitada) invitaciones.push({ tipo: 'cambio', para: e.invitada, eventoId });
    },
    async borrar(eventoId) {
      fallar('borrar');
      const e = eventos.get(eventoId);
      eventos.delete(eventoId);
      if (e?.invitada) invitaciones.push({ tipo: 'cancelacion', para: e.invitada, eventoId });
    },
  };
}

// El de local se queda vivo entre pedidos (mientras corre el servidor), con 9:30–10:30 ocupado todos los días, de ejemplo.
let simuladoLocal = null;
export function calendarioDe(env = {}, fetchImpl = fetch) {
  if (env.VIDEOLLAMADA_CALENDARIO === 'google' && env.VIDEOLLAMADA_CALENDAR_ID) return crearCalendarioGoogle(env, fetchImpl);
  if (env.VIDEOLLAMADA_CALENDARIO === 'simulado') return (simuladoLocal ||= crearCalendarioSimulado({ diario: ['09:30', '10:30'] }));
  return null;
}
