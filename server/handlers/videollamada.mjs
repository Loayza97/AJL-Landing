// ─── Agenda de videollamadas · /api/videollamada (25-dic-2026) ──
// Para quien llega desde «Quiero mi plan» o directo. Sin cobro.
// La persona se identifica con el enlace de sus 2 días (`e`): ya tenemos su nombre y correo.
//
// GET  ?e=<enlace>                         su nombre, su videollamada (si tiene) y los horarios libres.
// POST { accion: 'agendar', e, inicio, clave?, camino? }  toma un horario.
// POST { accion: 'cambiar', e, inicio }    mueve su videollamada a otro horario libre.
// POST { accion: 'cancelar', e }           la cancela y libera el horario.
// POST { accion: 'registrar', nombre, email, whatsapp, codigo, edad, r, visita?, o? }
//      quien llega directo (sin enlace): sus datos y las 4 preguntas. Responde su enlace y su camino;
//      a un menor no se le guarda nada y no agenda.
// POST { accion: 'paso', paso: 'vio' | 'video', visita, desde }  medición (formulario, agendó y canceló
//      los anota el servidor). Responde 204 aunque no anote.
//
// Reglas (src/data/videollamada.js): solo las próximas 72 h, horas fijas por día, tope de 2 por día y 10 por semana,
// media hora de descanso entre videollamadas (28-dic-2026), una videollamada
// pendiente por persona (también si llenó dos formularios). La base impide que dos personas tomen el mismo horario.
// Correos: interruptor CORREOS_VIDEOLLAMADA, apagado. Calendario: deps.calendario (server/recursos/
// calendario-videollamada.mjs), ninguno hoy: con uno, crea, mueve y borra el evento y no ofrece horas ocupadas.
import { json, empty, readJson } from '../http.mjs';
import { randomToken, sha256Hex } from '../tokens.mjs';
import { primerNombre } from '../../src/data/plan-dos-dias.js';
import { AGENDA, horariosLibres, cuandoLegible, diaLima, horaLima, fechaLarga, rangoDia, rangoSemana } from '../../src/data/videollamada.js';
import { esPrueba } from '../rastreo/topes.mjs';
import { enviarVideollamada, avisarEquipo } from '../recursos/videollamada.mjs';
import { PREGUNTAS, opcionValida, yaLoIntento, caminoDe } from '../../src/data/precalificacion.js';
import { AVISO_LLAMADA, VERSION_LLAMADA, AVISO_AGENDA, VERSION_AGENDA, edadDe } from '../../src/data/llamada.js';
import { sitioDeCorreo } from '../recursos/correos.mjs';
import { contactoDe, capturaDelEnlace, crearCapturaDirecta, anotarPaso, ENLACE_DE_CAPTURA } from '../recursos/llamada.mjs';
import { PERSONA, aceptar } from '../recursos/leads.mjs';
import { diaUtc, reservarCupo, visitaValida, TOPE_REGISTROS } from '../rastreo/topes.mjs';
import { origenValido } from '../../src/data/origen.js';

const bad = (status, error, extra = {}) => json(status, { ok: false, error, ...extra });
const CLAVE_RE = /^[A-Za-z0-9_-]{20,80}$/;
const CAMINOS = ['planes', 'videollamada'];

// Su videollamada: la de la captura del enlace que presenta. La de otra captura de la misma persona no se muestra.
const pendienteDe = (db, capturaId, ahoraIso) => db.prepare(
  "SELECT * FROM videollamadas WHERE captura_id = ?1 AND estado = 'agendada' AND fin_utc > ?2 ORDER BY inicio_utc LIMIT 1",
).bind(capturaId, ahoraIso).first();

async function tomadas(db, ahora) {
  // Las de esta semana y la siguiente bastan para el tope y para los horarios de las próximas 72 h.
  const desde = new Date(ahora.getTime() - 8 * 86400000).toISOString();
  const r = await db.prepare("SELECT inicio_utc FROM videollamadas WHERE estado = 'agendada' AND inicio_utc >= ?1").bind(desde).all();
  return (r.results || []).map((x) => x.inicio_utc);
}

