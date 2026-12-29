// ─── Rastreo del origen · eventos del navegador ─────────────────────────────
// POST /api/rastreo  { visita, evento: 'visita' | 'whatsapp', origen, pagina, detalle }
//   Lo manda src/scripts/rastreo.js solo cuando la pestaña llegó con un origen:
//   la llegada (una vez por pestaña y por origen) y cada toque a un botón de
//   WhatsApp (detalle = la sección del botón). Sin datos personales ni IP.
//   Responde 204 aunque no anote (robot, tope del día, origen inválido): medir no
//   puede dar errores en la página.
import { json, empty, readJson } from '../http.mjs';
import { origenValido } from '../../src/data/origen.js';
import { anotarEvento, esRobot, visitaValida } from '../rastreo/topes.mjs';

const EVENTOS = new Set(['visita', 'whatsapp']);

export async function handleRastreo(request, env, deps) {
  if (request.method !== 'POST') return json(405, { ok: false, error: 'Método no permitido' });
  const d = await readJson(request);
  const visita = visitaValida(d.visita);
  if (!visita || !EVENTOS.has(d.evento)) return json(400, { ok: false, error: 'Evento no reconocido' });
  const origen = origenValido(d.origen);
  if (!origen || esRobot(request)) return empty(204);
  await anotarEvento(deps.db, request, deps.ahora(), {
    visita, evento: d.evento, origen, pagina: d.pagina, detalle: d.detalle,
  });
  return empty(204);
}
