// «Completa tus 6 meses» (Alejandro, 27-dic-2026): quien tiene una suscripción de 3 meses y suma 3 más paga en total
// lo mismo que el paquete de 6. Son 3 cobros de (total de 6 − total de 3) / 3. Todo sale de plans.js.
// Solo se crea desde el panel: no está en `plans`, así que /reservar/ no lo vende ni lo cotiza.
import { plans, monthlyPlans } from './plans.js';

const PREFIJO = 'completa6_';
export const MESES_COMPLETA = 3;

export const planDeCompleta = (producto) => {
  const id = String(producto ?? '');
  const base = id.startsWith(PREFIJO) ? id.slice(PREFIJO.length) : null;
  return monthlyPlans.some((p) => p.id === base) ? base : null;
};

export const COMPLETA_SEIS = monthlyPlans.map((p) => {
  const total = (n) => plans[p.id].programs.find((g) => g.months === n).totalSoles;
  return { id: `${PREFIJO}${p.id}`, plan: p.id, nombre: p.name, internalName: `Completa 6 meses ${p.internalName}`,
    cuota: (total(6) - total(3)) / MESES_COMPLETA, meses: MESES_COMPLETA, sesiones: p.sessionsPerMonth * MESES_COMPLETA };
});
export const completaDe = (producto) => COMPLETA_SEIS.find((c) => c.id === producto) ?? null;
