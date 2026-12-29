// ─── Panel del equipo · links de agenda ─────────────────────────────────────
// GET  /api/equipo/links             links con filtro, búsqueda, periodo y páginas
// POST /api/equipo/links             crea un link (la URL solo se ve aquí)
// POST /api/equipo/links-reactivar   +3 días a un link vencido sin usar
// POST /api/equipo/links-borrar      borra un link sin usar (vigente o vencido)
// GET  /api/equipo/agendados         citas agendadas con link o pagadas en la web, con datos del paciente
// GET  /api/equipo/agendados-csv     las elegidas, en CSV para Google Sheets o Excel
// Todas exigen sesión del equipo antes de leer nada.
import { json, readJson, siteUrl } from '../http.mjs';
import { randomToken, sha256Hex } from '../tokens.mjs';
import { TIPOS_LINK, tipoDeReserva } from '../agenda/tipos.mjs';
import * as agenda from '../agenda/repo.mjs';
import { rangoPeriodo } from '../agenda/periodo.mjs';
import { etiquetaPlan, etiquetaCita, planValido, citaValida, productoDeTipo, citasDePlan, PRODUCTOS, MAX_CITA } from '../agenda/opciones.mjs';
import { filaPorClave } from '../suscripciones/citas.mjs';
import { etiquetaLima, fechaLima } from '../reservas/tiempo.mjs';
import { celda, lima } from './equipo.mjs';
import { nombrePasarela } from '../../src/data/pasarelas.js';
import { cotizar } from '../reservas/catalogo.mjs';
import { resolverRevision, reservasDePareja } from '../reservas/repo.mjs';
import { paisDeTelefono } from '../../src/data/telefono.js';

const POR_PAGINA = 20;
const MAX_CSV = 200; // ids por descarga: D1 recibe la lista en un solo parámetro JSON
const ESTADOS = ['sin_usar', 'agendado', 'vencido'];
const sinAcceso = () => json(401, { ok: false, error: 'Necesitas entrar con un correo autorizado del equipo.' });
const bad = (status, error) => json(status, { ok: false, error });
const SIN_DATO = '—'; // links creados antes de pedir plan y cita

// Búsqueda sin tildes ni mayúsculas, sin migración: el texto buscado se
// normaliza en JS y la columna en SQL con la misma tabla de letras (SQLite
// lower() solo baja ASCII y no quita tildes).
const sinMarcas = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const LETRAS = [['á', 'a'], ['é', 'e'], ['í', 'i'], ['ó', 'o'], ['ú', 'u'], ['ü', 'u'], ['ñ', 'n'],
  ['Á', 'a'], ['É', 'e'], ['Í', 'i'], ['Ó', 'o'], ['Ú', 'u'], ['Ü', 'u'], ['Ñ', 'n'],
  // Tildes sueltas (texto escrito en forma descompuesta, como en algunos teclados de Apple).
  ['\u0301', ''], ['\u0303', ''], ['\u0308', '']];
const sinTildesSql = (expr) => LETRAS.reduce((e, [de, a]) => `replace(${e}, '${de}', '${a}')`, `lower(${expr})`);

function busqueda(q) {
  const s = sinMarcas(q).trim().replace(/[\\%_]/g, (c) => `\\${c}`);
  return s.length >= 2 ? `%${s}%` : '';
}
const pagina = (p) => Math.max(1, Math.min(1000, Number.parseInt(p, 10) || 1));
const nombreCompleto = (r) => (r.nombres ? `${[r.apellido_paterno, r.apellido_materno].filter(Boolean).join(' ')}, ${r.nombres}` : null);
const filtroTexto = `(?3 = '' OR ${sinTildesSql("COALESCE(c.nombre, '') || ' ' || COALESCE(c.dni, '')")} LIKE ?3 ESCAPE '\\')`;

