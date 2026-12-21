// Aviso al equipo de cada cita agendada, cambiada o cancelada (Joaquín,
// 2026-10-22): siempre a Romina, Irene y Alejandro, y a la nutricionista de la cita. Si
// cambia de nutricionista, la anterior recibe un aviso de que ya no la atiende.
// Los correos viven en el secreto CORREOS_EQUIPO (el repo es público):
// {"romina":"…","irene":"…","alejandro":"…","nico":"…","paola":"…","jussara":"…","paolo":"…"}.
// Nunca lanza: un correo que falla no debe tumbar la cita.
import { etiquetaLima } from './tiempo.mjs';
import { lineasCita } from './evento-equipo.mjs';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CORREO = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const FIJAS = ['romina', 'irene', 'alejandro'];
const MOD = { presencial: 'Presencial', video: 'Virtual' };
const remitente = (env) => env.NEWSLETTER_FROM || 'AJL Nutrición <hola@ajlnutricion.com>';

export function correosEquipo(env) {
  try {
    const c = JSON.parse(env.CORREOS_EQUIPO || '{}');
    return c && typeof c === 'object' ? c : {};
  } catch {
    return {};
  }
}

function destinatarios(env, claves) {
  const c = correosEquipo(env);
  // Solo el nombre de la clave al registro, nunca el correo.
  const faltan = claves.filter((k) => !CORREO.test(String(c[k] ?? '').trim()));
  if (faltan.length) console.warn('CORREOS_EQUIPO sin correo válido para:', faltan.join(', '));
  return [...new Set(claves.map((k) => String(c[k] ?? '').trim()).filter((e) => CORREO.test(e)))];
}

const TITULOS = { nueva: 'Nueva cita', cambiada: 'Cita cambiada', cancelada: 'Cita cancelada' };
const TITULOS_PAREJA = { nueva: 'Nuevas citas', cambiada: 'Citas cambiadas', cancelada: 'Citas canceladas' };

// pareja (Plan Parejas): la segunda cita del bloque; va en el mismo aviso, debajo de la primera.
function correo(tipo, r, n, extra = '', pareja = null) {
  const etiqueta = etiquetaLima(r.inicio_utc);
  const cita = (x) => `<p><strong>${esc(etiquetaLima(x.inicio_utc))}</strong> · ${esc(MOD[x.modalidad] ?? x.modalidad)} · ${esc(n?.nombre ?? x.nutricionista_id)}</p>
      <ul style="padding-left:18px">${lineasCita(x, n).map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`;
  const quien = pareja ? `${r.nombre} y ${pareja.nombre} (pareja)` : r.nombre;
  const titulo = tipo === 'reasignada' ? `Ya no atiendes a ${quien}` : `${(pareja ? TITULOS_PAREJA : TITULOS)[tipo]}: ${quien}`;
  return {
    subject: `${titulo} · ${etiqueta}`,
    html: `<div style="font-family:system-ui,Arial,sans-serif;max-width:560px;margin:auto;color:#20302A">
      <h2 style="color:${tipo === 'cancelada' ? '#9B2C2C' : '#173C2C'}">${esc(titulo)}</h2>
      ${extra}
      ${cita(r)}
      ${pareja ? cita(pareja) : ''}
    </div>`,
  };
}

// `motivo` (texto plano) va arriba del aviso; lo usa la cancelación por devolución.
// `pareja`: la segunda cita del Plan Parejas (misma nutricionista); un solo aviso con las dos.
export async function avisarEquipo(deps, env, { tipo, r, antes = null, motivo = null, pareja = null }) {
  const nombre = (id) => deps.nutricionistas.find((x) => x.id === id);
  const n = nombre(r.nutricionista_id);
  const envios = [];
  const cambios = (tipo === 'cambiada' && r.edicion_cambios ? `<p>Cambió: <strong>${esc(r.edicion_cambios)}</strong></p>` : '')
    + (motivo ? `<p>${esc(motivo)}</p>` : '');
  envios.push([destinatarios(env, [...FIJAS, r.nutricionista_id]), correo(tipo, r, n, cambios, pareja)]);
  if (tipo === 'cambiada' && antes && antes.nutricionista_id !== r.nutricionista_id) {
    const aviso = `<p>Esta cita pasó a ${esc(n?.nombre ?? r.nutricionista_id)}. Ya no está en tu agenda.</p>`;
    envios.push([destinatarios(env, [antes.nutricionista_id]), correo('reasignada', r, n, aviso)]);
  }
  for (const [to, c] of envios) {
    if (!to.length) continue;
    try {
      await deps.sendEmail({ from: remitente(env), to, ...c });
    } catch (e) {
      console.error('aviso-equipo', e);
    }
  }
}

// Avisos de suscripciones (spec 2026-10-27): solo a las fijas, no hay nutricionista de cita.
// El respaldo diario de cobros avisa solo a quienes lo revisan (Alejandro, 13-nov-2026: Joaquín y él).
// AVISOS_RESPALDO es un secreto con los correos separados por comas (el repo es público).
export async function avisarRespaldo(deps, env, c) {
  const to = String(env.AVISOS_RESPALDO ?? '').split(',').map((e) => e.trim()).filter((e) => CORREO.test(e));
  if (!to.length) {
    console.warn('AVISOS_RESPALDO sin correos: el aviso del respaldo no se envía');
    return;
  }
  try {
    await deps.sendEmail({ from: remitente(env), to, ...c });
  } catch (e) {
    console.error('aviso del respaldo', e);
  }
}

// Devuelve true si el correo salió (nunca lanza).
export async function avisarFijas(deps, env, c) {
  const to = destinatarios(env, FIJAS);
  if (!to.length) return false;
  try {
    return Boolean(await deps.sendEmail({ from: remitente(env), to, ...c }));
  } catch (e) {
    console.error('aviso-equipo suscripción', e);
    return false;
  }
}
