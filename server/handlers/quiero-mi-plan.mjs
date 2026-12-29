// ─── Precalificación de «Quiero mi plan» · /api/quiero-mi-plan (prototipo) ────
// La abre el botón de /mis-2-dias/ y, más adelante, el del correo 7. Cada respuesta se guarda al
// momento, así se ve en qué pregunta se fue la persona y a qué camino llegó.
//
// GET  ?e=<enlace>                                   primer nombre (si el enlace existe) y si es prueba.
// POST { accion: 'empezar', e?, desde?, o? }          crea la pasada y responde su `clave`.
// POST { accion: 'responder', clave, pregunta, valor } guarda una respuesta; con el presupuesto
//                                                      responde el camino.
// POST { accion: 'salir', clave, por }                 lo que tocó al final: 'camino', 'planes' (puente a la web) o
//                                                      'whatsapp' (solo pasadas viejas).
// POST { accion: 'anotar_clase', e, clave? }          lo anota en la lista de espera de la clase (un toque).
// POST { accion: 'anotar_clase', nombre, email, whatsapp, codigo, clave? }  sin enlace: con sus datos.
//      La lista es un permiso 'aviso_de_clase', con el aviso que leyó y cuándo, y se cuenta por personas.
//
// Nunca devuelve correo ni teléfono. Usa los topes diarios del rastreo.
import { json, readJson } from '../http.mjs';
import { randomToken, sha256Hex } from '../tokens.mjs';
import { origenValido } from '../../src/data/origen.js';
import { primerNombre } from '../../src/data/plan-dos-dias.js';
import { preguntaDe, opcionValida, caminoDe, siguientePregunta, yaLoIntento } from '../../src/data/precalificacion.js';
import { diaUtc, esPrueba, reservarCupo, TOPE_REGISTROS, TOPE_EVENTOS } from '../rastreo/topes.mjs';
import { AVISO_CLASE, VERSION_CLASE, AVISO_CLASE_DIRECTO, VERSION_CLASE_DIRECTO } from '../../src/data/llamada.js';
import { contactoDe, capturaDelEnlace, crearCapturaDirecta } from '../recursos/llamada.mjs';
import { anotarEnLista, yaEnLista } from '../recursos/leads.mjs';

const bad = (status, error, extra = {}) => json(status, { ok: false, error, ...extra });
const CLAVE_RE = /^[A-Za-z0-9_-]{20,80}$/;
const DESDE_RE = /^[a-z0-9-]{1,40}$/;
// 'planes': tocó «Ver los planes» en el puente (F80, 27-dic-2026). 'whatsapp' queda para pasadas viejas.
// planes_calendario (28-dic-2026): tocó «Prefiero ver los planes y sus precios» en el calendario.
const SALIDAS = ['camino', 'planes', 'whatsapp', 'planes_calendario'];

async function pasadaDe(db, clave) {
  if (typeof clave !== 'string' || !CLAVE_RE.test(clave)) return null;
  return db.prepare('SELECT * FROM recurso_precalificacion WHERE clave = ?1').bind(await sha256Hex(clave)).first();
}


async function cargar(request, deps) {
  const e = new URL(request.url).searchParams.get('e');
  const r = await capturaDelEnlace(deps.db, e);
  // Solo lo que se anotó desde esta captura: si otra ficha con su mismo contacto está en la lista, aquí no se dice.
  const anotada = r ? await deps.db.prepare("SELECT 1 AS x FROM lead_permisos WHERE captura_id = ?1 AND tipo = 'aviso_de_clase' AND recurso_id = 'clase' AND revocado_en IS NULL").bind(r.id).first() : null;
  // La edad es la que dio en la calculadora: va en el mensaje de WhatsApp (no se vuelve a preguntar).
  // conEnlace (27-dic-2026): sin un enlace válido la página lleva a la portada para pedir el plan.
  return json(200, { ok: true, conEnlace: Boolean(r), nombre: r ? primerNombre(r.nombre) : '', edad: r ? r.edad : null,
    enListaClase: Boolean(anotada), prueba: esPrueba(request) });
}

async function empezar(request, d, deps) {
  const db = deps.db;
  const ahora = deps.ahora();
  if (!(await reservarCupo(db, diaUtc(ahora), 'registros', TOPE_REGISTROS))) return bad(503, 'Sin cupo hoy', { sinCupo: true });
  const r = await capturaDelEnlace(db, d.e);
  const clave = randomToken(24);
  const iso = ahora.toISOString();
  await db.prepare(
    `INSERT INTO recurso_precalificacion (clave, captura_id, desde, origen, prueba, empezo_en, actualizado_en)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)`,
  ).bind(await sha256Hex(clave), r?.id ?? null,
    DESDE_RE.test(d.desde || '') ? d.desde : null, origenValido(d.o) || r?.origen || null, esPrueba(request) ? 1 : 0, iso).run();
  return json(200, { ok: true, clave, siguiente: siguientePregunta({}) });
}

