// ─── Rastreo del origen · resultados para el panel ──────────────────────────
// Qué trae cada video: visitas → empezaron → dejaron sus datos → pidieron taller
// → tocaron WhatsApp → compraron en la web (y S/) → agendaron con link.
//
// Reglas (diseño del 8/9-dic-2026):
// - Compra en la web = lo que el panel ya llama venta: reserva `confirmada` o
//   `pagada_sin_hora`, sin link del equipo, una por pareja. Fecha y monto del
//   primer cobro aprobado (pago único o primer cobro mensual). Monto completo.
// - La compra va al ÚLTIMO origen de esa persona antes del pago, hasta 60 días.
//   También se muestra el PRIMERO (sin ventana), contado aparte y sin monto.
// - Persona = mismo WhatsApp (últimos 9 dígitos) o mismo correo (minúsculas).
// - Las filas de prueba nunca entran.
// Las filas se filtran en SQL por fecha; el cruce por persona se hace aquí sobre
// pocas filas (las del periodo).

export const VENTANA_DIAS = 60;
const DIA = 86400000;
const ESTADOS_VENTA = "('confirmada', 'pagada_sin_hora')";

export const claveWa = (w) => { const d = String(w || '').replace(/\D/g, ''); return d.length >= 7 ? d.slice(-9) : null; };
export const claveEmail = (e) => { const s = String(e || '').trim().toLowerCase(); return s.includes('@') ? s : null; };
const misma = (a, b) => (a.wa && a.wa === b.wa) || (a.email && a.email === b.email);

// Las pasadas de los recursos gratis (`capturas`), con sus contactos como los escribió la persona en cada una.
const CAPTURAS = `capturas c LEFT JOIN lead_identificadores e ON e.id = c.correo_id
  LEFT JOIN lead_identificadores w ON w.id = c.whatsapp_id`;

// Toda pasada con origen hasta `hasta`: registros de guías, de los recursos gratis y reservas.
async function pasadas(db, hasta) {
  const { results: g } = await db.prepare(
    `SELECT origen, COALESCE(origen_en, creado_en) AS en, whatsapp, email FROM guia_registros
     WHERE prueba = 0 AND origen IS NOT NULL AND (whatsapp IS NOT NULL OR email IS NOT NULL) AND creado_en <= ?1
     UNION ALL
     SELECT c.origen, COALESCE(c.origen_en, c.creado_en) AS en, w.valor AS whatsapp, e.valor AS email FROM ${CAPTURAS}
     WHERE c.prueba = 0 AND c.origen IS NOT NULL AND (c.whatsapp_id IS NOT NULL OR c.correo_id IS NOT NULL) AND c.creado_en <= ?1`,
  ).bind(hasta).all();
  const { results: r } = await db.prepare(
    `SELECT r.origen, COALESCE(r.origen_en, r.creado_en) AS en, c.whatsapp, c.email FROM reservas r
     LEFT JOIN clientes c ON c.id = r.cliente_id
     WHERE r.origen IS NOT NULL AND r.creado_en <= ?1 AND r.id = COALESCE(r.pareja_id, r.id)`,
  ).bind(hasta).all();
  return [...g, ...r].map((p) => ({ origen: p.origen, en: p.en, wa: claveWa(p.whatsapp), email: claveEmail(p.email) }))
    .filter((p) => p.wa || p.email);
}

// Compras en la web pagadas en el periodo, con fecha y monto del primer cobro aprobado.
async function comprasWeb(db, desde, hasta) {
  const { results } = await db.prepare(
    `WITH cobros AS (
       SELECT reserva_id, creado_en, monto_centimos FROM pagos WHERE estado = 'approved'
       UNION ALL
       SELECT s.reserva_id, sc.creado_en, sc.monto_centimos FROM suscripcion_cobros sc
         JOIN suscripciones s ON s.id = sc.suscripcion_id WHERE sc.estado = 'approved'
     ), primero AS (
       SELECT reserva_id, MIN(creado_en) AS pagado_en FROM cobros GROUP BY reserva_id
     )
     SELECT r.id, r.origen, COALESCE(r.origen_en, r.creado_en) AS origen_en, c.whatsapp, c.email, p.pagado_en,
       (SELECT k.monto_centimos FROM cobros k WHERE k.reserva_id = r.id AND k.creado_en = p.pagado_en LIMIT 1) AS monto_centimos
     FROM reservas r
     JOIN primero p ON p.reserva_id = r.id
     LEFT JOIN clientes c ON c.id = r.cliente_id
     WHERE r.estado IN ${ESTADOS_VENTA} AND r.link_id IS NULL AND r.id = COALESCE(r.pareja_id, r.id)
       AND p.pagado_en >= ?1 AND p.pagado_en < ?2`,
  ).bind(desde, hasta).all();
  return results.map((c) => ({ ...c, wa: claveWa(c.whatsapp), email: claveEmail(c.email) }));
}

