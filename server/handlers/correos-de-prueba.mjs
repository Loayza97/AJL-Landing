// ─── Juego de correos de prueba · /api/recursos/correos-de-prueba (26-dic-2026) ─────────────────────────────
// Solo en una vista previa (<rama>.ajl-landing.pages.dev) y solo con el token CORREOS_DE_PRUEBA_TOKEN (secreto de la
// vista previa; sin él, 404). Arma TODOS los correos del recurso con el código real, sobre un registro de prueba propio
// (correo @example.com y WhatsApp que no son de nadie), sin enviar nada en el camino: los correos quedan capturados.
// Después, «enviar» los manda a UNA sola dirección: la de la persona que se indica (`persona` es el número de su ficha; su correo se lee en la base, nunca
// viaja en la petición), con «[Prueba i de N]» en el asunto. Ni el aviso interno de la videollamada va a su destinatario.
// Nunca crea eventos en Google Calendar (no recibe calendario) y el enlace de Meet es de ejemplo, inválido a propósito.
//   POST { token, accion: 'preparar' }                → { leadId, capturaId, enlace, correos: [{ tipo, asunto, html, headers }] }
//   POST { token, accion: 'enviar', persona, correos, desde?, total?, pausaMs? } → { enviados: [{ i, asunto, ok }] }
//   (se corta en el primer fallo; desde y total sirven para mandar solo lo que faltó sin cambiar la numeración)
import { json, readJson } from '../http.mjs';
import { sha256Hex } from '../tokens.mjs';
import { mismoToken } from './reservas.mjs';
import { handlePlanDosDias } from './plan-dos-dias.mjs';
import { handleVideollamada } from './videollamada.mjs';
import { procesarCorreos, detener, sitioDeCorreo, SITIO, REMITENTE, RESPONDER_A } from '../recursos/correos.mjs';
import { procesarRecordatorios, armarCorreoVideollamada } from '../recursos/videollamada.mjs';

export const MEET_EJEMPLO = 'https://meet.google.com/ejemplo-de-prueba';
export const CORREO_PRUEBA = (marca) => `prueba-correos-${marca}@example.com`;
const no = (status, error) => json(status, { ok: false, error });

export async function handleCorreosDePrueba(request, env, deps) {
  const sitio = sitioDeCorreo(request);
  if (sitio === SITIO || !env.CORREOS_DE_PRUEBA_TOKEN) return no(404, 'No encontrado');   // nunca en producción
  if (request.method !== 'POST') return no(405, 'Método no permitido');
  const d = await readJson(request);
  if (!(await mismoToken(String(d.token || ''), env.CORREOS_DE_PRUEBA_TOKEN))) return no(401, 'No autorizado');
  if (d.accion === 'preparar') return json(200, { ok: true, ...(await preparar(request, env, deps, sitio)) });
  if (d.accion === 'enviar') return enviar(d, env, deps);
  return no(400, 'Acción no reconocida');
}

