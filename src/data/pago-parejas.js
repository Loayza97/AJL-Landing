// Las opciones del Plan Parejas, en el orden en que se muestran en la lista de planes (ListaPlanes.astro) y con el
// nombre que lleva cada una en el resumen del paso 4. Las cifras salen de planParejas; el monto que se cobra lo
// cotiza el servidor, que también da los montos de «¿Cómo quieren pagar?» (lineasForma, resumen-reserva.js).
// Pruebas: server/reservas/pago-parejas.test.mjs.
import { planParejas } from './plans.js';

const { paquetes, mesSuelto: mes } = planParejas;
const deTresMeses = (o) => ({
  id: o.id, meses: 3, nombre: `${o.sesiones} sesiones · 3 meses`, detalle: o.frecuencia.join(' '),
  // Fila de la lista de planes. Se nombra por el total: «2 sesiones al mes» escondía la tercera del primer mes, y «7 sesiones»
  // a secas junto a «S/325 al mes» se leía como siete cada mes (Alejandro, 22-dic-2026: «7 sesiones en 3 meses»). El espacio
  // duro deja «3 meses» junto si el nombre ocupa dos líneas en celular.
  fila: `${o.sesiones} sesiones en 3\u00a0meses`, filaDetalle: `3 el primer mes, luego ${o.alMes} al mes`,
  precio: o.cadaUno, unidad: 'al mes, cada uno', cuota: o.losDos, total: o.totalLosDos, recomendada: o.highlight,
});

/** La recomendada primero, después la otra de 3 meses y al final la de 1 mes. */
export const OPCIONES_PAREJA = [
  ...[...paquetes].sort((a, b) => Number(b.highlight) - Number(a.highlight)).map(deTresMeses),
  { id: mes.id, meses: 1, nombre: `${mes.sesiones} sesiones · 1 mes`, detalle: mes.detalle,
    fila: `${mes.sesiones} sesiones en 1\u00a0mes`, filaDetalle: mes.detalle,
    precio: mes.cadaUno, unidad: 'cada uno', cuota: null, total: mes.losDos, recomendada: false },
];