// Primera cita de un paciente nuevo agendada con un link del equipo, en el periodo.
async function agendadasConLink(db, desde, hasta) {
  const { results } = await db.prepare(
    `SELECT r.id, r.creado_en AS en, c.whatsapp, c.email FROM reservas r
     JOIN links_agenda l ON l.id = r.link_id
     LEFT JOIN clientes c ON c.id = r.cliente_id
     WHERE l.paciente_nuevo = 1 AND r.estado IN ${ESTADOS_VENTA} AND r.id = COALESCE(r.pareja_id, r.id)
       AND r.creado_en >= ?1 AND r.creado_en < ?2`,
  ).bind(desde, hasta).all();
  return results.map((c) => ({ ...c, wa: claveWa(c.whatsapp), email: claveEmail(c.email) }));
}

// Primer y último origen de una persona antes de `antes`. El último, dentro de la ventana.
export function atribuir(persona, todas, antes, propio = null) {
  const suyas = todas.filter((p) => misma(p, persona) && p.en <= antes);
  if (propio?.origen) suyas.push({ origen: propio.origen, en: propio.en });
  if (!suyas.length) return { primero: null, ultimo: null, otros: [] };
  suyas.sort((a, b) => (a.en < b.en ? -1 : a.en > b.en ? 1 : 0));
  const limite = new Date(Date.parse(antes) - VENTANA_DIAS * DIA).toISOString();
  const enVentana = suyas.filter((p) => p.en >= limite);
  const ultimo = enVentana.length ? enVentana[enVentana.length - 1].origen : null;
  const primero = suyas[0].origen;
  const otros = [...new Set(suyas.map((p) => p.origen))].filter((o) => o !== ultimo);
  return { primero, ultimo, otros };
}

const fila = (origen) => ({
  origen, visitas: 0, empezaron: 0, dejaron_datos: 0, pidieron_taller: 0, tocaron_whatsapp: 0,
  compras: 0, monto_centimos: 0, compras_primer_video: 0, agendaron_con_link: 0, tambien_paso_por: [],
});