// Un link de pareja es una sola fila de la lista: la de la persona 1 (su id es el grupo); la 2 no sale ni se cuenta.
const BASE_LINKS = `SELECT l.id, l.tipo, l.plan, l.cita AS cita_link, l.creado_en, l.vence_en, l.reactivado_en, l.usado_en,
    CASE WHEN l.usado_en IS NOT NULL THEN 'agendado' WHEN l.vence_en <= ?4 THEN 'vencido' ELSE 'sin_usar' END AS estado,
    COALESCE(l.reactivado_en, l.creado_en) AS actividad,
    r.inicio_utc, r.modalidad, r.nutricionista_id, c.nombres, c.apellido_paterno, c.apellido_materno, c.dni, l.pareja_grupo,
    (SELECT c2.nombres FROM links_agenda l2 JOIN reservas r2 ON r2.id = l2.reserva_id JOIN clientes c2 ON c2.id = r2.cliente_id
      WHERE l.pareja_grupo IS NOT NULL AND l2.pareja_grupo = l.pareja_grupo AND l2.id <> l.id) AS pareja_con
  FROM links_agenda l LEFT JOIN reservas r ON r.id = l.reserva_id LEFT JOIN clientes c ON c.id = r.cliente_id
  WHERE (l.pareja_grupo IS NULL OR l.pareja_grupo = l.id)
    AND (?1 IS NULL OR COALESCE(l.reactivado_en, l.creado_en) >= ?1) AND (?2 IS NULL OR COALESCE(l.reactivado_en, l.creado_en) < ?2)
    AND ${filtroTexto}`;

async function listarLinks(request, deps, { email, admin }) {
  const q = new URL(request.url).searchParams;
  const rango = rangoPeriodo({ periodo: q.get('periodo') || '30', desde: q.get('desde'), hasta: q.get('hasta') }, deps.ahora(), 'pasado');
  const estado = q.get('estado') || 'todos';
  if (!rango || (estado !== 'todos' && !ESTADOS.includes(estado))) return bad(400, 'Filtros inválidos');
  const p = pagina(q.get('pagina'));
  const args = [rango.desde, rango.hasta, busqueda(q.get('q')), deps.ahora().toISOString()];
  const { results: grupos } = await deps.db.prepare(`SELECT estado, COUNT(*) AS n FROM (${BASE_LINKS}) GROUP BY estado`).bind(...args).all();
  const conteos = { todos: 0, sin_usar: 0, agendado: 0, vencido: 0 };
  for (const g of grupos) { conteos[g.estado] = g.n; conteos.todos += g.n; }
  const { results } = await deps.db.prepare(
    `SELECT * FROM (${BASE_LINKS}) WHERE (?5 = 'todos' OR estado = ?5) ORDER BY actividad DESC LIMIT ${POR_PAGINA} OFFSET ?6`,
  ).bind(...args, estado, (p - 1) * POR_PAGINA).all();
  const filas = results.map((r) => ({
    id: r.id, tipo: r.tipo, nombre_tipo: TIPOS_LINK[r.tipo].nombre, etiqueta_tipo: TIPOS_LINK[r.tipo].etiqueta, estado: r.estado,
    creado_en: r.creado_en, vence_en: r.vence_en, reactivado_en: r.reactivado_en, paciente: nombreCompleto(r),
    cita: r.inicio_utc ? etiquetaLima(r.inicio_utc) : null, plan: etiquetaPlan(r.plan), cita_link: etiquetaCita(r.plan, r.cita_link),
    ...(r.pareja_grupo ? { pareja: { con: r.pareja_con ?? null } } : {}),
  }));
  return json(200, { ok: true, email, admin: admin === true, filas, conteos, total: estado === 'todos' ? conteos.todos : conteos[estado], pagina: p, por_pagina: POR_PAGINA });
}

