// ─── Rastreo del origen · lo común: prueba, robots, topes y eventos ─────────
// Los topes protegen el cupo diario de escritura de D1 (plan gratuito: 100.000), que se comparte con la reserva.
// D1 cuenta cada fila, cada entrada de índice y, en las tablas con AUTOINCREMENT, una más por alta. Medido con este código
// en D1 local el 29-dic-2026 (meta.rows_written):
//   un pedido completo del plan de 2 días, con su correo de entrega: 41;
//   una llegada u otro evento: 4; abrir un plan: 5 (su evento y la fila del plan).
// Peor día, sin contar los correos de la serie: 1.000 × 41 + 10.000 × 4 = 81.000. Cabe.
// TOPE_REGISTROS bajó de 2.000 a 1.000.
import { origenValido } from '../../src/data/origen.js';
import { clientIp } from '../http.mjs';

export const TOPE_EVENTOS = 10000;
export const TOPE_REGISTROS = 1000;
// Las llegadas desde un correo y los toques a botones (29-dic-2026), y los pasos dentro del plan (30-dic-2026, hasta 3 por
// visita), salen del mismo cupo de eventos, pero solo hasta aquí:
// lo que queda se reserva para las visitas y para las respuestas de «Quiero mi plan», que sin cupo no se pueden guardar.
// El peor día no cambia: el tope total de eventos es el mismo. Cada una escribe 4 filas.
export const TOPE_MEDICION = 6000;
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
  if (!['eventos', 'registros', 'avisos'].includes(campo)) throw new Error('campo inválido');
  const r = await db.prepare(
    `INSERT INTO rastreo_dia (dia, ${campo}) VALUES (?1, 1)
     ON CONFLICT (dia) DO UPDATE SET ${campo} = ${campo} + 1 WHERE ${campo} < ?2`,
  ).bind(dia, tope).run();
  return (r.meta?.changes ?? 0) > 0;
}

// ─── Topes del aviso «ya pediste tu plan» ───
// Frenan a quien pruebe correos o números en masa para saber quién pidió el plan.
export const TOPE_AVISOS_VISITANTE = 3; // avisos que ve un mismo visitante en 24 h
export const TOPE_AVISOS_DIA = 200;     // avisos que muestra toda la web en un día
const DIA_MS = 86400000;
export const DIAS_TOPES = 30;           // lo que se guardan las filas de recurso_reenvios

// Huella con un secreto del servidor (HUELLA_SECRETO): sin él, no se puede deshacer probando valores.
export async function huellaSecreta(secreto, texto) {
  const bytes = (s) => new TextEncoder().encode(s);
  const llave = await crypto.subtle.importKey('raw', bytes(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', llave, bytes(texto)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Borra las filas de topes vencidas. La llama quien escribe una, porque la tarea de borrado está apagada.
export async function limpiarTopes(db, ahora) {
  await db.prepare('DELETE FROM recurso_reenvios WHERE creado_en < ?1').bind(new Date(ahora.getTime() - DIAS_TOPES * DIA_MS).toISOString()).run();
}

// ¿Se le puede mostrar un aviso a este visitante? Si sí, lo cuenta. La dirección de internet no se guarda: solo su huella,
// que cambia cada día; por eso se cuentan la de hoy y la de ayer. El tope va dentro de la instrucción que escribe.
export async function reservarAviso(db, request, ahora, secreto) {
  const ayer = new Date(ahora.getTime() - DIA_MS);
  const huella = (dia) => huellaSecreta(secreto, `visitante|${clientIp(request) || 'sin-ip'}|${diaUtc(dia)}`);
  await limpiarTopes(db, ahora);
  const r = await db.prepare(
    `INSERT INTO recurso_reenvios (huella, tipo, enviado, creado_en)
     SELECT ?1, 'consulta', 0, ?3 WHERE (SELECT COUNT(*) FROM recurso_reenvios
       WHERE huella IN (?1, ?2) AND tipo = 'consulta' AND creado_en > ?4) < ?5`,
  ).bind(await huella(ahora), await huella(ayer), ahora.toISOString(), ayer.toISOString(), TOPE_AVISOS_VISITANTE).run();
  return (r.meta?.changes ?? 0) > 0 && reservarCupo(db, diaUtc(ahora), 'avisos', TOPE_AVISOS_DIA);
}

const corto = (s, n) => (typeof s === 'string' && s ? s.slice(0, n) : null);

// Anota un evento si hay cupo. Nunca lanza: medir no puede romper la página.
export async function anotarEvento(db, request, ahora, { visita, evento, origen, guia_id, pagina, detalle }, tope = TOPE_EVENTOS) {
  try {
    if (!(await reservarCupo(db, diaUtc(ahora), 'eventos', tope))) return false;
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