export async function resultadosPorOrigen(db, { desde, hasta }) {
  const filas = new Map();
  const de = (o) => { if (!filas.has(o)) filas.set(o, fila(o)); return filas.get(o); };

  const { results: ev } = await db.prepare(
    `SELECT origen, evento, COUNT(DISTINCT visita) AS n FROM rastreo_eventos
     WHERE prueba = 0 AND origen IS NOT NULL AND evento IN ('visita', 'whatsapp') AND creado_en >= ?1 AND creado_en < ?2
     GROUP BY origen, evento`,
  ).bind(desde, hasta).all();
  for (const e of ev) de(e.origen)[e.evento === 'visita' ? 'visitas' : 'tocaron_whatsapp'] = e.n;

  // Guías y recursos gratis («tu plan de 2 días»): los dos cuentan como «empezaron» y «dejaron datos».
  const { results: reg } = await db.prepare(
    `SELECT origen, estado, whatsapp, email, quiere_taller, visita, NULL AS ficha FROM guia_registros
     WHERE prueba = 0 AND creado_en >= ?1 AND creado_en < ?2
     UNION ALL
     SELECT c.origen, c.estado, w.valor, e.valor, 0, c.visita, COALESCE(l.fusionado_en, l.id) FROM ${CAPTURAS}
       LEFT JOIN leads l ON l.id = c.lead_id
     WHERE c.prueba = 0 AND c.creado_en >= ?1 AND c.creado_en < ?2`,
  ).bind(desde, hasta).all();
  const claveDeFicha = new Map(); // una ficha es una persona, aunque en otra pasada haya escrito otro WhatsApp
  const personasConDatos = new Map(); // clave → tiene origen
  const empezaron = new Map();
  const datos = new Map();
  const taller = new Map();
  const sumar = (mapa, o, clave) => { if (!mapa.has(o)) mapa.set(o, new Set()); mapa.get(o).add(clave); };
  for (const r of reg) {
    const clave = claveDeFicha.get(r.ficha) || claveWa(r.whatsapp) || claveEmail(r.email) || `v:${r.visita}`;
    if (r.ficha) claveDeFicha.set(r.ficha, clave);
    if (r.origen) sumar(empezaron, r.origen, r.visita);
    if (r.estado !== 'completa') continue;
    personasConDatos.set(clave, personasConDatos.get(clave) || Boolean(r.origen));
    if (!r.origen) continue;
    sumar(datos, r.origen, clave);
    if (r.quiere_taller) sumar(taller, r.origen, clave);
  }
  for (const [o, s] of empezaron) de(o).empezaron = s.size;
  for (const [o, s] of datos) de(o).dejaron_datos = s.size;
  for (const [o, s] of taller) de(o).pidieron_taller = s.size;

  const todas = await pasadas(db, hasta);
  const compras = await comprasWeb(db, desde, hasta);
  let comprasConOrigen = 0;
  for (const c of compras) {
    const a = atribuir(c, todas, c.pagado_en, c.origen ? { origen: c.origen, en: c.origen_en } : null);
    if (a.ultimo) {
      comprasConOrigen += 1;
      const f = de(a.ultimo);
      f.compras += 1;
      f.monto_centimos += c.monto_centimos || 0;
      for (const o of a.otros) if (!f.tambien_paso_por.includes(o)) f.tambien_paso_por.push(o);
    }
    if (a.primero) de(a.primero).compras_primer_video += 1;
  }
  for (const c of await agendadasConLink(db, desde, hasta)) {
    const a = atribuir(c, todas, c.en);
    if (a.ultimo) de(a.ultimo).agendaron_con_link += 1;
  }

  const personas = [...personasConDatos.values()];
  return {
    resumen: {
      personas_con_datos: personas.length, personas_con_origen: personas.filter(Boolean).length,
      compras: compras.length, compras_con_origen: comprasConOrigen,
    },
    filas: [...filas.values()].sort((a, b) => b.compras - a.compras || b.dejaron_datos - a.dejaron_datos || b.visitas - a.visitas),
  };
}

// Cada origen que recibió visitas: primera, última, de hoy y la última de prueba. Aparte, enlaces rotos.
export async function enlacesVistos(db, ahora) {
  const hoy = ahora.toISOString().slice(0, 10);
  const { results: vistos } = await db.prepare(
    `SELECT origen, MIN(CASE WHEN prueba = 0 THEN creado_en END) AS primera, MAX(CASE WHEN prueba = 0 THEN creado_en END) AS ultima,
       COUNT(DISTINCT CASE WHEN prueba = 0 AND creado_en >= ?1 THEN visita END) AS hoy, MAX(CASE WHEN prueba = 1 THEN creado_en END) AS ultima_prueba
     FROM rastreo_eventos WHERE evento = 'visita' AND origen IS NOT NULL GROUP BY origen ORDER BY MAX(creado_en) DESC LIMIT 300`,
  ).bind(hoy).all();
  const { results: rotos } = await db.prepare(
    `SELECT guia_id, origen, COUNT(*) AS veces, MAX(creado_en) AS ultima FROM rastreo_eventos
     WHERE evento = 'guia_no_encontrada' AND prueba = 0 GROUP BY guia_id, origen ORDER BY ultima DESC LIMIT 100`,
  ).all();
  return { vistos, rotos };
}