async function preparar(request, env, deps, sitio) {
  const db = deps.db;
  const ahora0 = deps.ahora();
  let reloj = ahora0;
  const capturados = [];
  const envSim = { ...env, CORREOS_RECURSOS: 'simulado', CORREOS_VIDEOLLAMADA: 'simulado', AVISO_VIDEOLLAMADA_PARA: 'aviso@example.com',
    VIDEOLLAMADA_ENLACE: MEET_EJEMPLO, VIDEOLLAMADA_CALENDARIO: '' };
  // Nada sale: lo simulado y lo que iría por Resend (el aviso interno de la videollamada) se capturan.
  const dd = { db, ahora: () => reloj, simulador: (c) => capturados.push(c), sendEmail: async (c) => { capturados.push({ tipo: 'equipo', asunto: c.subject, ...c }); return true; } };
  const origen = new URL(request.url).origin;
  const post = (ruta, c) => new Request(`${origen}${ruta}`, { method: 'POST', headers: { 'Content-Type': 'text/plain', 'User-Agent': 'prueba-de-correos' }, body: JSON.stringify(c) });
  const p2 = async (c) => (await handlePlanDosDias(post('/api/plan-2-dias', c), envSim, dd)).json();
  const vl = async (c) => (await handleVideollamada(post('/api/videollamada', c), envSim, dd)).json();

  const marca = `${ahora0.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const email = CORREO_PRUEBA(marca);
  let whatsapp;
  do { whatsapp = `9${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`; }
  while (await db.prepare("SELECT 1 FROM lead_identificadores WHERE tipo = 'whatsapp' AND substr(valor, -9) = ?1").bind(whatsapp).first());
  const base = { visita: `v${marca}`.slice(0, 16), o: 'prueba-de-correos' };
  const { clave } = await p2({ accion: 'paso', ...base, paso: 'email', nombre: 'Ana Prueba', consentimiento: true, valor: email });
  await p2({ accion: 'paso', ...base, clave, paso: 'whatsapp', valor: whatsapp, codigo: 'PE' });
  await p2({ accion: 'paso', ...base, clave, paso: 'reto', valor: 'calle' });
  const captura = await db.prepare('SELECT id, lead_id FROM capturas WHERE clave = ?1').bind(await sha256Hex(String(clave))).first();
  // Sin captura no se sigue: procesarCorreos sin `capturaId` recorre a todas las personas.
  if (!captura?.id) throw new Error('No se creó el registro de prueba');
  // −1 «Te falta un paso»: a las 3 h de quedarse a medias.
  reloj = new Date(ahora0.getTime() + 3 * 3600e3);
  await procesarCorreos(db, envSim, { ...dd, sitio }, { capturaId: captura.id });
  reloj = ahora0;
  const { enlace } = await p2({ accion: 'calcular', clave, sexo: 'mujer', peso: '75', talla: '160', nacimiento: '1991-05-10', actividad: 'sentado' });
  await p2({ accion: 'reenviar', email });
  const horas = (await (await handleVideollamada(new Request(`${origen}/api/videollamada?e=${enlace}`), envSim, dd)).json()).dias;
  const libres = horas.flatMap((x) => x.horas);
  await vl({ accion: 'agendar', e: enlace, inicio: libres[0].inicio });
  await vl({ accion: 'cambiar', e: enlace, inicio: libres[1].inicio });
  const v = await db.prepare("SELECT id, inicio_utc, fin_utc FROM videollamadas WHERE captura_id = ?1 AND estado = 'agendada'").bind(captura.id).first();
  reloj = new Date(Date.parse(v.inicio_utc) - 60 * 60e3);
  await procesarRecordatorios(db, envSim, { ...dd, sitio });      // deja marcado el recordatorio: la tarea programada no lo repite
  reloj = ahora0;
  const cancelacion = { tipo: 'cancelacion', ...armarCorreoVideollamada('cancelacion', { nombre: 'Ana Prueba', inicio: v.inicio_utc, fin: v.fin_utc, enlace }, sitio) };
  // Días 1 a 7: el reloj avanza de 6 en 6 horas hasta que salgan los siete.
  for (let h = 6; h <= 10 * 24 && capturados.filter((c) => c.n >= 1).length < 7; h += 6) {
    reloj = new Date(ahora0.getTime() + h * 3600e3);
    await procesarCorreos(db, envSim, { ...dd, sitio }, { capturaId: captura.id });
  }
  reloj = ahora0;
  await detener(db, captura.lead_id, 'baja', ahora0); // la serie no sigue sola

  const de = (f) => capturados.find(f);
  const orden = [
    de((c) => c.n === -1), de((c) => c.n === 0), de((c) => c.tipo === 'reenvio'),
    de((c) => c.tipo === 'confirmacion'), de((c) => c.tipo === 'equipo'), de((c) => c.tipo === 'cambio'),
    de((c) => c.tipo === 'recordatorio'), cancelacion,
    ...[1, 2, 3, 4, 5, 6, 7].map((n) => de((c) => c.n === n)),
  ];
  const faltan = orden.map((c, i) => (c ? null : i + 1)).filter(Boolean);
  if (faltan.length) throw new Error(`Faltan correos en las posiciones ${faltan.join(', ')}`);
  return {
    leadId: captura.lead_id, capturaId: captura.id, enlace, videollamadaId: v.id, email,
    correos: orden.map((c) => ({ tipo: c.tipo || `n${c.n}`, asunto: c.asunto, html: c.html, headers: c.headers || null })),
  };
}

async function enviar(d, env, deps) {
  const id = Number(d.persona);
  // El correo de esa ficha. No sale a una ficha borrada ni a un correo escrito en la pasada de un menor.
  const p = Number.isInteger(id) ? await deps.db.prepare(
    `SELECT i.valor AS email FROM leads l JOIN lead_identificadores i ON i.lead_id = l.id AND i.tipo = 'correo'
     WHERE l.id = ?1 AND l.anonimizado_en IS NULL AND i.valor NOT LIKE 'borrado-%'
       AND NOT EXISTS (SELECT 1 FROM capturas c WHERE c.correo_id = i.id AND c.menor = 1)
     ORDER BY i.id DESC LIMIT 1`,
  ).bind(id).first() : null;
  if (!p?.email) return no(404, 'Persona sin correo');
  const correos = Array.isArray(d.correos) ? d.correos : [];
  if (!correos.length || correos.length > 20) return no(400, 'Lista de correos vacía o demasiado larga');
  const desde = Math.max(1, Number(d.desde) || 1);
  const total = Math.max(correos.length + desde - 1, Number(d.total) || 0);
  const pausa = Math.min(Math.max(Number(d.pausaMs) || 0, 0), 2000);
  const enviados = [];
  for (const [k, c] of correos.entries()) {
    if (k && pausa) await new Promise((r) => setTimeout(r, pausa));
    const i = desde + k;
    const asunto = `[Prueba ${i} de ${total}] ${String(c.asunto || '').replace(/[\r\n]+/g, ' ')}`;
    let ok = false;
    try {
      ok = Boolean(await deps.sendEmail({ from: REMITENTE, replyTo: RESPONDER_A, to: p.email, subject: asunto, html: String(c.html || ''),
        headers: c.headers || undefined, idempotencyKey: `prueba-${d.lote || 'x'}-${i}` }));
    } catch { ok = false; }
    enviados.push({ i, asunto, ok });
    if (!ok) break;                                                  // se corta: no se reintenta el resto
  }
  return json(200, { ok: enviados.every((x) => x.ok) && enviados.length === correos.length, enviados });
}
