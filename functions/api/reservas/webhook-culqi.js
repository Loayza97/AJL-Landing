import { handleWebhookCulqi } from '../../../server/handlers/culqi.mjs';
import { makeReservasDeps } from '../../../server/reservas/deps.mjs';

export const onRequest = (ctx) => handleWebhookCulqi(ctx.request, ctx.env, makeReservasDeps(ctx.env, ctx));
