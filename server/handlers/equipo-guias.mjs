// ─── Panel del equipo · guías y resultados por video ────────────────────────
// GET  /api/equipo/guias                  lista de guías
// POST /api/equipo/guias                  { id, tipo ('archivo' | 'lista'), titulo, promesa, enlace, activa } crea o edita
// GET  /api/equipo/origen?desde&hasta     resultados por video, enlaces vistos y rotos, personas
// GET  /api/equipo/origen?...&csv=1       lo mismo, personas en CSV para Excel
// POST /api/equipo/origen                 { accion: quitar_novedades|borrar_datos, whatsapp?, correo? } solo súper usuarios
// Primero la sesión (401), luego el permiso (403). Al cargar resultados corre
// el borrado a plazo (partes a medias: 30 días; completas: 12 meses).
import { json, readJson } from '../http.mjs';
import { celda } from './equipo.mjs';
import { resultadosPorOrigen, enlacesVistos, personas, purgarGuias, quitarNovedades, borrarDatos } from '../rastreo/resultados.mjs';

const bad = (status, error) => json(status, { ok: false, error });
const ID_GUIA = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const DIA = 86400000;

async function conSesion(request, env, deps, { admin = false } = {}) {
  const acceso = await deps.acceso(request, env);
  if (!acceso.ok) return { error: bad(401, 'Necesitas entrar con un correo autorizado del equipo.') };
  if (admin && !acceso.admin) return { error: bad(403, 'Esta acción es solo para súper usuarios.') };
  return { acceso };
}

const texto = (v, max) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');

export async function handleGuias(request, env, deps) {
  if (!['GET', 'POST'].includes(request.method)) return bad(405, 'Método no permitido');
  const { acceso, error } = await conSesion(request, env, deps);
  if (error) return error;
  if (request.method === 'GET') {
    const { results } = await deps.db.prepare('SELECT id, tipo, titulo, promesa, enlace, activa, creado_por, actualizado_en FROM guias ORDER BY activa DESC, actualizado_en DESC').all();
    return json(200, { ok: true, email: acceso.email, admin: Boolean(acceso.admin), guias: results.map((g) => ({ ...g, activa: Boolean(g.activa) })) });
  }
  const d = await readJson(request);
  const id = typeof d.id === 'string' ? d.id.trim().toLowerCase() : '';
  const titulo = texto(d.titulo, 80);
  const promesa = texto(d.promesa, 160);
  const tipo = d.tipo === undefined ? 'archivo' : d.tipo;
  if (tipo !== 'archivo' && tipo !== 'lista') return bad(400, 'Tipo de guía no reconocido.');
  // Una lista (la clase) no entrega archivo: su enlace queda vacío.
  const enlace = tipo === 'lista' ? '' : (typeof d.enlace === 'string' ? d.enlace.trim() : '');
  if (!ID_GUIA.test(id) || id.length > 40) return bad(400, 'El nombre corto va en minúsculas, sin tildes ni espacios, con guiones (ej. snacks-de-cine).');
  if (!titulo) return bad(400, 'Escribe el título de la guía.');
  if (tipo === 'archivo') {
    let url = null;
    try { url = new URL(enlace); } catch {}
    if (!url || url.protocol !== 'https:' || enlace.length > 500) return bad(400, 'El enlace de la guía debe empezar con https://');
  }
  const iso = deps.ahora().toISOString();
  await deps.db.prepare(
    `INSERT INTO guias (id, titulo, promesa, enlace, activa, creado_por, creado_en, actualizado_en, tipo) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7, ?8)
     ON CONFLICT (id) DO UPDATE SET tipo = excluded.tipo, titulo = excluded.titulo, promesa = excluded.promesa, enlace = excluded.enlace,
       activa = excluded.activa, actualizado_en = excluded.actualizado_en`,
  ).bind(id, titulo, promesa, enlace, d.activa === false ? 0 : 1, acceso.email, iso, tipo).run();
  return json(200, { ok: true });
}

// Periodo: ?desde=AAAA-MM-DD&hasta=AAAA-MM-DD (hasta incluido, en hora de Lima). Por defecto, los últimos 30 días.
function periodo(url, ahora) {
  const limaHoy = new Date(ahora.getTime() - 5 * 3600000).toISOString().slice(0, 10);
  const hasta = FECHA.test(url.searchParams.get('hasta') || '') ? url.searchParams.get('hasta') : limaHoy;
  const desdeDef = new Date(Date.parse(`${hasta}T00:00:00Z`) - 29 * DIA).toISOString().slice(0, 10);
  const desde = FECHA.test(url.searchParams.get('desde') || '') ? url.searchParams.get('desde') : desdeDef;
  const aUtc = (dia, mas = 0) => new Date(Date.parse(`${dia}T05:00:00Z`) + mas).toISOString();
  return { dias: { desde, hasta }, utc: { desde: aUtc(desde), hasta: aUtc(hasta, DIA) } };
}

const CABECERA = ['Nombre', 'WhatsApp', 'Correo', 'Primer video', 'Último video', 'Videos y guías', 'Interés', 'Cuándo', 'Quiere taller', 'Acepta novedades', 'Última vez'];
function csvPersonas(lista) {
  const filas = lista.map((p) => [p.nombre, p.whatsapp ? `\t${p.whatsapp.replace(/^\+/, '')}` : '', p.correo, p.primer_video, p.ultimo_video,
    p.pasadas.map((x) => `${x.origen || 'sin video'} (${x.guia})`).join(' · '), p.respuestas?.interes, p.respuestas?.cuando,
    p.quiere_taller ? 'Sí' : 'No', p.acepta_novedades ? 'Sí' : 'No', p.ultima].map(celda).join(','));
  return `﻿sep=,\r\n${[CABECERA.map(celda).join(','), ...filas].join('\r\n')}\r\n`;
}

export async function handleOrigen(request, env, deps) {
  if (!['GET', 'POST'].includes(request.method)) return bad(405, 'Método no permitido');
  if (request.method === 'POST') {
    const { error } = await conSesion(request, env, deps, { admin: true });
    if (error) return error;
    const d = await readJson(request);
    const persona = { whatsapp: d.whatsapp, correo: d.correo };
    if (d.accion === 'quitar_novedades') return json(200, { ok: true, filas: await quitarNovedades(deps.db, persona, deps.ahora()) });
    if (d.accion === 'borrar_datos') return json(200, { ok: true, filas: await borrarDatos(deps.db, persona, deps.ahora()) });
    return bad(400, 'Acción desconocida');
  }
  const { acceso, error } = await conSesion(request, env, deps);
  if (error) return error;
  const ahora = deps.ahora();
  try { await purgarGuias(deps.db, ahora); } catch (e) { console.error('purga guías', e?.message); }
  const url = new URL(request.url);
  const { dias, utc } = periodo(url, ahora);
  const lista = await personas(deps.db, utc);
  if (url.searchParams.get('csv') === '1') {
    return new Response(csvPersonas(lista), { headers: { 'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="personas-guias-${dias.desde}-a-${dias.hasta}.csv"`, 'Cache-Control': 'no-store' } });
  }
  return json(200, { ok: true, email: acceso.email, admin: Boolean(acceso.admin), periodo: dias,
    ...(await resultadosPorOrigen(deps.db, utc)), enlaces: await enlacesVistos(deps.db, ahora), personas: lista });
}