// Plan Parejas: link de pareja desde la compra (pareja_de: id de la reserva 1), sea cual sea la forma de pago.
// Dos filas con el mismo grupo, cada una con el cliente de su persona y, si la compra es mensual, su clave de
// «Por agendar» (s:<id>:<orden>). Solo se devuelve la URL de la 1: el token de la 2 no sale del servidor.
async function crearLinkPareja(env, deps, email, d) {
  if (!planValido(d.plan)) return bad(400, 'Elige el producto y la duración.');
  if (!productoDeTipo(d.tipo, d.plan)) return bad(400, 'Ese producto no va con este tipo de cita.');
  if (!citaValida(d.plan, d.cita)) return bad(400, 'Elige qué cita es.');
  const [a, b] = await reservasDePareja(deps.db, String(d.pareja_de));
  if (!a || !b || a.id !== d.pareja_de || a.pareja_orden !== 1 || !a.cliente_id || !b.cliente_id) {
    return bad(404, 'No encontramos esa compra de pareja. Recarga la página.');
  }
  // Solo desde una compra web (no desde las citas que agendó otro link de pareja: esas no pasan por la suscripción).
  if (a.link_id != null) return bad(409, 'El link de pareja sale de la compra en la web, no de una cita agendada con link.');
  if (['apartada', 'pagando', 'expirada'].includes(a.estado)) return bad(409, 'Esa compra todavía no está pagada.');
  if (!['confirmada', 'pagada_sin_hora'].includes(a.estado)) return bad(409, 'Esa compra ya no está vigente.');
  const s = await deps.db.prepare('SELECT id, producto, duracion_meses, personas FROM suscripciones WHERE reserva_id = ?1 AND pareja_de IS NULL')
    .bind(a.id).first();
  if (s && s.personas === 1) return bad(409, 'Esta pareja ya no va junta: usa links individuales.');
  if (s && d.plan !== `${s.producto}:${s.duracion_meses}`) return bad(400, 'Esa suscripción es de otro plan.');
  const token = randomToken();
  const id = crypto.randomUUID();
  const nutri = await agenda.siguienteNutri(deps.db, deps.nutricionistas.map((n) => n.id));
  const { vence_en } = await agenda.crearLinkPareja(deps.db, { idA: id, idB: crypto.randomUUID(), tokenHashA: await sha256Hex(token),
    tokenHashB: await sha256Hex(randomToken()), tipo: d.tipo, creadoPor: email, ahora: deps.ahora(), plan: d.plan, cita: d.cita, nutri,
    grupo: id, clienteA: a.cliente_id, clienteB: b.cliente_id, susClaveA: s ? `s:${s.id}:1` : null, susClaveB: s ? `s:${s.id}:2` : null });
  return json(200, { ok: true, id, tipo: d.tipo, vence_en, pareja: true, url: `${siteUrl(env)}/agenda/?l=${token}` });
}

async function crearLink(request, env, deps, email) {
  const d = await readJson(request);
  if (!Object.hasOwn(TIPOS_LINK, d.tipo)) return bad(400, 'Tipo de evento inválido');
  if (d.pareja_de != null) return crearLinkPareja(env, deps, email, d);
  // «Agendar» desde una fila de «Por agendar»: el link queda unido a esa suscripción.
  const sus = d.sus == null ? null : await filaPorClave(deps.db, String(d.sus), deps.ahora());
  if (d.sus != null && !sus) return bad(404, 'No encontramos esa suscripción. Recarga la página.');
  if (sus?.junta) return bad(409, 'Esta pareja va junta: usa el Link de pareja desde Agendados.');
  if (sus && sus.cobros === 0) return bad(409, 'Todavía no tiene ningún cobro: no hay citas por agendar.');
  let citasPorCobro = null;
  // «otro» es para lo que la web no vende: solo en una suscripción hecha a mano, diciendo cuántas citas da cada cobro.
  if (d.plan === 'otro' && sus?.origen === 'mano') {
    citasPorCobro = sus.citas_por_cobro ?? d.citas_por_cobro;
    if (!Number.isInteger(citasPorCobro) || citasPorCobro < 1 || citasPorCobro > MAX_CITA) return bad(400, 'Escribe cuántas citas da cada cobro.');
    if (typeof d.cita !== 'string' || !/^[1-9]\d?$/.test(d.cita) || Number(d.cita) > MAX_CITA) return bad(400, 'Elige qué cita es.');
  } else {
    if (!planValido(d.plan)) return bad(400, 'Elige el producto y la duración.');
    if (!productoDeTipo(d.tipo, d.plan)) return bad(400, 'Ese producto no va con este tipo de cita.');
    if (!citaValida(d.plan, d.cita)) return bad(400, 'Elige qué cita es.');
  }
  if (sus?.plan && d.plan !== sus.plan) return bad(400, 'Esa suscripción es de otro plan.');
  const token = randomToken();
  const id = crypto.randomUUID();
  const nutri = await agenda.siguienteNutri(deps.db, deps.nutricionistas.map((n) => n.id));
  const { vence_en } = await agenda.crearLink(deps.db, { id, tokenHash: await sha256Hex(token), tipo: d.tipo, creadoPor: email, ahora: deps.ahora(),
    plan: d.plan, cita: d.cita, nutri, susClave: sus?.clave ?? null, susCpc: citasPorCobro });
  return json(200, { ok: true, id, tipo: d.tipo, vence_en, url: `${siteUrl(env)}/agenda/?l=${token}` });
}

