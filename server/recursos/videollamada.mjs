// ─── Videollamadas: correos y recordatorios (25-dic-2026) ──
// Interruptor propio, APAGADO por defecto (variable CORREOS_VIDEOLLAMADA):
//   sin valor / otro → no se envía nada; 'simulado' → se arma y se da a deps.simulador;
//   'encendido' → Resend.
// El evento del calendario lo maneja server/handlers/videollamada.mjs (apagado sin su variable).
import { REMITENTE, RESPONDER_A, SITIO, claveDeEnvio } from './correos.mjs';
import { ENLACE_DE_CAPTURA } from './llamada.mjs';
import { primerNombre } from '../../src/data/plan-dos-dias.js';
import { AGENDA, cuandoLegible, TAREA_PREVIA } from '../../src/data/videollamada.js';
import { marcarEnlaces } from '../../src/data/medicion-funnel.js';
import { enlaceGoogleCalendar } from '../reservas/ics.mjs';

export function modoVideollamada(env = {}) {
  if (env.CORREOS_VIDEOLLAMADA === 'encendido') return 'real';
  if (env.CORREOS_VIDEOLLAMADA === 'simulado') return 'simulado';
  return 'apagado';
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Se gestiona con el enlace de sus 2 días: es el mismo secreto que ya abre /mis-2-dias/.
export const enlaceGestion = (enlace, sitio = SITIO) => `${sitio}/videollamada/?e=${encodeURIComponent(enlace)}`;

// Correo con tablas y estilos en cada etiqueta (se lee igual sin <style> y en modo oscuro).
function envolver(titulo, cuerpo) {
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${esc(titulo)}</title></head>
<body style="margin:0;padding:0;background:#FBF9F4;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FBF9F4;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFFFFF;border:1px solid #E7E0D0;border-radius:16px;">
<tr><td style="padding:28px 24px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#20294D;">${cuerpo}</td></tr>
</table></td></tr></table></body></html>`;
}
const p = (t) => `<p style="margin:0 0 14px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#20294D;">${t}</p>`;
const boton = (href, t) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 18px;"><tr><td style="background:#20294D;border-radius:999px;"><a href="${esc(href)}" style="display:inline-block;padding:13px 22px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;color:#FFFFFF;text-decoration:none;">${esc(t)}</a></td></tr></table>`;
// «Cambiar horario» y «Cancelar»: dos botones del mismo ancho y alto, «Cambiar horario» en el amarillo de los botones de
// la marca.
// Apilados: lado a lado no caben a 360 px sin partir «Cambiar horario». Cada uno abre lo suyo en la página; ninguno
// cancela por sí solo (los filtros de correo abren los enlaces): «Cancelar» lleva a la pantalla que pide confirmar.
const botonAncho = (href, t, fondo, tinta, borde) => `<tr><td style="padding:0 0 10px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" bgcolor="${fondo}" style="background:${fondo};border:2px solid ${borde};border-radius:999px;"><a href="${esc(href)}" style="display:block;padding:12px 16px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;line-height:20px;color:${tinta};text-decoration:none;text-align:center;">${esc(t)}</a></td></tr></table></td></tr>`;
const cambiarOCancelar = (gestion) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 8px;">`
  + botonAncho(`${gestion}&accion=cambiar`, 'Cambiar horario', '#FFCC4D', '#0D1020', '#FFCC4D')
  + botonAncho(`${gestion}&accion=cancelar`, 'Cancelar', '#FFFFFF', '#20294D', '#20294D') + '</table>';
const enlace = (href, t) => `<a href="${esc(href)}" style="color:#20294D;text-decoration:underline;">${esc(t)}</a>`;

// tipo: 'confirmacion' | 'cambio' | 'recordatorio' | 'cancelacion'
export function armarCorreoVideollamada(tipo, { nombre, inicio, fin, enlace: e, enlaceMeet = '' }, sitio = SITIO) {
  const quien = primerNombre(nombre) || '';
  const hola = `Hola${quien ? `, ${esc(quien)}` : ''}:`;
  const cuando = cuandoLegible(inicio);
  const gestion = enlaceGestion(e, sitio);
  // «Unirme a la videollamada»: botón azul justo debajo de la fecha, del mismo ancho que «Cambiar horario» y «Cancelar»
  // Sin enlace de Meet no hay botón.
  const meet = enlaceMeet
    ? p('Entra desde aquí a la hora de la videollamada:')
      + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 8px;">${botonAncho(enlaceMeet, 'Unirme a la videollamada', '#20294D', '#FFFFFF', '#20294D')}</table>`
    : p('Te enviaremos el enlace para entrar antes de la videollamada.'); // mientras no haya enlace fijo
  const calendario = enlaceGoogleCalendar({ titulo: 'Videollamada con AJL Nutrición', inicioUtc: inicio, finUtc: fin,
    ubicacion: enlaceMeet || 'Videollamada', descripcion: `Para cambiarla o cancelarla: ${gestion}` });
  const tarea = `${p('<b>Antes de conversar</b> (te toma 5 minutos):')}<ul style="margin:0 0 14px;padding-left:20px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#20294D;">${TAREA_PREVIA.map((t) => `<li style="margin:0 0 6px;">${esc(t)}</li>`).join('')}</ul>`
    + p(`Y si quieres ver cómo les fue a otras personas: ${enlace(`${sitio}/testimonios/`, 'sus historias')}.`);

  // F73. Enlace de texto discreto, no botón, debajo de los datos de la cita: /reservar/ es la página de planes que abre
  // «Mira nuestros planes» de la portada.
  const planes = `<p style="margin:0 0 14px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#5A5F73;">${enlace(`${sitio}/reservar/`, 'Si quieres, mira nuestros planes y sus precios')}</p>`;

  const textos = {
    confirmacion: {
      asunto: `Tu videollamada: ${cuando}`,
      cuerpo: p(hola) + p(`Tu videollamada de ${AGENDA.duracionMin} minutos con Alejandro Loayza quedó para el <b>${esc(cuando)}</b> (hora de Lima).`)
        + meet + planes + tarea + cambiarOCancelar(gestion) + p(enlace(calendario, 'Agregar a mi calendario')),
    },
    cambio: {
      asunto: `Cambiamos tu videollamada: ${cuando}`,
      cuerpo: p(hola) + p(`Tu videollamada ahora es el <b>${esc(cuando)}</b> (hora de Lima).`) + meet
        + cambiarOCancelar(gestion) + p(enlace(calendario, 'Agregar a mi calendario')),
    },
    recordatorio: {
      asunto: `Hoy conversamos: ${cuando}`,
      cuerpo: p(hola) + p(`Te recordamos tu videollamada con Alejandro el <b>${esc(cuando)}</b> (hora de Lima).`) + meet + tarea
        + cambiarOCancelar(gestion),
    },
    cancelacion: {
      asunto: 'Cancelaste tu videollamada',
      cuerpo: p(hola) + p(`Cancelaste tu videollamada del ${esc(cuando)}. Si quieres elegir otro horario, entra aquí:`)
        + boton(gestion, 'Elegir otro horario'),
    },
  }[tipo];
  if (!textos) return null;
  return { asunto: textos.asunto, html: marcarEnlaces(envolver(textos.asunto, textos.cuerpo), `vl-${tipo}`, sitio) };
}

// Aviso interno de cada videollamada agendada, cambiada o cancelada. Le llega a UNA sola persona. El destinatario sale del secreto
// AVISO_VIDEOLLAMADA_PARA, nunca del formulario ni del repositorio, que es público. Sin la variable no sale nada; si
// trae más de una dirección (o una que no es correo), tampoco: queda un aviso en el registro, sin las direcciones.
// Va aparte de CORREOS_VIDEOLLAMADA (los correos a la persona). Nunca lleva peso, talla ni otro dato de salud.
const AVISOS = { confirmacion: 'agendada', cambio: 'cambiada', cancelacion: 'cancelada' };
const CORREO_RE = /^[^\s@<>,;"']+@[^\s@<>,;"']+\.[^\s@<>,;"']+$/;
export function destinatarioUnico(valor) {
  const partes = String(valor ?? '').split(/[,;\s]+/).filter(Boolean);
  if (!partes.length) return { para: null, motivo: 'sin destinatario' };
  if (partes.length > 1) return { para: null, motivo: `trae ${partes.length} direcciones y debe ser una sola` };
  return CORREO_RE.test(partes[0]) ? { para: partes[0], motivo: null } : { para: null, motivo: 'no es una dirección de correo' };
}
// 28-dic-2026: lleva también el enlace de Meet, para poder atenderla ahí mismo. Al cancelar no se pone.
export async function avisarEquipo(tipo, { id, nombre, whatsapp, inicio, enlaceMeet = '' }, sitio, env, deps) {
  if (!env.AVISO_VIDEOLLAMADA_PARA || !AVISOS[tipo]) return false;
  const { para, motivo } = destinatarioUnico(env.AVISO_VIDEOLLAMADA_PARA);
  if (!para) { console.warn(`Aviso de videollamada: no se envía; AVISO_VIDEOLLAMADA_PARA ${motivo}.`); return false; }
  const numero = String(whatsapp || '').replace(/\D/g, '');
  const asunto = `Videollamada ${AVISOS[tipo]}: ${String(nombre || 'sin nombre').replace(/[\r\n]+/g, ' ')}, ${cuandoLegible(inicio)}`;
  const html = envolver(asunto, p(`Videollamada <b>${AVISOS[tipo]}</b>.`)
    + p(`Nombre: ${esc(nombre || 'sin nombre')}<br>Día y hora: ${esc(cuandoLegible(inicio))} (Lima)<br>WhatsApp: ${numero ? enlace(`https://wa.me/${numero}`, `+${numero}`) : 'no lo dejó'}`
      + (enlaceMeet && tipo !== 'cancelacion' ? `<br>Videollamada: ${enlace(enlaceMeet, enlaceMeet)}` : ''))
    + boton(`${sitio}/panel/leads/`, 'Abrir el Panel de leads'));
  return Boolean(await deps.sendEmail?.({ from: REMITENTE, to: para, subject: asunto, html, idempotencyKey: claveDeEnvio(sitio, `videollamada-equipo-${id}-${tipo}-${inicio}`) }));
}

// Envía (o simula) un correo de una videollamada. Devuelve true si salió o se simuló.
export async function enviarVideollamada(tipo, v, env, deps) {
  const modo = modoVideollamada(env);
  if (modo === 'apagado' || !v.email || !v.enlace) return false;
  const correo = armarCorreoVideollamada(tipo, { ...v, enlaceMeet: v.enlaceMeet || env.VIDEOLLAMADA_ENLACE || '' }, deps.sitio || SITIO);
  if (!correo) return false;
  if (modo === 'simulado') { deps.simulador?.({ tipo, para: v.email, de: REMITENTE, ...correo }); return true; }
  return Boolean(await deps.sendEmail?.({
    from: REMITENTE, replyTo: RESPONDER_A, to: v.email, subject: correo.asunto, html: correo.html,
    idempotencyKey: claveDeEnvio(deps.sitio || SITIO, v.clave || `videollamada-${v.id}-${tipo}-${v.inicio}`),
  }));
}

// Tarea cada 15 minutos: recordatorio a las que empiezan pronto. Marca antes de enviar (nunca dos).
// Ninguna baja frena estos correos: son de una cita que la persona pidió.
export async function procesarRecordatorios(db, env, deps) {
  const res = { modo: modoVideollamada(env), recordatorios: 0 };
  if (res.modo === 'apagado') return res;
  const ahora = deps.ahora();
  const limite = new Date(ahora.getTime() + AGENDA.recordatorioMinAntes * 60000).toISOString();
  const filas = (await db.prepare(
    `SELECT v.id, v.inicio_utc AS inicio, v.fin_utc AS fin, v.enlace_meet AS enlaceMeet, c.nombre, i.valor AS email,
       ${ENLACE_DE_CAPTURA} AS enlace
     FROM videollamadas v JOIN capturas c ON c.id = v.captura_id JOIN lead_identificadores i ON i.id = c.correo_id
     WHERE v.estado = 'agendada' AND v.recordatorio_enviado_en IS NULL AND v.inicio_utc > ?1 AND v.inicio_utc <= ?2`,
  ).bind(ahora.toISOString(), limite).all()).results || [];
  for (const v of filas) {
    const marcada = await db.prepare('UPDATE videollamadas SET recordatorio_enviado_en = ?1 WHERE id = ?2 AND recordatorio_enviado_en IS NULL')
      .bind(ahora.toISOString(), v.id).run();
    if (!marcada.meta?.changes) continue;
    if (await enviarVideollamada('recordatorio', v, env, deps)) res.recordatorios++;
    else await db.prepare('UPDATE videollamadas SET recordatorio_enviado_en = NULL WHERE id = ?1').bind(v.id).run();
  }
  // Red de seguridad (26-dic-2026): la confirmación que no salió al agendar (p. ej. Resend al límite) sale aquí.
  // Solo las agendadas en las últimas 24 h, con al menos 10 min de agendadas y aún por venir; la clave es la misma
  // del envío al agendar, así que si aquel sí llegó, Resend no lo repite.
  const pendientes = (await db.prepare(
    `SELECT v.id, v.inicio_utc AS inicio, v.fin_utc AS fin, v.enlace_meet AS enlaceMeet, c.nombre, i.valor AS email,
       ${ENLACE_DE_CAPTURA} AS enlace
     FROM videollamadas v JOIN capturas c ON c.id = v.captura_id JOIN lead_identificadores i ON i.id = c.correo_id
     WHERE v.estado = 'agendada' AND v.confirmacion_enviada_en IS NULL AND v.inicio_utc > ?1
       AND v.creado_en <= ?2 AND v.creado_en >= ?3 LIMIT 10`,
  ).bind(ahora.toISOString(), new Date(ahora.getTime() - 10 * 60000).toISOString(), new Date(ahora.getTime() - 24 * 3600e3).toISOString()).all()).results || [];
  res.confirmaciones = 0;
  for (const v of pendientes) {
    if (!(await enviarVideollamada('confirmacion', v, env, deps))) continue;
    await db.prepare('UPDATE videollamadas SET confirmacion_enviada_en = ?1 WHERE id = ?2 AND confirmacion_enviada_en IS NULL').bind(ahora.toISOString(), v.id).run();
    res.confirmaciones++;
  }
  return res;
}
