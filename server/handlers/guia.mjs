// ─── Página de guías · /api/guia ────────────────────────────────────────────
// La persona deja nombre, correo y WhatsApp, de a uno, y recibe la guía en
// pantalla. Cada paso se guarda al momento con el origen de la pestaña.
//
// GET  /api/guia?g=&v=&o=&oe=      la guía (título y promesa), si el aparato ya dejó
//                                   sus datos (solo el primer nombre) y si es prueba.
//                                   Anota la visita (con origen) o el enlace roto.
// POST /api/guia { accion: 'paso', visita, g, o, oe, paso, valor, codigo, novedades, trampa }
//        paso: 'nombre' | 'email' | 'whatsapp' | 'respuestas'. Con el WhatsApp queda completa:
//        responde el enlace del archivo y pone la cookie del aparato.
// POST /api/guia { accion: 'abrir', visita, g, o, oe }   aparato reconocido: nueva pasada con
//        los datos de la anterior y el origen nuevo; responde el enlace.
// GET  /api/guia?recursos=1             guías activas para /recursos/ (sin enlace).
// POST /api/guia { accion: 'abierta' | 'taller', visita, g, o }   tocó «Abrir la guía» / pidió el taller
//        (taller sin registro con WhatsApp → 409 reiniciar, nunca un ok vacío).
// Una guía tipo 'lista' (la clase) no tiene archivo: al completar responde { enlace: null, lista: true }.
// POST /api/guia { accion: 'salir' }                     «¿No eres …?»: borra la cookie.
//
// Reglas: el enlace del archivo solo sale con el registro completo o el aparato
// reconocido; nunca se devuelven correo ni teléfono; si el campo trampa viene
// lleno se responde bien, se entrega el enlace y no se guarda nada; pasado el
// tope diario de registros responde `sinCupo` y la página ofrece WhatsApp.
import { json, readJson } from '../http.mjs';
import { randomToken, sha256Hex } from '../tokens.mjs';
import { origenValido } from '../../src/data/origen.js';
import { telefonoCompleto } from '../../src/data/telefono.js';
import {
  AVISO_GUIA, NOVEDADES_GUIA, VERSION_PERMISOS, PREGUNTAS,
  limpiarNombre, nombreValido, limpiarEmail, emailValido, whatsappValido,
} from '../../src/data/guia.js';
import {
  anotarEvento, diaUtc, esPrueba, horaOrigen, esRobot, leerCookie, reservarCupo, visitaValida, TOPE_REGISTROS,
} from '../rastreo/topes.mjs';

export const COOKIE_GUIA = 'ajl_guia';
const COOKIE_DIAS = 365;
const GUIA_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const bad = (status, error, extra = {}) => json(status, { ok: false, error, ...extra });

const guiaId = (g) => (typeof g === 'string' && g.length <= 64 && GUIA_ID.test(g) ? g : null);
const primerNombre = (n) => (n || '').split(' ')[0];

async function guiaActiva(db, id) {
  if (!id) return null;
  return db.prepare('SELECT id, tipo, titulo, promesa, enlace FROM guias WHERE id = ?1 AND activa = 1').bind(id).first();
}

// El último registro completo de este aparato, si la cookie es de verdad.
async function aparatoReconocido(db, request) {
  const token = leerCookie(request, COOKIE_GUIA);
  if (!token || !/^[A-Za-z0-9_-]{20,80}$/.test(token)) return null;
  return db.prepare(
    `SELECT nombre, email, whatsapp, acepta_novedades, permiso_texto, permiso_en, dispositivo FROM guia_registros
     WHERE dispositivo = ?1 AND estado = 'completa' AND nombre IS NOT NULL ORDER BY id DESC LIMIT 1`,
  ).bind(await sha256Hex(token)).first();
}

