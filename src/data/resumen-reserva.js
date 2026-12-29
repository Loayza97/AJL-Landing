// El resumen que va arriba del formulario de datos y el texto del botón de pago (20-dic-2026).
// Todo sale de lo que responde el servidor al apartar la hora: aquí no hay precios, fechas ni nombres.
import { formatoSoles } from './duraciones.js';
import { culqiConYape, esCulqi } from './pasarelas.js';

const NOMBRE_MODALIDAD = { presencial: 'Presencial', video: 'Virtual' };
const soles = (centimos) => formatoSoles(Math.round(centimos / 100));

/**
 * Lo que el servidor devuelve al apartar (`/api/reservas/apartar`) o al retomar (`/api/reservas/estado`).
 * @typedef {object} ReservaApartada
 * @property {string} titulo            plan y duración, p. ej. «2 sesiones al mes · 3 meses»
 * @property {number} monto_centimos    lo que se cobra ahora (la cuota, si es mensual)
 * @property {string} [etiqueta]        día y hora de la cita, ya escritos
 * @property {'presencial' | 'video'} [modalidad]
 * @property {{ nombre?: string } | null} [nutricionista]
 * @property {'mensual' | 'completo'} [forma]       al apartar
 * @property {'mensual' | 'completo'} [forma_pago]  al retomar
 * @property {boolean | object[]} [pareja]          true al apartar, o las dos citas al retomar
 */

/** @param {ReservaApartada} r */
export const esMensual = (r) => (r.forma ?? r.forma_pago) === 'mensual';
/** @param {ReservaApartada} r */
export const esPareja = (r) => r.pareja === true || Array.isArray(r.pareja);

/**
 * @param {ReservaApartada} r
 * Precio (Alejandro, 21-dic-2026): si paga todo ahora, el monto entero; si paga mes a mes, solo el de cada mes
 * («S/360 al mes»). El servidor ya manda en monto_centimos la cuota cuando es mensual.
 * @param {{ segundaHora?: string, titulo?: string }} [extra]  Plan Parejas: la hora de la segunda sesión y el
 *   título con sus sesiones (tituloPareja)
 * @returns {{ titulo: string, detalle: string, precio: string, sufijo: string }}
 */
export function resumenReserva(r, { segundaHora = '', titulo = r.titulo } = {}) {
  const detalle = [segundaHora ? `${r.etiqueta} y ${segundaHora}` : r.etiqueta, NOMBRE_MODALIDAD[r.modalidad], `con ${r.nutricionista?.nombre ?? 'el equipo'}`].filter(Boolean).join(' · ');
  const sufijo = [esMensual(r) && 'al mes', esPareja(r) && 'los dos'].filter(Boolean).join(', ');
  return { titulo, detalle, precio: soles(r.monto_centimos), sufijo };
}

/**
 * Texto del botón de pago: «Pagar», el monto que cotizó el servidor y «con Mercado Pago». Con Culqi, los medios:
 * su Yape llega hasta S/2000 por pago (el servidor decide si lo ofrece; aquí es solo el texto).
 * @param {ReservaApartada} r
 */
export function textoBotonPago(r) {
  if (esCulqi(r) && esMensual(r)) return `Pagar ${soles(r.monto_centimos)} al mes con tarjeta`;
  if (esCulqi(r)) return `Pagar ${soles(r.monto_centimos)} con tarjeta${culqiConYape(r.monto_centimos) ? ' o Yape' : ''}`;
  return `Pagar ${soles(r.monto_centimos)}${esMensual(r) ? ' al mes' : ''} con Mercado Pago`;
}

/**
 * Título del Plan Parejas con sus sesiones (Alejandro, 21-dic-2026: el resumen de los planes mensuales dice cuántas
 * sesiones son): «Plan Parejas · 7 sesiones · 3 meses», con los nombres de OPCIONES_PAREJA. Las sesiones son
 * de cada uno. Si el producto no es de parejas, null.
 * @param {string} producto
 * @param {{ id: string, nombre: string }[]} opciones  OPCIONES_PAREJA (src/data/pago-parejas.js)
 */
export function tituloPareja(producto, opciones) {
  const o = opciones.find((x) => x.id === producto);
  return o ? `Plan Parejas · ${o.nombre}` : null;
}

/**
 * La reserva tal como se pagaría con una forma (22-dic-2026: la forma se elige en el paso 4, después de apartar la
 * hora): la misma reserva con esa forma y el monto que el servidor cotizó para ella en `formas`. Si el servidor no
 * ofrece esa forma, devuelve la reserva tal cual.
 * @param {ReservaApartada & { formas?: { completo?: { monto_centimos: number }, mensual?: { monto_centimos: number, cobros?: number } | null } }} r
 * @param {'mensual' | 'completo'} forma
 */
export function reservaConForma(r, forma) {
  const f = r.formas?.[forma];
  if (!f) return r;
  return { ...r, forma, forma_pago: forma, monto_centimos: f.monto_centimos, cobros: forma === 'mensual' ? f.cobros ?? null : null };
}

/**
 * Las dos filas de «¿Cómo quieres pagar?» del paso 4, con los montos que cotizó el servidor (textos aprobados por
 * Alejandro el 21-dic-2026: una línea por opción, sin condiciones ni cuotas): «Un cobro cada mes · S/325 al mes,
 * durante 6 meses · solo con tarjeta» y «Todo ahora · S/1.950 · con transferencia, Yape o tarjeta». En el Plan
 * Parejas los montos son de los dos y lo dicen.
 * @param {{ completo: { monto_centimos: number }, mensual: { monto_centimos: number, cobros: number } }} formas
 * @param {{ pareja?: boolean }} [extra]
 */
export function lineasForma(formas, { pareja = false } = {}) {
  const { completo, mensual } = formas;
  return {
    mensual: { titulo: 'Un cobro cada mes',
      detalle: `${soles(mensual.monto_centimos)} al mes${pareja ? ', los dos' : ''}, durante ${mensual.cobros} meses · solo con tarjeta` },
    completo: { titulo: 'Todo ahora', detalle: `${soles(completo.monto_centimos)}${pareja ? ' los dos' : ''} · con transferencia, Yape o tarjeta` },
  };
}
