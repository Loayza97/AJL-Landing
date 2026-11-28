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
export const pasarAVideo = (f) => enviar('/api/equipo/editar', { id: f.reservaId, inicio: f.inicio, modalidad: 'video', nutricionista: f.nutricionista ?? f.nutricionistaId });
