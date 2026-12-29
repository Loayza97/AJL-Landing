import { handleCobrarSuscripcionCulqi } from '../../../server/handlers/suscripciones-culqi.mjs';
import { makeReservasDeps } from '../../../server/reservas/deps.mjs';

export const onRequest = (ctx) => handleCobrarSuscripcionCulqi(ctx.request, ctx.env, makeReservasDeps(ctx.env, ctx));
