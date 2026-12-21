// Duraciones de cada plan con acompañamiento y su ahorro frente a pagar mes a
// mes. Lo usan el servidor (cotizar), /reservar y la landing: una sola cuenta.
import { plans } from './plans.js';

// Semanas que se puede congelar cada paquete (condiciones del servicio).
const CONGELAR_SEMANAS = { 3: 1, 6: 2 };

export const formatoSoles = (n) => `S/${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;

export function duracionesDe(id) {
  if (!Object.hasOwn(plans, id)) return null;
  const p = plans[id];
  if (p.single || !Array.isArray(p.programs)) return null;
  const mes = { meses: 1, total: p.price, porMes: p.price, ahorro: 0, ahorroPct: 0, congelarSemanas: 0 };
  return [mes, ...p.programs.map((g) => {
    const normal = p.price * g.months;
    const ahorro = normal - g.totalSoles;
    return {
      meses: g.months, total: g.totalSoles, porMes: Math.round(g.totalSoles / g.months),
      ahorro, ahorroPct: Math.round((ahorro * 100) / normal), congelarSemanas: CONGELAR_SEMANAS[g.months],
    };
  })];
}

// Orden del paso 2 de /reservar/: de la más barata al mes a la más cara (Alejandro, 23-nov-2026).
export const ordenDuraciones = (durs) => [...durs].sort((a, b) => a.porMes - b.porMes);

/**
 * Lo que se paga al mes en cada duración: `{ 1: 440, 3: 360, 6: 325 }`. De aquí leen el precio las
 * tarjetas de planes de la portada. `null` si el plan no tiene duraciones (sesión única, ids raros).
 * @param {string} id
 * @returns {Record<number, number> | null}
 */
export function preciosAlMes(id) {
  const durs = duracionesDe(id);
  return durs ? Object.fromEntries(durs.map((d) => [d.meses, d.porMes])) : null;
}