// Horarios agrupados por día, listos para pintar.
function porDia(horarios) {
  const dias = [];
  for (const h of horarios) {
    const dia = diaLima(h.inicio);
    let d = dias.find((x) => x.dia === dia);
    if (!d) { d = { dia, nombre: fechaLarga(h.inicio), horas: [] }; dias.push(d); }
    d.horas.push({ inicio: h.inicio, hora: horaLima(h.inicio) });
  }
  return dias;
}

const vista = (v) => (v ? { inicio: v.inicio_utc, fin: v.fin_utc, cuando: cuandoLegible(v.inicio_utc) } : null);

// Horas ocupadas en el calendario (si hay calendario). Si el calendario no responde, no
// se ofrece ninguna hora: mejor mandar a WhatsApp que ofrecer una hora ocupada.
async function ocupadosDe(deps, ahora) {
  if (!deps.calendario) return [];
  const hasta = new Date(ahora.getTime() + (AGENDA.horizonteHoras + 1) * 3600000).toISOString();
  return deps.calendario.ocupados(ahora.toISOString(), hasta);
}

// Lo libre de verdad: sin las tomadas, sin las del calendario, con el tope y la ventana.
// `propio`: el evento de su videollamada (al cambiarla, su propio horario no cuenta como ocupado).
async function libresPara(deps, ahora, { excepto = null, propio = null } = {}) {
  let ocupados;
  try { ocupados = await ocupadosDe(deps, ahora); } catch (e) {
    console.error('Calendario de videollamadas', e);
    return { horarios: [], motivo: 'calendario' };
  }
  if (propio) ocupados = ocupados.filter((o) => !(o.desde === propio.desde && o.hasta === propio.hasta));
  return horariosLibres({ ahora, tomadas: await tomadas(deps.db, ahora), ocupados, exceptoInicio: excepto });
}

async function libres(deps, ahora, opciones = {}) {
  const r = await libresPara(deps, ahora, opciones);
  return { dias: porDia(r.horarios), motivo: r.motivo };
}
const propioDe = (v) => (v ? { desde: v.inicio_utc, hasta: v.fin_utc } : null);

// Descanso entre videollamadas (AGENDA.descansoMin, 28-dic-2026): [inicio − descanso, fin + descanso). La sentencia que
// agenda o cambia rechaza si otra agendada lo pisa (compara textos ISO en UTC, todos con el mismo formato toISOString).
function conDescanso(h) {
  const ms = (AGENDA.descansoMin ?? 0) * 60000;
  return [new Date(Date.parse(h.inicio) - ms).toISOString(), new Date(Date.parse(h.fin) + ms).toISOString()];
}

async function cargar(request, deps) {
  const e = new URL(request.url).searchParams.get('e');
  const p = await capturaDelEnlace(deps.db, e);
  const prueba = esPrueba(request);
  if (!p) return json(200, { ok: true, sinEnlace: true, prueba });
  const ahora = deps.ahora();
  const v = await pendienteDe(deps.db, p.id, ahora.toISOString());
  return json(200, { ok: true, nombre: primerNombre(p.nombre), edad: p.edad, menor: p.menor === 1, directo: p.desde === 'directo', prueba,
    duracion: AGENDA.duracionMin, videollamada: vista(v), ...(await libres(deps, ahora, { excepto: v?.inicio_utc, propio: propioDe(v) })) });
}

