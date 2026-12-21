// Plan Parejas en el paso `pp` de /reservar/ (aprobado por Alejandro el 21-dic-2026): las tarjetas, en el orden
// en que se muestran, y el total de los dos según la forma de pago. Las cifras salen de planParejas; el monto que
// se cobra lo cotiza el servidor. Pruebas: server/reservas/pago-parejas.test.mjs.
import { planParejas } from './plans.js';
import { formatoSoles } from './duraciones.js';

const { paquetes, mesSuelto: mes } = planParejas;
const deTresMeses = (o) => ({
  id: o.id, meses: 3, nombre: `${o.sesiones} sesiones · 3 meses`, detalle: o.frecuencia.join(' '),
  precio: o.cadaUno, unidad: 'al mes, cada uno', cuota: o.losDos, total: o.totalLosDos, recomendada: o.highlight,
});

/** La recomendada primero, después la otra de 3 meses y al final la de 1 mes. */
export const OPCIONES_PAREJA = [
  ...[...paquetes].sort((a, b) => Number(b.highlight) - Number(a.highlight)).map(deTresMeses),
  { id: mes.id, meses: 1, nombre: `${mes.sesiones} sesiones · 1 mes`, detalle: mes.detalle,
    precio: mes.cadaUno, unidad: 'cada uno', cuota: null, total: mes.losDos, recomendada: false },
];

export const FALTA_FORMA = 'Elige cómo quieren pagar.';

/** ¿Hay que preguntar cómo pagan? Solo en las de 3 meses y con el pago mensual abierto; si no, es un solo pago. */
export const preguntaForma = (opcion, mensualAbierto) => opcion.meses > 1 && mensualAbierto === true;

/**
 * Las dos filas de «¿Cómo quieren pagar?» (como opcionesForma del paso 2, Alejandro, 21-dic-2026), con los montos de la opción:
 * «Todo ahora · S/1.950 los dos · con transferencia, Yape o tarjeta» y «Un cobro cada mes · S/650 al mes, los dos, durante 3 meses · solo con tarjeta».
 */
export function lineasFormaPareja(opcion) {
  return {
    completo: { titulo: 'Todo ahora', detalle: `${formatoSoles(opcion.total)} los dos · con transferencia, Yape o tarjeta` },
    mensual: opcion.cuota == null ? null
      : { titulo: 'Un cobro cada mes', detalle: `${formatoSoles(opcion.cuota)} al mes, los dos, durante ${opcion.meses} meses · solo con tarjeta` },
  };
}

/** Lo que pagan los dos: «S/650 al mes los dos · 3 cobros automáticos con tarjeta», «S/1.950 los dos, en un solo pago». */
export function totalPareja(opcion, forma) {
  if (forma === 'mensual') return `${formatoSoles(opcion.cuota)} al mes los dos · ${opcion.meses} cobros automáticos con tarjeta`;
  if (forma === 'completo') return `${formatoSoles(opcion.total)} los dos, en un solo pago`;
  return '';
}