async function responder(d, deps) {
  const db = deps.db;
  const p = await pasadaDe(db, d.clave);
  if (!p) return bad(409, 'Empieza de nuevo', { reiniciar: true });
  if (!preguntaDe(d.pregunta) || !opcionValida(d.pregunta, d.valor)) return bad(400, 'Elige una opción.');
  if (!(await reservarCupo(db, diaUtc(deps.ahora()), 'eventos', TOPE_EVENTOS))) return bad(503, 'Sin cupo hoy', { sinCupo: true });
  const iso = deps.ahora().toISOString();
  const respuestas = { intento: p.intento, como_le_fue: p.como_le_fue, urgencia: p.urgencia, presupuesto: p.presupuesto };
  for (const k of Object.keys(respuestas)) if (respuestas[k] == null) delete respuestas[k];
  respuestas[d.pregunta] = d.valor;
  // Si cambia «asesoría» a «no», «cómo le fue» ya no aplica.
  if (!yaLoIntento(respuestas)) delete respuestas.como_le_fue;
  const camino = d.pregunta === 'presupuesto' ? caminoDe(d.valor) : p.camino;
  // Columna fija por pregunta (nunca interpolar lo que manda el navegador).
  await db.prepare(
    `UPDATE recurso_precalificacion SET intento = ?1, como_le_fue = ?2, urgencia = ?3, presupuesto = ?4,
       ultima_pregunta = ?5, camino = ?6, actualizado_en = ?7 WHERE id = ?8`,
  ).bind(respuestas.intento ?? null, respuestas.como_le_fue ?? null, respuestas.urgencia ?? null,
    respuestas.presupuesto ?? null, d.pregunta, camino ?? null, iso, p.id).run();
  return json(200, { ok: true, camino: camino ?? null, siguiente: siguientePregunta(respuestas) });
}

async function salir(d, deps) {
  const db = deps.db;
  const p = await pasadaDe(db, d.clave);
  if (!p) return bad(409, 'Empieza de nuevo', { reiniciar: true });
  if (!SALIDAS.includes(d.por)) return bad(400, 'Salida no reconocida');
  const iso = deps.ahora().toISOString();
  // «Prefiero WhatsApp» antes del presupuesto: el camino queda en whatsapp y la última pregunta dice dónde se fue.
  const camino = d.por === 'whatsapp' && !p.camino ? 'whatsapp' : p.camino;
  await db.prepare('UPDATE recurso_precalificacion SET salio_por = ?1, camino = ?2, termino_en = COALESCE(termino_en, ?3), actualizado_en = ?3 WHERE id = ?4')
    .bind(d.por, camino, iso, p.id).run();
  return json(200, { ok: true, camino });
}

async function anotarClase(request, d, deps) {
  const db = deps.db;
  const ahora = deps.ahora();
  const iso = ahora.toISOString();
  const p = await pasadaDe(db, d.clave);

  // Con enlace: un toque (ya dio sus datos; antes del botón lee el aviso).
  if (d.e) {
    const r = await capturaDelEnlace(db, d.e);
    if (!r) return bad(404, 'No encontramos tu enlace.', { sinEnlace: true });
    await anotarEnLista(db, r.id, { version: VERSION_CLASE, texto: AVISO_CLASE, iso });
    return json(200, { ok: true, enListaClase: true });
  }

  // Sin enlace: nombre, correo y WhatsApp. La respuesta es la misma si ya estaba anotada.
  if (typeof d.trampa === 'string' && d.trampa.trim()) return json(200, { ok: true, enListaClase: true });
  const { datos, error } = contactoDe(d);
  if (error) return bad(400, error);
  if (!(await reservarCupo(db, diaUtc(ahora), 'registros', TOPE_REGISTROS))) return bad(503, 'Sin cupo hoy', { sinCupo: true });
  const contactos = [['correo', datos.email], ['whatsapp', datos.whatsapp]];
  if (await yaEnLista(db, contactos, { prueba: esPrueba(request) ? 1 : 0 })) return json(200, { ok: true, enListaClase: true });
  const c = await crearCapturaDirecta(db, request, ahora, { datos, recurso: 'clase', origen: p?.origen || d.o, visita: d.visita });
  await anotarEnLista(db, c.id, { version: VERSION_CLASE_DIRECTO, texto: AVISO_CLASE_DIRECTO, iso });
  // Su pasada de «Quiero mi plan» (sin enlace) queda con su captura.
  if (p) await db.prepare('UPDATE recurso_precalificacion SET captura_id = ?1, actualizado_en = ?2 WHERE id = ?3 AND captura_id IS NULL').bind(c.id, iso, p.id).run();
  return json(200, { ok: true, enListaClase: true });
}

export async function handleQuieroMiPlan(request, env, deps) {
  if (request.method === 'GET') return cargar(request, deps);
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const d = await readJson(request);
  if (d.accion === 'empezar') return empezar(request, d, deps);
  if (d.accion === 'responder') return responder(d, deps);
  if (d.accion === 'salir') return salir(d, deps);
  if (d.accion === 'anotar_clase') return anotarClase(request, d, deps);
  return bad(400, 'Acción no reconocida');
}
