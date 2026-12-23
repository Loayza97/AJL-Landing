// ─── Prueba A/B del botón de la portada y video de la portada · AJL Nutrición ─
// POST /api/ab  { evento: 'vista' | 'click', variante: 'a' | 'b' }
//   Cuenta, sin identificar a nadie, cuántas personas ven y tocan cada versión
//   del botón. Las reservas pagadas por versión salen de reservas.variante.
// POST /api/ab  { experimento: 'hero_navidad', evento: 'click', variante: 'a' | 'b' }
//   Clic al cupón de Navidad de la portada, para compararlo con los clics al botón.
// POST /api/ab  { experimento: 'menu_agendar', evento: 'click', variante: 'a' | 'b' | '-' }
//   El botón «Agendar» del menú; «-» es quien no pasó por la portada.
// POST /api/ab  { experimento: 'hero_testimonios', evento: 'click', variante: 'a' | 'b' }
//   El enlace «Mira sus testimonios» junto a la cifra de pacientes de la portada.
// POST /api/ab  { experimento: 'video_como_trabajamos', evento: 'play' | 'p50' | 'p100', variante: 'a' | 'b' }
//   Cuenta cuántas veces se da play al video «cómo trabajamos» de la portada y
//   cuántas llegan a la mitad y al final. La variante es la del botón que vio
//   esa persona, para cruzar ambas cosas. Necesita la migración 0020.
// POST /api/ab  { experimento: 'video_reservar' | 'video_reservar_silencio', evento, variante: 'a' | 'b' | '-' }
//   El mismo video en el paso 1 de /reservar/: vistas, activaciones de sonido y avance, con y sin sonido.
//   La variante es «-» cuando la persona entró directo a /reservar/ y nunca vio el botón de la portada.
// POST /api/ab  { experimento: 'reservar_p4' | 'reservar_p4_escribe' | 'reservar_p4_contacto' | 'reservar_p4_enviado' | 'reservar_p4_transferencia', evento, variante }
//   Hasta dónde llega cada hora apartada en el paso 4 (el formulario de datos y pago). Una vez por hora
//   apartada. No viaja nada de lo escrito: solo que ocurrió.
// POST /api/ab  { experimento: 'reservar_p1' | 'reservar_p3' | 'reservar_hora', evento: 'vista', variante }
//   Los pasos de antes del 4 en /reservar/: llegó a elegir acompañamiento, llegó al calendario, tocó una hora.
//   Una vez por pestaña. El embudo por día: scripts/embudo-reserva.sql.
import { json, empty, readJson } from '../http.mjs';

const EXPERIMENTOS = {
  hero_cta: new Set(['vista', 'click']),
  // Cupón de Navidad de la portada (12-dic-2026): solo el clic; las vistas son las de hero_cta.
  hero_navidad: new Set(['click']),
  // Botón «Agendar» del menú (20-dic-2026): solo el clic. En computadora compite con el botón de la portada;
  // se cuenta aparte para que el clic/vista de hero_cta se siga pudiendo comparar con lo anterior.
  menu_agendar: new Set(['click']),
  // Enlace «Mira sus testimonios» junto a la cifra de pacientes de la portada (propuesta, 23-dic-2026): solo el clic.
  hero_testimonios: new Set(['click']),
  video_como_trabajamos: new Set(['play', 'p50', 'p100']),
  // Video del paso 1 de /reservar/ (29-nov-2026). Arranca solo y en silencio, así que «play» es quien activó el sonido.
  video_reservar: new Set(['vista', 'play', 'p50', 'p100']),
  video_reservar_silencio: new Set(['p50', 'p100']),
  // Paso 4 de /reservar/ (29-nov-2026): para saber dónde se detiene quien aparta una hora y no paga, antes de
  // decidir si conviene pedir nombre y WhatsApp en una pantalla previa. Cada hito es un «experimento» para no
  // tocar el CHECK de la tabla. Se comparan con las filas de `reservas` (horas apartadas y pagadas).
  reservar_p4: new Set(['vista', 'click']),   // llegó al paso 4 · tocó «Pagar» (con o sin errores)
  reservar_p4_escribe: new Set(['vista']),    // escribió algo en un campo de texto
  reservar_p4_contacto: new Set(['vista']),   // dejó escritos el nombre y un WhatsApp completo
  reservar_p4_enviado: new Set(['vista']),    // el servidor aceptó los datos: sale a Mercado Pago
  reservar_p4_transferencia: new Set(['vista']), // el servidor aceptó los datos: pagará por transferencia (21-dic-2026)
  // Pasos anteriores de /reservar/ (20-dic-2026): hasta entonces solo se contaba desde el paso 4 y no se sabía
  // cuántos empezaban ni cuántos se iban en el calendario. Una vez por pestaña.
  reservar_p1: new Set(['vista']),            // llegó al paso 1 (elegir acompañamiento)
  reservar_p3: new Set(['vista']),            // llegó al paso 3 (calendario)
  reservar_hora: new Set(['vista']),          // tocó una hora, antes de que el servidor la aparte
};
const VARIANTES = new Set(['a', 'b']);
// Quien entra directo a /reservar/ (un link, un favorito) nunca vio el botón de la portada: no tiene
// versión. Se cuenta igual, con «-», para que el video del paso 1 mida a todos y no solo a quien pasó por la portada.
const SIN_VERSION = '-';
const ADMITEN_SIN_VERSION = new Set(['video_reservar', 'video_reservar_silencio',
  'reservar_p4', 'reservar_p4_escribe', 'reservar_p4_contacto', 'reservar_p4_enviado', 'reservar_p4_transferencia',
  'reservar_p1', 'reservar_p3', 'reservar_hora', 'menu_agendar']);

