// Dependencias reales del panel del equipo, desde context.env.
import { verificarAcceso } from './acceso.mjs';
import { crearSendEmail } from '../correo.mjs';
import { crearCulqi } from '../pagos/culqi.mjs';
import { crearGoogle } from '../reservas/google.mjs';
import { calendarioDeEnv } from '../reservas/avisos-disponibilidad.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';

// `ctx` (el contexto de Pages Functions) solo hace falta para lo que sigue tras la
// respuesta: enSegundoPlano lo registra con waitUntil, como en makeReservasDeps.
// (No se llama `esperar`: en el resto del código `deps.esperar` es una pausa de ms.)
// También trae el pedido (ctx.request): solo uno que llegó al dominio de producción
// puede escribir en el calendario (calendarioDeEnv). Sin ctx, nunca escribe.
export function makeEquipoDeps(env, ctx) {
  const deps = { db: env.DB, ahora: () => new Date(), nutricionistas, sendEmail: crearSendEmail(env), google: crearGoogle(env), culqi: crearCulqi(env),
    calendarioAvisos: calendarioDeEnv(env, ctx?.request) };
  if (ctx?.waitUntil) deps.enSegundoPlano = (p) => ctx.waitUntil(p);
  deps.acceso = (request) => verificarAcceso(request, env, deps);
  return deps;
}
