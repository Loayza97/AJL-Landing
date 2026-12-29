import { handleCobrarCulqi } from '../../../server/handlers/culqi.mjs';
import { makeReservasDeps } from '../../../server/reservas/deps.mjs';

export const onRequest = (ctx) => handleCobrarCulqi(ctx.request, ctx.env, makeReservasDeps(ctx.env, ctx));
