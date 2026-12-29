import { handlePlanDosDias } from '../../server/handlers/plan-dos-dias.mjs';
import { crearSendEmail } from '../../server/correo.mjs';
import { depsDemo, envDemo } from '../../server/demo/demo.mjs';

// depsDemo: solo en el demo local (DEMO_LOCAL y dirección local); en cualquier otro sitio devuelve las mismas dependencias.
export const onRequest = (ctx) => handlePlanDosDias(ctx.request, envDemo(ctx), depsDemo(ctx, {
  db: ctx.env.DB, ahora: () => new Date(), sendEmail: crearSendEmail(ctx.env),
}));
