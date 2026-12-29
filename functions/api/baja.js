import { handleBaja } from '../../server/handlers/baja.mjs';

export const onRequest = (ctx) => handleBaja(ctx.request, ctx.env, { db: ctx.env.DB, ahora: () => new Date() });
