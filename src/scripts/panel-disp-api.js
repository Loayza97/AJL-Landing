// Pestaña «Disponibilidad»: las llamadas que escriben o simulan (task-8-report.md).
// Cada una devuelve { ok, status, ...cuerpo } y nunca lanza: sin red, status 0 y el
// texto de siempre del panel. Un 401 muestra el login; el borrador no se pierde.
import { mostrarLogin } from './panel-links.js';

export const MSJ_RED = 'No pudimos conectar. Revisa tu conexión e intenta de nuevo.';

async function enviar(url, cuerpo) {
  let r;
  try {
    r = await fetch(url, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
  } catch {
    return { ok: false, status: 0, error: MSJ_RED };
  }
  if (r.status === 401) mostrarLogin();
  const d = await r.json().catch(() => null);
  if (r.ok && d?.ok) return { ...d, ok: true, status: r.status };
  // Un 200 sin cuerpo legible: el servidor pudo hacerlo. Se trata como respuesta perdida (status 0).
  if (r.ok) return { ok: false, status: 0, error: MSJ_RED };
  // Un 5xx sin JSON (un proxy, un corte): tampoco se sabe si llegó a hacerse. Un 503 con el
  // error del servidor en JSON sí dice que no se hizo, y queda como está.
  if (r.status >= 500 && !d) return { ok: false, status: 0, error: MSJ_RED };
  return { ok: false, status: r.status, error: d?.error || MSJ_RED };
}

// { ok, frases, avisos, fuera } o { ok: false, status, error }.
export const simular = (cambios) => enviar('/api/equipo/disponibilidad/simular', { cambios });
// { ok, lote, fuera }; 409 con «Alguien acaba de cambiar este día. Vuelve a abrirlo.».
export const guardar = (cambios, base) => enviar('/api/equipo/disponibilidad/guardar', { cambios, base });
// { ok }; 409 «ya no se puede deshacer…», 404 «ya no está…».
export const deshacer = (lote) => enviar('/api/equipo/disponibilidad/deshacer', { lote });
// «Pasar a video»: POST /api/equipo/editar con la misma hora y nutri. Le avisa al paciente
// (correo y Google Calendar): el cajón lo confirma antes. { ok, calendario: 'ok'|'pendiente' }.
// Una cita a la vez: mientras su envío no vuelve, ningún camino (otro clic, el cajón rehecho,
// otro día y volver) la manda de nuevo. Cada envío le escribe al paciente.
const videoEnVuelo = new Set();
export const pasandoAVideo = (reservaId) => videoEnVuelo.has(reservaId);
export async function pasarAVideo(f) {
  if (videoEnVuelo.has(f.reservaId)) return { ok: false, status: -1, enVuelo: true, error: 'Esa cita ya se está pasando a video.' };
  videoEnVuelo.add(f.reservaId);
  try {
    return await enviar('/api/equipo/editar', { id: f.reservaId, inicio: f.inicio, modalidad: 'video', nutricionista: f.nutricionista ?? f.nutricionistaId });
  } finally {
    videoEnVuelo.delete(f.reservaId);
  }
}
