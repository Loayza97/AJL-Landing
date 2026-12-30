// ─── Rastreo del origen · eventos del navegador ─────────────────────────────
// POST /api/rastreo  { visita, evento: 'visita' | 'whatsapp', origen, pagina, detalle }
//   Lo manda src/scripts/rastreo.js solo cuando la pestaña llegó con un origen:
//   la llegada (una vez por pestaña y por origen) y cada toque a un botón de
//   WhatsApp (detalle = la sección del botón). Sin datos personales ni IP.
// POST /api/rastreo  { visita, evento: 'correo', correo, pagina }   desde qué correo llegó la pestaña.
// POST /api/rastreo  { visita, evento: 'boton', boton }             un botón de la lista corta.
// POST /api/rastreo  { visita, evento: 'whatsapp', pagina: '/dia/…' }  también sin origen.
// POST /api/rastreo  { visita, evento: 'paso', paso }              hasta dónde llega en /mis-2-dias/.
//   Estos cuatro (src/data/medicion-funnel.js) solo aceptan valores de una lista: lo que mande el navegador no se guarda tal cual.
//   Responde 204 aunque no anote (robot, tope del día, origen inválido): medir no
//   puede dar errores en la página.
import { json, empty, readJson } from '../http.mjs';
import { origenValido } from '../../src/data/origen.js';
import { botonValido, BOTONES, correoValido, paginaDelFunnel, pasoPlanValido } from '../../src/data/medicion-funnel.js';
import { anotarEvento, esRobot, visitaValida, TOPE_MEDICION } from '../rastreo/topes.mjs';

const EVENTOS = new Set(['visita', 'whatsapp', 'correo', 'boton', 'paso']);

// Lo que se mide con o sin origen, ya traducido a una fila de rastreo_eventos. null: no es de esta lista.
function delFunnel(d) {
  const pagina = paginaDelFunnel(d.pagina);
  if (d.evento === 'correo') return correoValido(d.correo) && pagina ? { evento: 'visita', pagina, detalle: `correo:${d.correo}` } : null;
  if (d.evento === 'boton') return botonValido(d.boton) ? { evento: 'visita', pagina: BOTONES[d.boton], detalle: `boton:${d.boton}` } : null;
  if (d.evento === 'paso') return pasoPlanValido(d.paso) ? { evento: 'visita', pagina: '/mis-2-dias/', detalle: `plan:${d.paso}` } : null;
  const dia = /^\/dia\/([a-z]+)\/$/.exec(pagina || '');
  return d.evento === 'whatsapp' && dia ? { evento: 'whatsapp', pagina, detalle: `dia-${dia[1]}` } : null;
}

export async function handleRastreo(request, env, deps) {
  if (request.method !== 'POST') return json(405, { ok: false, error: 'Método no permitido' });
  const d = await readJson(request);
  const visita = visitaValida(d.visita);
  if (!visita || !EVENTOS.has(d.evento)) return json(400, { ok: false, error: 'Evento no reconocido' });
  const origen = origenValido(d.origen);
  if (esRobot(request)) return empty(204);
  if (!origen || ['correo', 'boton', 'paso'].includes(d.evento)) {
    const fila = delFunnel(d);
    if (fila) await anotarEvento(deps.db, request, deps.ahora(), { visita, ...fila }, TOPE_MEDICION);
    return empty(204);
  }
  await anotarEvento(deps.db, request, deps.ahora(), {
    visita, evento: d.evento, origen, pagina: d.pagina, detalle: d.detalle,
  });
  return empty(204);
}