export async function handleAb(request, env, deps) {
  if (request.method !== 'POST') return json(405, { ok: false, error: 'Método no permitido' });
  const d = await readJson(request);
  // Sin «experimento» es el botón: así lo manda el script de la portada desde el 12-oct-2026.
  const experimento = d.experimento ?? 'hero_cta';
  const eventos = Object.hasOwn(EXPERIMENTOS, experimento) ? EXPERIMENTOS[experimento] : null;
  const versionValida = VARIANTES.has(d.variante) || (d.variante === SIN_VERSION && ADMITEN_SIN_VERSION.has(experimento));
  if (!eventos || !eventos.has(d.evento) || !versionValida) return json(400, { ok: false, error: 'Evento no reconocido' });
  await deps.db.prepare('INSERT INTO ab_eventos (experimento, variante, evento, creado_en) VALUES (?1, ?2, ?3, ?4)')
    .bind(experimento, d.variante, d.evento, deps.ahora().toISOString()).run();
  return empty(204);
}

// Resumen por versión: vistas, clics y reservas pagadas.
export async function resultadosAb(db) {
  const { results } = await db.prepare(
    `SELECT v.variante,
       (SELECT COUNT(*) FROM ab_eventos e WHERE e.experimento = ?1 AND e.variante = v.variante AND e.evento = 'vista') AS vistas,
       (SELECT COUNT(*) FROM ab_eventos e WHERE e.experimento = ?1 AND e.variante = v.variante AND e.evento = 'click') AS clics,
       (SELECT COUNT(*) FROM reservas r WHERE r.variante = v.variante AND r.estado IN ('confirmada', 'pagada_sin_hora')) AS reservas_pagadas
     FROM (SELECT 'a' AS variante UNION ALL SELECT 'b') v ORDER BY v.variante`,
  ).bind('hero_cta').all();
  return results;
}

// Resumen del video por versión del botón: plays, llegadas a la mitad y al final.
export async function resultadosVideo(db) {
  const { results } = await db.prepare(
    `SELECT v.variante,
       (SELECT COUNT(*) FROM ab_eventos e WHERE e.experimento = ?1 AND e.variante = v.variante AND e.evento = 'play') AS plays,
       (SELECT COUNT(*) FROM ab_eventos e WHERE e.experimento = ?1 AND e.variante = v.variante AND e.evento = 'p50') AS mitad,
       (SELECT COUNT(*) FROM ab_eventos e WHERE e.experimento = ?1 AND e.variante = v.variante AND e.evento = 'p100') AS completos
     FROM (SELECT 'a' AS variante UNION ALL SELECT 'b') v ORDER BY v.variante`,
  ).bind('video_como_trabajamos').all();
  return results;
}
