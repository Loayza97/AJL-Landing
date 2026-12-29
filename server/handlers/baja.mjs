// ─── Las dos bajas de correo · /api/baja (25-dic-2026; dos desde el 29-dic-2026) ─────
// El enlace de cada correo lleva un código al azar de la persona: /baja/?t=<código>. El código dice quién; `de`, de qué:
//   sin `de`       los correos de los recursos gratis (así son todos los enlaces ya enviados). Detiene la serie.
//   de=novedades   las novedades y ofertas. Hoy la web no envía ninguna: el enlace queda listo para cuando exista ese correo.
// Son dos bajas separadas. Ninguna frena el enlace de un pedido ni los avisos de una videollamada.
// GET   dice si el código existe y si ya estaba de baja. No da de baja: los lectores de correo abren los enlaces
//       solos, por eso la página pide tocar un botón.
// POST  (con ?t= o { t, de } en el cuerpo) da de baja. También lo usa el «darse de baja» de Gmail y otros
//       (List-Unsubscribe-Post: un POST a la misma dirección).
// No borra a la persona.
import { json, readJson } from '../http.mjs';
import { darDeBaja, estadoDeBaja, ALCANCES } from '../recursos/leads.mjs';

const TOKEN_RE = /^[A-Za-z0-9_-]{16,40}$/;
const bad = (status, error) => json(status, { ok: false, error });

export async function handleBaja(request, env, deps) {
  const u = new URL(request.url);
  let t = u.searchParams.get('t');
  let de = u.searchParams.get('de');
  if (request.method === 'POST' && !t) {
    const ct = request.headers.get('Content-Type') || '';
    if (!ct.includes('form')) ({ t, de = null } = await readJson(request));
  }
  // Un alcance que no se reconoce no se adivina: daría de baja de lo que la persona no pidió.
  const alcance = de == null ? 'recursos' : de;
  if (!TOKEN_RE.test(t || '') || !Object.hasOwn(ALCANCES, alcance)) return bad(404, 'Enlace no válido');
  const estado = await estadoDeBaja(deps.db, t, alcance);
  if (!estado) return bad(404, 'Enlace no válido');
  if (request.method === 'GET') return json(200, { ok: true, yaDeBaja: estado.deBaja });
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  await darDeBaja(deps.db, t, alcance, deps.ahora().toISOString());
  return json(200, { ok: true, yaDeBaja: true });
}
