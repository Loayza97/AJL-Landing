// Plan Parejas: productos de venta web. Los precios salen solo de `planParejas`
// (src/data/plans.js); aquí no hay ningún monto escrito a mano.
import { planParejas } from '../../src/data/plans.js';

const MES = planParejas.mesSuelto;
const PAQUETES = planParejas.paquetes;

export const PRODUCTOS_PAREJA = [...PAQUETES.map((o) => o.id), MES.id];

export const esPareja = (producto) => PRODUCTOS_PAREJA.includes(producto);

// Datos del producto en céntimos: total y cuota son de la pareja (los dos). La cuota es null en el mes suelto.
export function parejaDe(producto) {
  const o = PAQUETES.find((x) => x.id === producto);
  if (o) {
    return { id: o.id, internalName: o.internalName, sesiones: o.sesiones, meses: 3,
      total_centimos: o.totalLosDos * 100, cuota_centimos: o.losDos * 100 };
  }
  if (producto === MES.id) {
    return { id: MES.id, internalName: MES.internalName, sesiones: MES.sesiones, meses: 1,
      total_centimos: MES.losDos * 100, cuota_centimos: null };
  }
  return null;
}

// Inicio de la segunda cita del bloque: justo después de la primera.
export const inicioSegunda = (inicioUtc, minutosCadaUno) =>
  new Date(new Date(inicioUtc).getTime() + minutosCadaUno * 60000).toISOString().replace('.000Z', 'Z');