export async function handleLinks(request, env, deps) {
  if (!['GET', 'POST'].includes(request.method)) return bad(405, 'Método no permitido');
  const acceso = await deps.acceso(request, env);
  if (!acceso.ok) return sinAcceso();
  return request.method === 'POST' ? crearLink(request, env, deps, acceso.email) : listarLinks(request, deps, acceso);
}

export async function handleLinksReactivar(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const acceso = await deps.acceso(request, env);
  if (!acceso.ok) return sinAcceso();
  const d = await readJson(request);
  if (typeof d.id !== 'string') return bad(400, 'Datos inválidos');
  const vence = await agenda.reactivarLink(deps.db, d.id, deps.ahora());
  if (!vence) return bad(409, 'Este link no se puede reactivar: está vigente o ya se usó.');
  return json(200, { ok: true, vence_en: vence });
}

export async function handleLinksBorrar(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const acceso = await deps.acceso(request, env);
  if (!acceso.ok) return sinAcceso();
  const d = await readJson(request);
  if (typeof d.id !== 'string') return bad(400, 'Datos inválidos');
  const r = await agenda.borrarLink(deps.db, d.id);
  if (r === 'usado') return bad(409, 'Este link ya se usó: no se puede borrar.');
  if (!r) return bad(404, 'Este link ya no existe.');
  return json(200, { ok: true });
}

// Reservas del panel /panel/: una sola lista con las citas agendadas con link y
// las pagadas en la página web (pedido de Alejandro, 2026-10-15). «Agendó» es
// cuándo se usó el link o, en la web, cuándo se aprobó el pago.
const CAMPOS_AGENDADO = `r.id, r.estado, r.producto, r.duracion_meses, r.monto_centimos, r.duracion_min, r.inicio_utc, r.modalidad, r.nutricionista_id,
  r.link_id, l.paciente_nuevo, l.plan, l.cita, l.creado_por, u.nombre AS creado_por_nombre, p.metodo, p.neto_centimos,
  COALESCE(l.usado_en, p.creado_en, r.creado_en) AS agendado_en,
  c.apellido_paterno, c.apellido_materno, c.nombres, c.nombre, c.dni, c.email, c.whatsapp, c.fecha_nacimiento,
  r.calendario_editado_en, r.calendario_cambios, r.calendario_revisar, r.cancelada_en_panel,
  r.editada_en, r.editada_por, r.edicion_cambios, r.pareja_id, r.pareja_orden, r.pasarela,
  (SELECT COALESCE(c2.nombre, c2.nombres) FROM reservas r2 JOIN clientes c2 ON c2.id = r2.cliente_id
    WHERE r2.pareja_id = r.pareja_id AND r2.id <> r.id LIMIT 1) AS pareja_con`;
const FROM_AGENDADO = `FROM reservas r JOIN clientes c ON c.id = r.cliente_id
  LEFT JOIN links_agenda l ON l.reserva_id = r.id AND r.link_id IS NOT NULL
  LEFT JOIN equipo_usuarios u ON u.email = l.creado_por
  LEFT JOIN pagos p ON p.id = (SELECT id FROM pagos WHERE reserva_id = COALESCE(r.pareja_id, r.id) AND estado = 'approved' ORDER BY creado_en DESC LIMIT 1)
  WHERE ((r.link_id IS NOT NULL AND l.id IS NOT NULL AND (r.estado = 'confirmada' OR r.cancelada_en_panel IS NOT NULL))
    OR (r.link_id IS NULL AND (r.estado IN ('confirmada', 'pagada_sin_hora') OR r.cancelada_en_panel IS NOT NULL)))`;
const ORDEN_AGENDADO = 'ORDER BY agendado_en DESC, r.id DESC';

