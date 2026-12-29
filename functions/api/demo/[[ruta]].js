import { handleDemo, depsDemo, envDemo } from '../../../server/demo/demo.mjs';
import { calendarioDe } from '../../../server/recursos/calendario-videollamada.mjs';

// Demo local del funnel (server/demo/demo.mjs). Fuera de esta Mac o del wifi, con o sin variable: 404.
export const onRequest = (ctx) => handleDemo(ctx.request, envDemo(ctx), depsDemo(ctx, {
  db: ctx.env.DB, ahora: () => new Date(), sendEmail: async () => null, calendario: calendarioDe(ctx.env),
}));
