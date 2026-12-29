import { handleQuieroMiPlan } from '../../server/handlers/quiero-mi-plan.mjs';

export const onRequest = (ctx) => handleQuieroMiPlan(ctx.request, ctx.env, { db: ctx.env.DB, ahora: () => new Date() });