// Personas que dejaron sus datos en el periodo, con todo su historial (sin ventana).
export async function personas(db, { desde, hasta }) {
  const { results } = await db.prepare(
    `SELECT id, guia_id, origen, COALESCE(origen_en, creado_en) AS en, nombre, email, whatsapp, respuestas, quiere_taller,
       acepta_novedades, creado_en FROM guia_registros
     WHERE prueba = 0 AND estado = 'completa' AND (whatsapp IS NOT NULL OR email IS NOT NULL)
       AND (whatsapp IN (SELECT whatsapp FROM guia_registros WHERE prueba = 0 AND estado = 'completa' AND creado_en >= ?1 AND creado_en < ?2)
         OR email IN (SELECT email FROM guia_registros WHERE prueba = 0 AND estado = 'completa' AND creado_en >= ?1 AND creado_en < ?2))
     ORDER BY creado_en`,
  ).bind(desde, hasta).all();
  const grupos = [];
  for (const r of results) {
    const p = { wa: claveWa(r.whatsapp), email: claveEmail(r.email) };
    let g = grupos.find((x) => misma(x, p));
    if (!g) { g = { ...p, pasadas: [] }; grupos.push(g); }
    g.wa ||= p.wa; g.email ||= p.email;
    g.nombre = r.nombre; g.whatsapp = r.whatsapp; g.correo = r.email;
    g.respuestas = r.respuestas ? JSON.parse(r.respuestas) : g.respuestas ?? null;
    g.quiere_taller = Boolean(r.quiere_taller) || Boolean(g.quiere_taller);
    g.acepta_novedades = Boolean(r.acepta_novedades);
    g.ultima = r.creado_en;
    g.pasadas.push({ origen: r.origen, guia: r.guia_id, en: r.en });
  }
  return grupos.map(({ wa, email, ...g }) => ({ ...g, primer_video: g.pasadas.find((x) => x.origen)?.origen ?? null,
    ultimo_video: [...g.pasadas].reverse().find((x) => x.origen)?.origen ?? null }))
    .sort((a, b) => (a.ultima < b.ultima ? 1 : -1));
}

// «Quitar de novedades» y «Borrar datos» (solo administradores): por WhatsApp o correo.
async function filasDe(db, { whatsapp, correo }) {
  const wa = claveWa(whatsapp);
  const em = claveEmail(correo);
  if (!wa && !em) return [];
  const { results } = await db.prepare('SELECT id, whatsapp, email FROM guia_registros WHERE whatsapp IS NOT NULL OR email IS NOT NULL').all();
  return results.filter((r) => (wa && claveWa(r.whatsapp) === wa) || (em && claveEmail(r.email) === em)).map((r) => r.id);
}
export async function quitarNovedades(db, persona, ahora) {
  const ids = await filasDe(db, persona);
  for (const id of ids) {
    await db.prepare('UPDATE guia_registros SET acepta_novedades = 0, actualizado_en = ?1 WHERE id = ?2').bind(ahora.toISOString(), id).run();
  }
  return ids.length;
}
export async function borrarDatos(db, persona, ahora) {
  const ids = await filasDe(db, persona);
  for (const id of ids) {
    await db.prepare(
      `UPDATE guia_registros SET nombre = NULL, email = NULL, whatsapp = NULL, respuestas = NULL, dispositivo = NULL,
         acepta_novedades = 0, actualizado_en = ?1 WHERE id = ?2`,
    ).bind(ahora.toISOString(), id).run();
  }
  return ids.length;
}

// Borrado a plazo: a medias, 30 días; completas, 12 meses desde la última pasada de esa persona.
export async function purgarGuias(db, ahora) {
  const iso = ahora.toISOString();
  const hace30 = new Date(ahora.getTime() - 30 * DIA).toISOString();
  const hace12m = new Date(ahora.getTime() - 365 * DIA).toISOString();
  await db.prepare(
    `UPDATE guia_registros SET nombre = NULL, email = NULL, whatsapp = NULL, respuestas = NULL, dispositivo = NULL, actualizado_en = ?1
     WHERE estado = 'parcial' AND creado_en < ?2 AND (nombre IS NOT NULL OR email IS NOT NULL OR whatsapp IS NOT NULL)`,
  ).bind(iso, hace30).run();
  await db.prepare(
    `UPDATE guia_registros SET nombre = NULL, email = NULL, whatsapp = NULL, respuestas = NULL, dispositivo = NULL,
       acepta_novedades = 0, actualizado_en = ?1
     WHERE estado = 'completa' AND creado_en < ?2 AND (whatsapp IS NOT NULL OR email IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM guia_registros n WHERE n.creado_en >= ?2
         AND ((n.whatsapp IS NOT NULL AND n.whatsapp = guia_registros.whatsapp) OR (n.email IS NOT NULL AND n.email = guia_registros.email)))`,
  ).bind(iso, hace12m).run();
}
