// ─── Quien llega sin enlace, y los pasos de la videollamada (prototipo, 25-dic-2026) ─────────────
// Capturas «directas»: quien deja nombre, correo y WhatsApp en la página de la videollamada o en la lista
// de espera de la clase. No entran a la serie de correos del recurso (no pidieron sus 2 días).
import { randomToken, sha256Hex } from '../tokens.mjs';
import { limpiarNombre, nombreValido, limpiarEmail, emailValido, whatsappValido } from '../../src/data/plan-dos-dias.js';
import { telefonoCompleto } from '../../src/data/telefono.js';
import { origenValido } from '../../src/data/origen.js';
import { diaUtc, esPrueba, esRobot, reservarCupo, visitaValida, TOPE_EVENTOS } from '../rastreo/topes.mjs';
import { escribirContacto, nombrarLead } from './leads.mjs';

// Revisa nombre, correo y WhatsApp. Devuelve { datos } o { error } con el texto para la pantalla.
export function contactoDe(d) {
  if (!nombreValido(d.nombre)) return { error: 'Escribe tu nombre (solo letras).' };
  if (!emailValido(d.email)) return { error: 'Escribe un correo válido.' };
  const whatsapp = telefonoCompleto(d.codigo || 'PE', d.whatsapp);
  if (!whatsappValido(whatsapp)) return { error: 'Escribe tu número de WhatsApp completo.' };
  return { datos: { nombre: limpiarNombre(d.nombre), email: limpiarEmail(d.email), whatsapp } };
}

// La captura de un enlace: el de un plan, o el propio de quien llegó directo (capturas.enlace_gestion). null si no existe o
// si sus datos ya se borraron. Con ese enlace se ve lo de ESA captura, no lo de la persona.
export async function capturaDelEnlace(db, e) {
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(e || '')) return null;
  return db.prepare(
    `SELECT c.id, c.nombre, c.menor, c.prueba, i.valor AS email, w.valor AS whatsapp, x.origen, x.edad, x.desde
     FROM (SELECT captura_id, origen, edad, 'recurso' AS desde FROM recurso_plan_dos_dias WHERE enlace = ?1
           UNION ALL SELECT id, origen, edad, 'directo' FROM capturas WHERE enlace_gestion = ?1) AS x
       JOIN capturas c ON c.id = x.captura_id
       LEFT JOIN lead_identificadores i ON i.id = c.correo_id LEFT JOIN lead_identificadores w ON w.id = c.whatsapp_id
     WHERE c.lead_id IS NOT NULL AND c.nombre IS NOT NULL LIMIT 1`,
  ).bind(e).first();
}

// SQL: el enlace con el que la captura `c` maneja su videollamada.
export const ENLACE_DE_CAPTURA = `COALESCE((SELECT r.enlace FROM recurso_plan_dos_dias r WHERE r.captura_id = c.id ORDER BY r.id DESC LIMIT 1), c.enlace_gestion)`;

// Crea la captura con un enlace propio para ver, cambiar o cancelar (como el de sus 2 días). Los permisos los guarda quien
// llama: cada página tiene su aviso.
export async function crearCapturaDirecta(db, request, ahora, { datos, edad = null, recurso, origen, visita }) {
  const iso = ahora.toISOString();
  const enlace = randomToken(18);
  const { id } = await db.prepare(
    `INSERT INTO capturas (recurso_id, clave, enlace_gestion, estado, paso, nombre, edad, menor, origen, origen_en, visita, prueba, creado_en, actualizado_en)
     VALUES (?1, ?2, ?3, 'completa', 'listo', ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11) RETURNING id`,
  ).bind(recurso, await sha256Hex(randomToken(24)), enlace, datos.nombre, edad, edad == null ? null : (edad < 18 ? 1 : 0),
    origenValido(origen), origenValido(origen) ? iso : null, visitaValida(visita), esPrueba(request) ? 1 : 0, iso).first();
  await escribirContacto(db, id, 'correo', datos.email, iso);
  await escribirContacto(db, id, 'whatsapp', datos.whatsapp, iso);
  await nombrarLead(db, id, iso);
  return { id, enlace };
}

// ─── Pasos ───
export const PASOS = ['vio', 'video', 'formulario', 'agendo', 'cancelo'];
export const DESDE_LLAMADA = ['recurso', 'directo'];

// Nunca tumba nada: si no se puede anotar (tope del día, robot), sigue igual.
export async function anotarPaso(db, request, ahora, { visita, paso, desde }) {
  try {
    if (!PASOS.includes(paso) || esRobot(request)) return false;
    if (!(await reservarCupo(db, diaUtc(ahora), 'eventos', TOPE_EVENTOS))) return false;
    await db.prepare(
      `INSERT INTO llamada_pasos (creado_en, visita, paso, desde, prueba) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT DO NOTHING`,
    ).bind(ahora.toISOString(), visitaValida(visita), paso, DESDE_LLAMADA.includes(desde) ? desde : null,
      esPrueba(request) ? 1 : 0).run();
    return true;
  } catch {
    return false;
  }
}

// Cuántos llegaron a cada paso entre dos fechas (ISO), sin las pruebas. Para el panel.
export async function resumenPasos(db, desdeIso, hastaIso) {
  const r = await db.prepare(
    `SELECT paso, desde, COUNT(*) AS n FROM llamada_pasos WHERE prueba = 0 AND creado_en >= ?1 AND creado_en < ?2
     GROUP BY paso, desde`,
  ).bind(desdeIso, hastaIso).all();
  const res = Object.fromEntries(PASOS.map((p) => [p, { total: 0, recurso: 0, directo: 0 }]));
  for (const x of r.results || []) {
    res[x.paso].total += x.n;
    if (x.desde) res[x.paso][x.desde] += x.n;
  }
  return res;
}
