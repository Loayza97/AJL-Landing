// ─── Rastreo del origen · lo común: prueba, robots, topes y eventos ─────────
// Los topes protegen el cupo diario de escritura de D1 (plan gratuito), que se
// comparte con la reserva: el peor día de este sistema no puede gastar más de la
// mitad. Cada evento escribe 2 filas (la cuenta del día y el evento) y cada
// registro nuevo unas 6 (la fila, 3 índices y la cuenta), así que 10.000 eventos
// y 2.000 registros quedan bajo 50.000.
import { origenValido } from '../../src/data/origen.js';

export const TOPE_EVENTOS = 10000;
export const TOPE_REGISTROS = 2000;
export const COOKIE_EQUIPO = 'ajl_equipo_guia';
const PRODUCCION = new Set(['www.ajlnutricion.com', 'ajlnutricion.com']);
const ROBOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|headless|curl|wget/i;
const VISITA_RE = /^[A-Za-z0-9_-]{6,40}$/;

export function leerCookie(request, nombre) {
  const m = (request.headers.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${nombre}=([^;]+)`));
  return m ? m[1] : null;
}

// Prueba: el pedido no llegó al dominio de producción, o el aparato está marcado
// como del equipo (`?equipo=1` en la web). Se decide por el dominio del pedido,
// no por PUBLIC_SITE_URL, que en la vista previa apunta a otra dirección.
export function esPrueba(request) {
  let host = '';
  try { host = new URL(request.url).hostname; } catch {}
  return !PRODUCCION.has(host) || leerCookie(request, COOKIE_EQUIPO) === '1';
}

export const esRobot = (request) => ROBOT.test(request.headers.get('User-Agent') || '');
export const visitaValida = (v) => (typeof v === 'string' && VISITA_RE.test(v) ? v : null);
export const diaUtc = (ahora) => ahora.toISOString().slice(0, 10);

// Hora en que el origen llegó a la pestaña, la que manda el navegador. Si no es
// una fecha de las últimas 24 horas, la del servidor.
export function horaOrigen(oe, ahora) {
  const t = typeof oe === 'string' ? Date.parse(oe) : NaN;
  if (!Number.isFinite(t) || t > ahora.getTime() + 60000 || t < ahora.getTime() - 86400000) return ahora.toISOString();
  return new Date(t).toISOString();
}

// Suma 1 a la cuenta del día si no llegó al tope. Una sola sentencia: dos
// pedidos a la vez no pueden pasarse del tope. Devuelve si hubo cupo.
export async function reservarCupo(db, dia, campo, tope) {
  if (campo !== 'eventos' && campo !== 'registros') throw new Error('campo inválido');
  const r = await db.prepare(
    `INSERT INTO rastreo_dia (dia, ${campo}) VALUES (?1, 1)
     ON CONFLICT (dia) DO UPDATE SET ${campo} = ${campo} + 1 WHERE ${campo} < ?2`,
  ).bind(dia, tope).run();
  return (r.meta?.changes ?? 0) > 0;
}

const corto = (s, n) => (typeof s === 'string' && s ? s.slice(0, n) : null);

// Anota un evento si hay cupo. Nunca lanza: medir no puede romper la página.
export async function anotarEvento(db, request, ahora, { visita, evento, origen, guia_id, pagina, detalle }) {
  try {
    if (!(await reservarCupo(db, diaUtc(ahora), 'eventos', TOPE_EVENTOS))) return false;
    await db.prepare(
      `INSERT INTO rastreo_eventos (creado_en, visita, evento, origen, guia_id, pagina, detalle, prueba)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
    ).bind(ahora.toISOString(), visita, evento, origenValido(origen), corto(guia_id, 64), corto(pagina, 200),
      corto(detalle, 60), esPrueba(request) ? 1 : 0).run();
    return true;
  } catch {
    return false;
  }
}
