import { handleRastreo } from '../../server/handlers/rastreo.mjs';

export const onRequest = (ctx) => handleRastreo(ctx.request, ctx.env, { db: ctx.env.DB, ahora: () => new Date() });
