// Dependencias reales de las funciones de reservas, desde context.env.
import { crearSendEmail } from '../correo.mjs';
import { crearGoogle } from './google.mjs';
import { crearMp } from './mercadopago.mjs';
import { crearCulqi } from '../pagos/culqi.mjs';
import { calendarioDeEnv } from './avisos-disponibilidad.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';

export function makeReservasDeps(env, ctx) {
  return {
    db: env.DB,
    sendEmail: crearSendEmail(env),
    google: crearGoogle(env),
    // Si la pestaña «Disponibilidad» puede escribir en el calendario: solo producción,
    // y solo si el pedido (ctx.request) llegó a su dominio. Sin ctx, nunca.
    calendarioAvisos: calendarioDeEnv(env, ctx?.request),
    mp: crearMp(env),
    culqi: crearCulqi(env),
    nutricionistas,
    ahora: () => new Date(),
    // En Pages Functions, una promesa que sigue tras devolver la respuesta se
    // corta a media ejecución: hay que registrarla con waitUntil para que el
    // runtime la termine igual. Fuera de ese contexto (tests, scripts) solo
    // queda correr la promesa tal cual.
    enSegundoPlano: (p) => (ctx?.waitUntil ? ctx.waitUntil(p) : p),
  };
}
