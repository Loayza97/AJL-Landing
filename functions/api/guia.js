import { handleGuia } from '../../server/handlers/guia.mjs';

export const onRequest = (ctx) => handleGuia(ctx.request, ctx.env, { db: ctx.env.DB, ahora: () => new Date() });
