// Black Friday (29-nov al 1-dic-2026; el 29-nov Alejandro la extendió un día: antes cerraba el 30-nov). Todo lo de la campaña sale de acá: la ventana y
// los porcentajes. La usan la portada, /reservar y el cobro, para que no se contradigan.
//   - 1 mes: BF_PCT_MES de descuento en el pago único (el servidor cobra ese monto).
//   - 3 y 6 meses: el precio no cambia; el porcentaje es el ahorro frente al mes regular.
// plans.js conserva el precio regular: de él salen los paquetes y la penalidad.
//
// Cómo termina: pasada BF_FIN el servidor vuelve a cobrar el regular y el navegador
// quita <html data-bf="on">, con lo que todo `.bf` se oculta y vuelve `.bf-no`.
import { plans, monthlyPlans } from './plans.js';
import { duracionesDe } from './duraciones.js';

// BF_FIN es excluyente: al marcar las 00:00 del miércoles 2 de diciembre (Lima, UTC-5) ya terminó.
export const BF_INICIO = '2026-11-29T00:00:00-05:00';
export const BF_FIN = '2026-12-02T00:00:00-05:00';
export const BF_FIN_TEXTO = 'martes 1 de diciembre, 11:59 p. m. (hora de Lima)';
export const BF_PCT_MES = 10;

export const bfActivo = (ahora = Date.now()) => ahora >= Date.parse(BF_INICIO) && ahora < Date.parse(BF_FIN);

const esMensual = (id) => monthlyPlans.some((p) => p.id === id);

// Precio en soles del mes suelto con descuento; null si no es un plan mensual.
export const precioMesBf = (id) => (esMensual(id) ? Math.round((plans[id].price * (100 - BF_PCT_MES)) / 100) : null);

export function descuentoDe(id, meses) {
  if (!esMensual(id)) return 0;
  if (meses === 1) return BF_PCT_MES;
  return duracionesDe(id).find((o) => o.meses === meses)?.ahorroPct ?? 0;
}

// El mayor descuento de un plan (el de su paquete más largo).
export const descuentoMaxDe = (id) => Math.max(0, ...[1, 3, 6].map((m) => descuentoDe(id, m)));

// El «hasta X%» de la estrella y la franja.
export const descuentoMaxGlobal = () => Math.max(...monthlyPlans.map((p) => descuentoMaxDe(p.id)));