function horarioValido(inicio) {
  const t = Date.parse(inicio || '');
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

async function ocupado(deps, extra = {}) {
  return bad(409, 'Ese horario se acaba de ocupar. Elige otro.', { ocupado: true, ...(await libres(deps, deps.ahora(), extra)) });
}

// SQL: una videollamada por venir de la persona. Va tras PERSONA; `ahora` es el parámetro de la hora.
const PENDIENTE_DE_PERSONA = (ahora) => `estado = 'agendada' AND fin_utc > ${ahora} AND lead_id IN (SELECT id FROM persona)`;

// La respuesta si la persona ya tiene una pendiente; null si no. La de esta misma captura se muestra. La de otra (llenó el
// formulario dos veces, o comparte correo o WhatsApp con otra ficha) no: ni hora ni enlace.
async function yaTiene(db, capturaId, iso) {
  const v = await db.prepare(
    `${PERSONA(1)} SELECT * FROM videollamadas WHERE ${PENDIENTE_DE_PERSONA('?2')} ORDER BY captura_id = ?1 DESC, inicio_utc LIMIT 1`,
  ).bind(capturaId, iso).first();
  if (!v) return null;
  if (v.captura_id === capturaId) return bad(409, 'Ya tienes una videollamada agendada.', { videollamada: vista(v) });
  return bad(409, 'Con este correo o WhatsApp ya hay una videollamada agendada. ¿Quieres cambiarla o cancelarla?', { yaAgendada: true });
}

async function agendar(request, d, env, deps) {
  const db = deps.db;
  const ahora = deps.ahora();
  const p = await capturaDelEnlace(db, d.e);
  if (!p) return bad(404, 'No encontramos tu enlace.', { sinEnlace: true });
  if (p.menor === 1) return bad(403, 'Las videollamadas son para mayores de 18 años.');
  const iso = ahora.toISOString();
  const pendiente = await yaTiene(db, p.id, iso);
  if (pendiente) return pendiente;
  const inicio = horarioValido(d.inicio);
  if (!inicio) return bad(400, 'Elige un horario.');
  const { horarios } = await libresPara(deps, ahora);
  const h = horarios.find((x) => x.inicio === inicio);
  if (!h) return ocupado(deps);
  let v;
  try {
    // Todo lo que puede impedirla va en la misma sentencia que la guarda: que la persona no tenga otra pendiente, los
    // topes (2 por día, 10 por semana) y el descanso. Así dos pedidos a la vez no se cuelan, aunque los dos hayan visto
    // la hora libre.
    const [d0, d1] = rangoDia(h.inicio);
    const [s0, s1] = rangoSemana(h.inicio);
    const [a0, a1] = conDescanso(h);
    const precal = typeof d.clave === 'string' && CLAVE_RE.test(d.clave) ? await sha256Hex(d.clave) : null;
    v = await db.prepare(
      `${PERSONA(1)} INSERT INTO videollamadas (lead_id, captura_id, precal_id, camino, inicio_utc, fin_utc, prueba, creado_en, actualizado_en)
       SELECT c.lead_id, c.id, (SELECT q.id FROM recurso_precalificacion q WHERE q.clave = ?2 AND q.captura_id = c.id), ?3, ?4, ?5, c.prueba, ?6, ?6
       FROM capturas c WHERE c.id = ?1 AND COALESCE(c.menor, 0) = 0
         AND NOT EXISTS (SELECT 1 FROM videollamadas WHERE ${PENDIENTE_DE_PERSONA('?6')})
         AND (SELECT COUNT(*) FROM videollamadas WHERE estado = 'agendada' AND inicio_utc >= ?7 AND inicio_utc < ?8) < ?9
         AND (SELECT COUNT(*) FROM videollamadas WHERE estado = 'agendada' AND inicio_utc >= ?10 AND inicio_utc < ?11) < ?12
         AND NOT EXISTS (SELECT 1 FROM videollamadas WHERE estado = 'agendada' AND inicio_utc < ?14 AND fin_utc > ?13)
       RETURNING *`,
    ).bind(p.id, precal, CAMINOS.includes(d.camino) ? d.camino : null, h.inicio, h.fin, iso,
      d0, d1, AGENDA.topePorDia, s0, s1, AGENDA.topePorSemana, a0, a1).first();
  } catch (e) {
    if (!/UNIQUE/i.test(String(e?.message))) throw e; // otra persona lo tomó en el mismo instante
  }
  if (!v) return (await yaTiene(db, p.id, iso)) || ocupado(deps);
  // El evento en el calendario, con la persona como invitada (28-dic-2026). Si Google rechaza
  // solo la invitación, el evento se crea sin ella y la cita sigue. Si no se puede crear el evento, la
  // videollamada no queda: nadie se enteraría. Se borra la fila y se pide intentar de nuevo.
  if (deps.calendario) {
    try {
      const ev = await deps.calendario.crear({ id: v.id, inicio: v.inicio_utc, fin: v.fin_utc, nombre: primerNombre(p.nombre), email: p.email, prueba: v.prueba === 1 });
      v = await db.prepare('UPDATE videollamadas SET evento_id = ?1, enlace_meet = ?2 WHERE id = ?3 RETURNING *').bind(ev.eventoId, ev.meet, v.id).first();
    } catch (e) {
      console.error('Calendario: crear', e);
      await db.prepare('DELETE FROM videollamadas WHERE id = ?1').bind(v.id).run();
      return bad(503, 'No pudimos agendar tu videollamada. Inténtalo de nuevo en un momento.');
    }
  }
  // Lo que leyó bajo «Confirmar mi llamada», con su versión, una sola vez por captura (26-dic-2026).
  await aceptar(db, p.id, 'contacto_por_videollamada', { version: VERSION_AGENDA, texto: AVISO_AGENDA, iso });
  await avisar('confirmacion', v, p, d.e, env, deps, 'confirmacion_enviada_en');
  await avisarAlEquipo('confirmacion', v, p, request, env, deps);
  await anotarPaso(db, request, deps.ahora(), { visita: d.visita, paso: 'agendo', desde: p.desde });
  return json(200, { ok: true, videollamada: vista(v) });
}

async function cambiar(request, d, env, deps) {
  const db = deps.db;
  const ahora = deps.ahora();
  const p = await capturaDelEnlace(db, d.e);
  if (!p) return bad(404, 'No encontramos tu enlace.', { sinEnlace: true });
  const v = await pendienteDe(db, p.id, ahora.toISOString());
  if (!v) return bad(404, 'No tienes una videollamada agendada.');
  const inicio = horarioValido(d.inicio);
  if (!inicio) return bad(400, 'Elige un horario.');
  if (inicio === v.inicio_utc) return json(200, { ok: true, videollamada: vista(v) });
  const { horarios } = await libresPara(deps, ahora, { excepto: v.inicio_utc, propio: propioDe(v) });
  const h = horarios.find((x) => x.inicio === inicio);
  if (!h) return ocupado(deps, { excepto: v.inicio_utc, propio: propioDe(v) });
  try {
    // Un cambio no cuenta doble: al contar los topes del día y la semana nuevos no se cuenta a sí misma.
    const [d0, d1] = rangoDia(h.inicio);
    const [s0, s1] = rangoSemana(h.inicio);
    const [a0, a1] = conDescanso(h);
    const r = await db.prepare(
      `UPDATE videollamadas SET inicio_utc = ?1, fin_utc = ?2, veces_cambiada = veces_cambiada + 1,
         recordatorio_enviado_en = NULL, actualizado_en = ?3 WHERE id = ?4
         AND (SELECT COUNT(*) FROM videollamadas WHERE estado = 'agendada' AND id <> ?4 AND inicio_utc >= ?5 AND inicio_utc < ?6) < ?7
         AND (SELECT COUNT(*) FROM videollamadas WHERE estado = 'agendada' AND id <> ?4 AND inicio_utc >= ?8 AND inicio_utc < ?9) < ?10
         AND NOT EXISTS (SELECT 1 FROM videollamadas WHERE estado = 'agendada' AND id <> ?4 AND inicio_utc < ?12 AND fin_utc > ?11)`,
    ).bind(h.inicio, h.fin, ahora.toISOString(), v.id, d0, d1, AGENDA.topePorDia, s0, s1, AGENDA.topePorSemana, a0, a1).run();
    if (!r.meta?.changes) return ocupado(deps, { excepto: v.inicio_utc, propio: propioDe(v) });
  } catch (e) {
    if (/UNIQUE/i.test(String(e?.message))) return ocupado(deps, { excepto: v.inicio_utc, propio: propioDe(v) });
    throw e;
  }
  // Se mueve el evento. Si el calendario falla, se deja como estaba: la persona y el equipo siguen viendo lo mismo.
  if (deps.calendario && v.evento_id) {
    try {
      await deps.calendario.mover(v.evento_id, { inicio: h.inicio, fin: h.fin });
    } catch (e) {
      console.error('Calendario: mover', e);
      await db.prepare(
        `UPDATE videollamadas SET inicio_utc = ?1, fin_utc = ?2, veces_cambiada = veces_cambiada - 1,
           recordatorio_enviado_en = ?3, actualizado_en = ?4 WHERE id = ?5`,
      ).bind(v.inicio_utc, v.fin_utc, v.recordatorio_enviado_en, ahora.toISOString(), v.id).run();
      return bad(503, 'No pudimos cambiar tu horario. Inténtalo de nuevo en un momento.');
    }
  }
  const nueva = await pendienteDe(db, p.id, ahora.toISOString());
  await avisar('cambio', nueva, p, d.e, env, deps);
  await avisarAlEquipo('cambio', nueva, p, request, env, deps);
  return json(200, { ok: true, videollamada: vista(nueva) });
}

async function cancelar(request, d, env, deps) {
  const db = deps.db;
  const ahora = deps.ahora();
  const p = await capturaDelEnlace(db, d.e);
  if (!p) return bad(404, 'No encontramos tu enlace.', { sinEnlace: true });
  const v = await pendienteDe(db, p.id, ahora.toISOString());
  if (!v) return json(200, { ok: true, videollamada: null, ...(await libres(deps, ahora)) });
  await db.prepare("UPDATE videollamadas SET estado = 'cancelada', cancelada_en = ?1, actualizado_en = ?1 WHERE id = ?2")
    .bind(ahora.toISOString(), v.id).run();
  // La persona canceló: eso vale aunque el calendario falle. Si falla, queda marcada para borrarla a mano.
  if (deps.calendario && v.evento_id) {
    try { await deps.calendario.borrar(v.evento_id); } catch (e) {
      console.error('Calendario: borrar', e);
      await db.prepare('UPDATE videollamadas SET calendario_pendiente = 1 WHERE id = ?1').bind(v.id).run();
    }
  }
  await avisar('cancelacion', v, p, d.e, env, deps);
  await avisarAlEquipo('cancelacion', v, p, request, env, deps);
  await anotarPaso(db, request, ahora, { visita: d.visita, paso: 'cancelo', desde: p.desde });
  return json(200, { ok: true, videollamada: null, ...(await libres(deps, ahora)) });
}

// ─── Quien llega directo: sus datos y las 4 preguntas de «Quiero mi plan» ───
// Según sus respuestas sigue a la agenda o a su camino en «Quiero mi plan».
// Un menor no agenda y no se guarda nada suyo.
async function registrar(request, d, deps) {
  const db = deps.db;
  const ahora = deps.ahora();
  if (typeof d.trampa === 'string' && d.trampa.trim()) return json(200, { ok: true, menor: false, camino: null });
  const { datos, error } = contactoDe(d);
  if (error) return bad(400, error);
  const edad = edadDe(d.edad);
  if (edad == null) return bad(400, 'Escribe tu edad en años.');
  const r = {};
  for (const p of PREGUNTAS) {
    const v = d.r?.[p.id];
    if (p.id === 'como_le_fue' && !yaLoIntento(r)) continue;
    if (!opcionValida(p.id, v)) return bad(400, 'Responde todas las preguntas.', { falta: p.id });
    r[p.id] = v;
  }
  if (edad < 18) {
    await anotarPaso(db, request, ahora, { visita: d.visita, paso: 'formulario', desde: 'directo' });
    return json(200, { ok: true, menor: true });
  }
  if (!(await reservarCupo(db, diaUtc(ahora), 'registros', TOPE_REGISTROS))) return bad(503, 'Hoy tenemos muchos pedidos. Escríbenos por WhatsApp.', { sinCupo: true });
  const c = await crearCapturaDirecta(db, request, ahora, { datos, edad, recurso: 'llamada', origen: d.o, visita: d.visita });
  const camino = caminoDe(r.presupuesto);
  const clave = randomToken(24);
  const iso = ahora.toISOString();
  await aceptar(db, c.id, 'contacto_por_videollamada', { version: VERSION_LLAMADA, texto: AVISO_LLAMADA, iso });
  await db.prepare(
    `INSERT INTO recurso_precalificacion (clave, captura_id, desde, origen, ultima_pregunta, intento, como_le_fue,
       urgencia, presupuesto, camino, prueba, empezo_en, actualizado_en)
     VALUES (?1, ?2, 'llamada', ?3, 'presupuesto', ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)`,
  ).bind(await sha256Hex(clave), c.id, origenValido(d.o), r.intento, r.como_le_fue ?? null,
    r.urgencia, r.presupuesto, camino, esPrueba(request) ? 1 : 0, iso).run();
  await anotarPaso(db, request, ahora, { visita: d.visita, paso: 'formulario', desde: 'directo' });
  return json(200, { ok: true, menor: false, enlace: c.enlace, clave, camino, nombre: primerNombre(datos.nombre), r });
}

async function avisarAlEquipo(tipo, v, p, request, env, deps) {
  try {
    await avisarEquipo(tipo, { id: v.id, nombre: p.nombre, whatsapp: p.whatsapp, inicio: v.inicio_utc, enlaceMeet: v.enlace_meet || env.VIDEOLLAMADA_ENLACE || '' }, deps.sitio, env, deps);
  } catch (e) {
    console.error('Aviso interno de videollamada', e);
  }
}

// El correo nunca tumba la agenda: si falla, la videollamada queda igual.
async function avisar(tipo, v, p, enlace, env, deps, marca = null) {
  try {
    const ok = await enviarVideollamada(tipo, { id: v.id, nombre: p.nombre, email: p.email, inicio: v.inicio_utc, fin: v.fin_utc, enlace, enlaceMeet: v.enlace_meet }, env, deps);
    if (ok && marca) await deps.db.prepare(`UPDATE videollamadas SET ${marca} = ?1 WHERE id = ?2`).bind(deps.ahora().toISOString(), v.id).run();
  } catch (e) {
    console.error('Correo de videollamada', e);
  }
}

// «Ya hay una videollamada con tu correo o WhatsApp» (prueba 2, 25-dic-2026): se ofrece cambiarla o cancelarla
// sin mostrar nada de la otra ficha. El enlace para gestionarla va SOLO al correo de esa ficha (no a quien lo
// pide), con el mismo interruptor CORREOS_VIDEOLLAMADA. La respuesta es siempre la misma, haya o no.
export const RESPUESTA_REENVIO_LLAMADA = 'Si hay una videollamada con tus datos, te enviamos a su correo el enlace para cambiarla o cancelarla.';
async function reenviarLlamada(request, d, env, deps) {
  const { db } = deps;
  const ahora = deps.ahora();
  const p = await capturaDelEnlace(db, d.e);
  if (!p) return bad(404, 'No encontramos tu enlace.', { sinEnlace: true });
  const v = await db.prepare(
    `${PERSONA(1)} SELECT v.id, v.inicio_utc, v.fin_utc, v.enlace_meet, c.nombre, i.valor AS email, ${ENLACE_DE_CAPTURA} AS enlace
     FROM videollamadas v JOIN capturas c ON c.id = v.captura_id LEFT JOIN lead_identificadores i ON i.id = c.correo_id
     WHERE v.estado = 'agendada' AND v.fin_utc > ?2 AND v.captura_id <> ?1 AND v.lead_id IN (SELECT id FROM persona)
     ORDER BY v.inicio_utc LIMIT 1`,
  ).bind(p.id, ahora.toISOString()).first();
  if (v?.email && v.enlace) {
    try {
      // Clave propia por día: no choca con la de la confirmación y no se reenvía más de una vez al día.
      await enviarVideollamada('confirmacion', { id: v.id, nombre: v.nombre, email: v.email, inicio: v.inicio_utc, fin: v.fin_utc,
        enlace: v.enlace, enlaceMeet: v.enlace_meet, clave: `videollamada-${v.id}-reenvio-${ahora.toISOString().slice(0, 10)}` }, env, deps);
    } catch (e) {
      console.error('Reenvío de videollamada', e);
    }
  }
  return json(200, { ok: true, mensaje: RESPUESTA_REENVIO_LLAMADA });
}

export async function handleVideollamada(request, env, deps) {
  deps = { ...deps, sitio: deps.sitio || sitioDeCorreo(request) }; // deps.sitio: solo el demo local (server/demo/)   // dominio de los enlaces de sus correos
  if (request.method === 'GET') return cargar(request, deps);
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const d = await readJson(request);
  if (d.accion === 'agendar') return agendar(request, d, env, deps);
  if (d.accion === 'cambiar') return cambiar(request, d, env, deps);
  if (d.accion === 'cancelar') return cancelar(request, d, env, deps);
  if (d.accion === 'registrar') return registrar(request, d, deps);
  if (d.accion === 'reenviar_llamada') return reenviarLlamada(request, d, env, deps);
  if (d.accion === 'paso') {
    if (['vio', 'video'].includes(d.paso) && visitaValida(d.visita)) await anotarPaso(deps.db, request, deps.ahora(), { visita: d.visita, paso: d.paso, desde: d.desde });
    return empty(204);
  }
  return bad(400, 'Acción no reconocida');
}