const cookieGuia = (token) => `${COOKIE_GUIA}=${token}; Path=/api/guia; HttpOnly; Secure; SameSite=Lax; Max-Age=${COOKIE_DIAS * 86400}`;
const cookieBorrada = `${COOKIE_GUIA}=; Path=/api/guia; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
function conCookie(body, cookie) {
  return new Response(JSON.stringify(body), {
    status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Set-Cookie': cookie },
  });
}

// Lo que entrega al completar: el enlace del archivo, o nada si es una lista (la clase).
const entrega = (guia) => (guia.tipo === 'lista' ? { enlace: null, lista: true } : { enlace: guia.enlace });

// Página /recursos/: las guías activas, sin enlace (el archivo sale solo al completar).
async function recursos(deps) {
  const { results } = await deps.db.prepare(
    "SELECT id, tipo, titulo, promesa FROM guias WHERE activa = 1 ORDER BY tipo = 'lista', actualizado_en DESC",
  ).all();
  return json(200, { ok: true, recursos: results });
}

async function cargar(request, deps) {
  const u = new URL(request.url);
  if (u.searchParams.get('recursos') === '1') return recursos(deps);
  const ahora = deps.ahora();
  const visita = visitaValida(u.searchParams.get('v'));
  const id = guiaId(u.searchParams.get('g'));
  const origen = origenValido(u.searchParams.get('o'));
  const guia = await guiaActiva(deps.db, id);
  if (visita && !esRobot(request)) {
    if (!guia) await anotarEvento(deps.db, request, ahora, { visita, evento: 'guia_no_encontrada', origen, guia_id: u.searchParams.get('g'), pagina: '/guia/' });
    else if (origen) await anotarEvento(deps.db, request, ahora, { visita, evento: 'visita', origen, guia_id: id, pagina: '/guia/' });
  }
  const previo = guia ? await aparatoReconocido(deps.db, request) : null;
  return json(200, {
    ok: true,
    guia: guia ? { id: guia.id, tipo: guia.tipo, titulo: guia.titulo, promesa: guia.promesa } : null,
    reconocido: previo ? { nombre: primerNombre(previo.nombre) } : null,
    prueba: esPrueba(request),
  });
}

async function registro(db, visita, id) {
  return db.prepare('SELECT * FROM guia_registros WHERE visita = ?1 AND guia_id = ?2').bind(visita, id).first();
}

async function paso(request, d, deps, guia, visita) {
  const db = deps.db;
  const ahora = deps.ahora();
  const iso = ahora.toISOString();
  const prueba = esPrueba(request) ? 1 : 0;
  const origen = origenValido(d.o);
  const fila = await registro(db, visita, guia.id);

  if (d.paso === 'nombre') {
    const nombre = limpiarNombre(d.valor);
    if (!nombreValido(nombre)) return bad(400, 'Escribe tu nombre (solo letras).');
    if (fila) {
      await db.prepare('UPDATE guia_registros SET nombre = ?1, actualizado_en = ?2 WHERE id = ?3').bind(nombre, iso, fila.id).run();
      return json(200, { ok: true });
    }
    if (!(await reservarCupo(db, diaUtc(ahora), 'registros', TOPE_REGISTROS))) return bad(503, 'Sin cupo hoy', { sinCupo: true });
    await db.prepare(
      `INSERT INTO guia_registros (visita, guia_id, origen, origen_en, estado, paso, nombre, permiso_texto, permiso_en, prueba, creado_en, actualizado_en)
       VALUES (?1, ?2, ?3, ?4, 'parcial', 'nombre', ?5, ?6, ?7, ?8, ?7, ?7)
       ON CONFLICT (visita, guia_id) DO UPDATE SET nombre = excluded.nombre, actualizado_en = excluded.actualizado_en`,
    ).bind(visita, guia.id, origen, origen ? horaOrigen(d.oe, ahora) : null, nombre, `${AVISO_GUIA} (${VERSION_PERMISOS})`, iso, prueba).run();
    return json(200, { ok: true });
  }

  if (!fila) return bad(409, 'Empieza de nuevo', { reiniciar: true });

  if (d.paso === 'email') {
    if (!emailValido(d.valor)) return bad(400, 'Escribe un correo válido.');
    await db.prepare("UPDATE guia_registros SET email = ?1, paso = 'email', actualizado_en = ?2 WHERE id = ?3")
      .bind(limpiarEmail(d.valor), iso, fila.id).run();
    return json(200, { ok: true });
  }

  if (d.paso === 'whatsapp') {
    const numero = telefonoCompleto(typeof d.codigo === 'string' ? d.codigo : '51', typeof d.valor === 'string' ? d.valor : '');
    if (!whatsappValido(numero)) return bad(400, 'Escribe tu número de WhatsApp completo.');
    if (!fila.email) return bad(409, 'Empieza de nuevo', { reiniciar: true });
    const token = randomToken(24);
    const novedades = d.novedades === true ? 1 : 0;
    const permiso = novedades ? `${fila.permiso_texto || AVISO_GUIA} | ${NOVEDADES_GUIA} (${VERSION_PERMISOS})` : fila.permiso_texto;
    await db.prepare(
      `UPDATE guia_registros SET whatsapp = ?1, estado = 'completa', paso = 'whatsapp', acepta_novedades = ?2,
         permiso_texto = ?3, dispositivo = ?4, actualizado_en = ?5 WHERE id = ?6`,
    ).bind(numero, novedades, permiso, await sha256Hex(token), iso, fila.id).run();
    return conCookie({ ok: true, ...entrega(guia), nombre: primerNombre(fila.nombre) }, cookieGuia(token));
  }

  if (d.paso === 'respuestas') {
    const r = d.valor && typeof d.valor === 'object' ? d.valor : {};
    const limpio = {};
    for (const p of PREGUNTAS) {
      if (p.opciones.some(([v]) => v === r[p.id])) limpio[p.id] = r[p.id];
    }
    await db.prepare("UPDATE guia_registros SET respuestas = ?1, quiere_taller = MAX(quiere_taller, ?2), paso = 'respuestas', actualizado_en = ?3 WHERE id = ?4")
      .bind(Object.keys(limpio).length ? JSON.stringify(limpio) : null, limpio.interes === 'taller' ? 1 : 0, iso, fila.id).run();
    return json(200, { ok: true });
  }

  return bad(400, 'Paso no reconocido');
}

// Aparato reconocido: una pasada nueva con el origen nuevo y los datos de la anterior.
async function abrir(request, d, deps, guia, visita) {
  const db = deps.db;
  const ahora = deps.ahora();
  const previo = await aparatoReconocido(db, request);
  if (!previo) return bad(409, 'Escribe tus datos', { reiniciar: true });
  if (!(await registro(db, visita, guia.id))) {
    if (!(await reservarCupo(db, diaUtc(ahora), 'registros', TOPE_REGISTROS))) return bad(503, 'Sin cupo hoy', { sinCupo: true });
    const origen = origenValido(d.o);
    const iso = ahora.toISOString();
    await db.prepare(
      `INSERT INTO guia_registros (visita, guia_id, origen, origen_en, estado, paso, nombre, email, whatsapp, acepta_novedades,
         permiso_texto, permiso_en, dispositivo, reconocido, prueba, creado_en, actualizado_en)
       VALUES (?1, ?2, ?3, ?4, 'completa', 'reconocido', ?5, ?6, ?7, ?8, ?9, ?10, ?11, 1, ?12, ?13, ?13)
       ON CONFLICT (visita, guia_id) DO NOTHING`,
    ).bind(visita, guia.id, origen, origen ? horaOrigen(d.oe, ahora) : null, previo.nombre, previo.email, previo.whatsapp,
      previo.acepta_novedades, previo.permiso_texto, previo.permiso_en, previo.dispositivo, esPrueba(request) ? 1 : 0, iso).run();
  }
  return json(200, { ok: true, ...entrega(guia), nombre: primerNombre(previo.nombre) });
}

export async function handleGuia(request, env, deps) {
  if (request.method === 'GET') return cargar(request, deps);
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const d = await readJson(request);
  if (d.accion === 'salir') return conCookie({ ok: true }, cookieBorrada);

  const visita = visitaValida(d.visita);
  const guia = await guiaActiva(deps.db, guiaId(d.g));
  if (!visita) return bad(400, 'Visita no reconocida');
  if (!guia) return bad(404, 'Esta guía ya no está disponible.');

  // Campo trampa lleno: un robot. Se responde como si todo estuviera bien.
  if (typeof d.trampa === 'string' && d.trampa.trim()) {
    return json(200, d.paso === 'whatsapp' || d.accion === 'abrir' ? { ok: true, ...entrega(guia) } : { ok: true });
  }

  if (d.accion === 'paso') return paso(request, d, deps, guia, visita);
  if (d.accion === 'abrir') return abrir(request, d, deps, guia, visita);
  if (d.accion === 'abierta' || d.accion === 'taller') {
    const ahora = deps.ahora();
    if (d.accion === 'taller') {
      // Sin registro con WhatsApp no hay a quién avisar: no se responde ok (17-dic, sin errores silenciosos).
      const res = await deps.db.prepare(
        "UPDATE guia_registros SET quiere_taller = 1, actualizado_en = ?1 WHERE visita = ?2 AND guia_id = ?3 AND whatsapp IS NOT NULL",
      ).bind(ahora.toISOString(), visita, guia.id).run();
      if (!res.meta?.changes) return bad(409, 'Escribe tus datos', { reiniciar: true });
    }
    await anotarEvento(deps.db, request, ahora, {
      visita, evento: d.accion === 'taller' ? 'taller' : 'guia_abierta', origen: d.o, guia_id: guia.id, pagina: '/guia/',
    });
    return json(200, { ok: true });
  }
  return bad(400, 'Acción no reconocida');
}