// Clave del plan como la guardan los links, para que la web y los links digan lo mismo.
const planWeb = (r) => (['evaluacion', 'basico', 'pareja_mes'].includes(r.producto) ? r.producto : `${r.producto}:${r.duracion_meses}`);
const sesionesBase = (plan, cita) => {
  const total = citasDePlan(plan).length;
  return total && /^\d+$/.test(String(cita)) ? `${cita}/${total}` : null;
};
const eventoWeb = (min) => (min === 60 ? 'Sesión de 1 hora' : `Sesión de ${min} min`);
const soles = (c) => `S/${String(Math.round(c / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
// El neto lleva céntimos (la comisión no es redonda): «S/305,12».
const solesExactos = (c) => `S/${(c / 100).toFixed(2).replace('.', ',')}`;
// metodo es el payment_method_id de Mercado Pago (visa, master, yape, account_money…).
// 'transferencia' (21-dic-2026): no pasó por Mercado Pago; la confirmó el equipo en el panel.
const metodoPago = (r) => (!r.metodo ? nombrePasarela(r) : r.metodo === 'transferencia' ? 'Transferencia (confirmada en el panel)'
  : r.metodo === 'account_money' ? 'Saldo de Mercado Pago' : `${nombrePasarela(r)}, ${r.metodo === 'yape' ? 'Yape' : r.metodo.toUpperCase()}`);
const quienCreo = (r) => r.creado_por_nombre || String(r.creado_por || '').split('@')[0] || null;

// El neto de la pareja es del pago entero: la reserva 1 se queda el céntimo impar y la 2 el resto (suman el neto).
const netoDe = (r) => (r.pareja_id && r.neto_centimos != null
  ? (r.pareja_orden === 1 ? Math.ceil(r.neto_centimos / 2) : r.neto_centimos - Math.ceil(r.neto_centimos / 2)) : r.neto_centimos);

const vistaAgendado = (r, deps, ahoraIso) => {
  const link = r.link_id != null;
  const neto = netoDe(r);
  return {
    id: r.id, procedencia: link ? 'link' : 'web', agendado_en: r.agendado_en,
    inicio_utc: r.inicio_utc, etiqueta: etiquetaLima(r.inicio_utc),
    tipo: link ? tipoDeReserva(r)?.nombre ?? r.producto : eventoWeb(r.duracion_min),
    modalidad: r.modalidad, nutricionista: deps.nutricionistas.find((n) => n.id === r.nutricionista_id)?.nombre ?? r.nutricionista_id,
    plan: (link ? etiquetaPlan(r.plan) : etiquetaPlan(planWeb(r)) ?? cotizar(r.producto, r.duracion_meses)?.titulo ?? r.producto) ?? SIN_DATO,
    cita: link ? etiquetaCita(r.plan, r.cita) ?? SIN_DATO : null,
    apellido_paterno: r.apellido_paterno, apellido_materno: r.apellido_materno, nombres: r.nombres || r.nombre, dni: r.dni, email: r.email,
    whatsapp: r.whatsapp, pais: paisDeTelefono(r.whatsapp), fecha_nacimiento: r.fecha_nacimiento, paciente_nuevo: link ? r.paciente_nuevo : null,
    pago: link ? 'Pagó por fuera' : soles(r.monto_centimos),
    pago_detalle: link ? (quienCreo(r) ? `Link de ${quienCreo(r)}` : null)
      : r.estado === 'pagada_sin_hora' ? 'Pagó pero perdió la hora: elegir otra' : metodoPago(r),
    pasarela: link || r.metodo === 'transferencia' ? null : nombrePasarela(r),
    sin_hora: r.estado === 'pagada_sin_hora',
    // Para pegar en la base maestra: el producto sin la duración y los soles como número.
    producto: PRODUCTOS.find((x) => x.id === String(link ? r.plan : r.producto).split(':')[0])?.etiqueta ?? null,
    producto_id: String(link ? r.plan ?? '' : r.producto).split(':')[0] || null,
    // Columna N de la base: qué cita es sobre el total («2/7»). La web es siempre la 1ra.
    sesiones: sesionesBase(link ? r.plan : planWeb(r), link ? r.cita : '1'),
    soles: link ? null : r.monto_centimos / 100,
    // Neto de Mercado Pago o Culqi (pagos web desde 2026-10-21). Los links pagan por fuera, sin descuento.
    neto: link || neto == null ? null : solesExactos(neto),
    // El mismo neto como número, para la columna P de la base maestra (Romi, 2026-10-22).
    neto_soles: link || neto == null ? null : neto / 100,
    cancelada: r.cancelada_en_panel != null,
    nutricionista_id: r.nutricionista_id, duracion_min: r.duracion_min ?? 60,
    // Las pasadas se editan para reagendar al que no vino (2026-10-26); cancelar, solo las futuras.
    editable: r.estado === 'confirmada' && r.cancelada_en_panel == null,
    cancelable: r.estado === 'confirmada' && r.cancelada_en_panel == null && r.inicio_utc > ahoraIso,
    edicion: r.editada_en ? { en: r.editada_en, por: r.editada_por, cambios: r.edicion_cambios } : null,
    revisar: r.calendario_revisar ?? null,
    calendario: r.calendario_editado_en ? { editado_en: r.calendario_editado_en, cambios: r.calendario_cambios } : null,
    // Solo las parejas llevan la clave: las filas individuales quedan idénticas.
    ...(r.pareja_id ? { pareja: { orden: r.pareja_orden, con: r.pareja_con } } : {}),
  };
};

// Las últimas agendadas primero (pedido de Alejandro, 2026-10-15), no por fecha de la cita.
// La pagada que perdió su hora sale siempre en Próximas: hay que darle otra.
export async function handleAgendados(request, env, deps) {
  if (request.method !== 'GET') return bad(405, 'Método no permitido');
  const acceso = await deps.acceso(request, env);
  if (!acceso.ok) return sinAcceso();
  const q = new URL(request.url).searchParams;
  const ahoraIso = deps.ahora().toISOString();
  // ?id=: una sola cita, sin periodo ni tramo. Lo usa «Abrir cita» del cajón de «Disponibilidad».
  if (q.has('id')) {
    const { results } = await deps.db.prepare(`SELECT ${CAMPOS_AGENDADO} ${FROM_AGENDADO} AND r.id = ?1`).bind(String(q.get('id'))).all();
    return json(200, { ok: true, email: acceso.email, admin: acceso.admin === true,
      filas: results.map((r) => vistaAgendado(r, deps, ahoraIso)), total: results.length, pagina: 1, por_pagina: POR_PAGINA });
  }
  const tramo = q.get('tramo') || 'proximas';
  if (!['proximas', 'pasadas'].includes(tramo)) return bad(400, 'Filtros inválidos');
  const rango = rangoPeriodo({ periodo: q.get('periodo') || '30', desde: q.get('desde'), hasta: q.get('hasta') }, deps.ahora(),
    tramo === 'proximas' ? 'futuro' : 'pasado');
  if (!rango) return bad(400, 'Filtros inválidos');
  const p = pagina(q.get('pagina'));
  const enRango = `(?1 IS NULL OR r.inicio_utc >= ?1) AND (?2 IS NULL OR r.inicio_utc < ?2)`;
  const donde = `${FROM_AGENDADO} AND ${filtroTexto} AND ${tramo === 'proximas'
    ? `(r.estado = 'pagada_sin_hora' OR (${enRango} AND r.inicio_utc >= ?4))`
    : `r.estado <> 'pagada_sin_hora' AND ${enRango} AND r.inicio_utc < ?4`}`;
  const args = [rango.desde, rango.hasta, busqueda(q.get('q')), ahoraIso];
  const { n } = await deps.db.prepare(`SELECT COUNT(*) AS n ${donde}`).bind(...args).first();
  const { results } = await deps.db.prepare(
    `SELECT ${CAMPOS_AGENDADO} ${donde} ${ORDEN_AGENDADO} LIMIT ${POR_PAGINA} OFFSET ?5`,
  ).bind(...args, (p - 1) * POR_PAGINA).all();
  return json(200, { ok: true, email: acceso.email, admin: acceso.admin === true,
    filas: results.map((r) => vistaAgendado(r, deps, ahoraIso)), total: n, pagina: p, por_pagina: POR_PAGINA });
}

// DNI y WhatsApp como texto en Google Sheets y en Excel: la celda va como
// fórmula ="…" (las dos la muestran como texto y conservan el cero inicial y el +).
// Solo se arma con letras y dígitos, así que no se puede colar otra fórmula;
// cualquier otra cosa sale como celda normal (neutralizada).
const textoFijo = (v) => {
  const s = String(v ?? '');
  return /^\+?[0-9A-Za-z]{1,20}$/.test(s) ? `"=""${s}"""` : celda(s);
};

export async function handleAgendadosCsv(request, env, deps) {
  if (request.method !== 'GET') return bad(405, 'Método no permitido');
  const acceso = await deps.acceso(request, env);
  if (!acceso.ok) return sinAcceso();
  const ids = String(new URL(request.url).searchParams.get('ids') || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!ids.length || ids.length > MAX_CSV) return bad(400, `Elige entre 1 y ${MAX_CSV} citas.`);
  // Un solo parámetro JSON: D1 no acepta más de 100 parámetros por consulta.
  const { results } = await deps.db.prepare(
    `SELECT ${CAMPOS_AGENDADO} ${FROM_AGENDADO} AND r.cancelada_en_panel IS NULL AND r.id IN (SELECT value FROM json_each(?1)) ${ORDEN_AGENDADO}`,
  ).bind(JSON.stringify(ids)).all();
  // Mismo orden que la tabla del panel, que sigue a la base maestra: APELLIDOS, NOMBRES, DNI, CORREO, NÚMERO,
  // NACIMIENTO, PAÍS, FECHA (pedido de Alejandro, 2026-10-16) y después el resto.
  const cab = ['Apellidos', 'Nombres', 'DNI', 'Correo', 'Número', 'Nacimiento', 'País', 'Fecha (Lima)', 'Evento', 'Plan', 'Cita', 'Pago', 'Neto',
    'Detalle del pago', 'Paciente', 'Modalidad', 'Nutricionista', 'Procedencia', 'Agendó (Lima)', 'Pasarela'];
  const filas = results.map((r) => {
    const v = vistaAgendado(r, deps, deps.ahora().toISOString());
    return [celda([v.apellido_paterno, v.apellido_materno].filter(Boolean).join(' ')), celda(v.nombres), textoFijo(v.dni), celda(v.email), textoFijo(v.whatsapp),
      celda(v.fecha_nacimiento), celda(v.pais), celda(v.sin_hora ? 'Sin hora' : lima(v.inicio_utc)), celda(v.tipo), celda(v.plan), celda(v.cita ?? ''), celda(v.pago),
      celda(v.neto ?? ''), celda(v.pago_detalle), celda(v.paciente_nuevo == null ? '' : v.paciente_nuevo ? 'Nuevo' : 'Ya paciente'),
      celda(v.modalidad === 'video' ? 'Virtual' : 'Presencial'), celda(v.nutricionista),
      celda(v.procedencia === 'link' ? 'Link enviado' : 'Página web'), celda(lima(v.agendado_en)), celda(v.pasarela ?? '')].join(',');
  });
  // Sin «sep=,»: es una directiva de Excel y Google Sheets la importa como una fila más.
  const csv = [cab.map(celda).join(','), ...filas].join('\r\n');
  return new Response(`﻿${csv}\r\n`, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="agendados-ajl-${fechaLima(deps.ahora())}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}

// Botones de las reservas marcadas para revisar (evento borrado o movido a una hora ocupada).
export async function handleRevision(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const acceso = await deps.acceso(request, env);
  if (!acceso.ok) return sinAcceso();
  const d = await readJson(request);
  if (typeof d.id !== 'string' || !['cancelar', 'mantener'].includes(d.accion)) return bad(400, 'Datos inválidos');
  const hecho = await resolverRevision(deps.db, { id: d.id, accion: d.accion, ahora: deps.ahora() });
  if (!hecho) return bad(404, 'Esa reserva ya no está para revisar. Recarga la página.');
  return json(200, { ok: true });
}

// Citas nuevas desde la última visita de quien abre el panel. Se llama una vez
// al cargar la página: devuelve la visita anterior (la primera vez, las últimas
// 24 h) y cuántas citas se agendaron después, y guarda esta visita.
const PRIMERA_VISITA_MS = 24 * 3600 * 1000;

export async function handleVisita(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const acceso = await deps.acceso(request, env);
  if (!acceso.ok) return sinAcceso();
  const ahora = deps.ahora();
  const previa = await deps.db.prepare('SELECT visto_en FROM equipo_visitas WHERE email = ?1').bind(acceso.email).first();
  const desde = previa?.visto_en ?? new Date(ahora.getTime() - PRIMERA_VISITA_MS).toISOString();
  const { n } = await deps.db.prepare(
    `SELECT COUNT(*) AS n ${FROM_AGENDADO} AND r.cancelada_en_panel IS NULL AND COALESCE(l.usado_en, p.creado_en, r.creado_en) > ?1`,
  ).bind(desde).first();
  await deps.db.prepare(`INSERT INTO equipo_visitas (email, visto_en) VALUES (?1, ?2)
    ON CONFLICT (email) DO UPDATE SET visto_en = excluded.visto_en`).bind(acceso.email, ahora.toISOString()).run();
  return json(200, { ok: true, desde, primera: !previa, nuevas: n });
}
