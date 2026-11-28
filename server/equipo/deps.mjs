// Dependencias reales del panel del equipo, desde context.env.
import { verificarAcceso } from './acceso.mjs';
import { crearSendEmail } from '../correo.mjs';
import { crearGoogle } from '../reservas/google.mjs';
import { calendarioDeEnv } from '../reservas/avisos-disponibilidad.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';

// `ctx` (el contexto de Pages Functions) solo hace falta para lo que sigue tras la
// respuesta: enSegundoPlano lo registra con waitUntil, como en makeReservasDeps.
// (No se llama `esperar`: en el resto del código `deps.esperar` es una pausa de ms.)
export function makeEquipoDeps(env, ctx) {
  const deps = { db: env.DB, ahora: () => new Date(), nutricionistas, sendEmail: crearSendEmail(env), google: crearGoogle(env),
    calendarioAvisos: calendarioDeEnv(env) };
  if (ctx?.waitUntil) deps.enSegundoPlano = (p) => ctx.waitUntil(p);
  deps.acceso = (request) => verificarAcceso(request, env, deps);
  return deps;
}
