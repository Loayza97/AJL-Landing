// Cuota, penalidad y número de cobros de una suscripción (spec 2026-10-27). Todo sale
// de plans.js / duraciones.js: ningún monto escrito a mano.
// Cuota = porMes de la duración. Sin renovación: el paquete son duracion_meses cobros.
// Penalidad (Joaquín, 28-oct): los meses pagados se recalculan al precio que les habría
// tocado (en el paquete de 6, si ya pasaron 3 meses, esos 3 al precio del paquete de 3;
// los demás a mes a mes) y se paga la diferencia con lo pagado. Mes a mes: 0.
import { plans, planParejas } from '../../src/data/plans.js';
import { duracionesDe, formatoSoles } from '../../src/data/duraciones.js';
import { completaDe } from '../../src/data/completa-seis.js';
import { parejaDe } from '../reservas/pareja.mjs';

const DIA = 86400000;

// Producto interno de prueba (solo administradores, desde el panel): S/5 al mes. 3 meses porque la base
// solo admite 1, 3 o 6; se cancela tras el primer cobro, así que nunca se llega al tercero. No está en
// plans.js ni en /reservar/, por eso cotizar('prueba', …) sigue devolviendo null.
export const PRODUCTO_PRUEBA = 'prueba';
const PRUEBA = {
  producto: PRODUCTO_PRUEBA, duracion_meses: 3, cuota_centimos: 500, precio_mes_centimos: 1000, precio_3m_centimos: null,
  ahorro_mes_centimos: 500, cobros: 3, titulo: 'Prueba interna · 3 meses · pago mensual',
};

// Parejas (solo los paquetes de 3 meses se pagan en cuotas): cuota y precio de referencia (mes suelto)
// de una persona, por `personas`. La penalidad se calcula por persona que sale.
function condicionesPareja(producto, meses, personas) {
  const p = parejaDe(producto);
  if (!p || p.cuota_centimos === null || Number(meses) !== p.meses) return null;
  const cadaUno = p.cuota_centimos / 2;
  const refUno = planParejas.mesSuelto.cadaUno * 100;
  return {
    producto, duracion_meses: p.meses,
    cuota_centimos: cadaUno * personas,
    precio_mes_centimos: refUno * personas,
    precio_3m_centimos: null,
    ahorro_mes_centimos: (refUno - cadaUno) * personas,
    cobros: p.meses,
    titulo: `Plan Parejas · ${p.internalName.replace('Pareja ', '')}, ${p.meses} meses · pago mensual`,
  };
}

// «Completa tus 6 meses»: 3 cobros más para quien ya tiene una suscripción de 3. Si cancela antes, los meses pagados
// de la renovación se recalculan al mes a mes, como en cualquier paquete.
function condicionesCompleta(c, meses) {
  if (Number(meses) !== c.meses) return null;
  const mes = plans[c.plan].price;
  return {
    producto: c.id, duracion_meses: c.meses, cuota_centimos: c.cuota * 100, precio_mes_centimos: mes * 100, precio_3m_centimos: null,
    ahorro_mes_centimos: (mes - c.cuota) * 100, cobros: c.meses, titulo: `${c.nombre} · completa tus 6 meses · pago mensual`,
  };
}

export function condicionesSuscripcion(producto, meses, personas = 2) {
  if (producto === PRODUCTO_PRUEBA) return Number(meses) === 3 ? { ...PRUEBA } : null;
  if (parejaDe(producto)) return condicionesPareja(producto, meses, personas);
  const completa = completaDe(producto);
  if (completa) return condicionesCompleta(completa, meses);
  if (!Object.hasOwn(plans, producto)) return null;
  const durs = duracionesDe(producto);
  if (!durs) return null;
  const d = durs.find((x) => x.meses === Number(meses));
  if (!d) return null;
  const unMes = d.meses === 1;
  return {
    producto, duracion_meses: d.meses,
    cuota_centimos: d.porMes * 100,
    precio_mes_centimos: durs[0].porMes * 100,
    precio_3m_centimos: d.meses === 6 ? durs.find((x) => x.meses === 3).porMes * 100 : null,
    ahorro_mes_centimos: (durs[0].porMes - d.porMes) * 100,
    cobros: unMes ? null : d.meses,
    titulo: `${plans[producto].name} · ${unMes ? 'mes a mes' : `${d.meses} meses`} · pago mensual`,
  };
}

// Cuántos de los meses pagados van al precio del paquete de 3 (solo en el de 6, desde el mes 3).
const bloqueDe = (s) => (s.duracion_meses === 6 && s.cobros_aprobados >= 3 && s.precio_3m_centimos ? 3 : 0);
const aplica = (s) => s.duracion_meses > 1 && s.cobros_aprobados >= 1 && s.cobros_aprobados < s.duracion_meses;

// Se paga si ya hubo al menos un cobro y todavía falta alguno del paquete.
export function penalidadAlCancelar(s) {
  if (!aplica(s)) return 0;
  const n = s.cobros_aprobados;
  const b = bloqueDe(s);
  return Math.max(0, b * (s.precio_3m_centimos ?? 0) + (n - b) * s.precio_mes_centimos - n * s.cuota_centimos);
}

const soles = (c) => formatoSoles(Math.round(c / 100));
const meses = (n) => (n === 1 ? '1 mes' : `${n} meses`);
export function detallePenalidad(s) {
  if (!penalidadAlCancelar(s)) return '';
  const n = s.cobros_aprobados;
  const b = bloqueDe(s);
  const partes = [b ? `${meses(b)} a ${soles(s.precio_3m_centimos)}` : null, n - b ? `${meses(n - b)} a ${soles(s.precio_mes_centimos)}` : null].filter(Boolean);
  return `${partes.join(' + ')}, menos los ${soles(n * s.cuota_centimos)} que pagaste`;
}

// end_date para Mercado Pago, de respaldo: el sistema cancela tras el último cobro,
// pero si no pudiera, Mercado Pago tampoco cobra de más.
export function finDeCobros(desde, cobros) {
  if (!cobros) return null;
  const f = new Date(desde.getTime());
  f.setUTCMonth(f.getUTCMonth() + cobros - 1);
  return new Date(f.getTime() + 15 * DIA).toISOString();
}

export const esUltimoCobro = (s, numero) => s.duracion_meses > 1 && numero >= s.duracion_meses;
