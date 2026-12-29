import { handleRecursosTareas } from '../../../server/handlers/recursos-tareas.mjs';
import { crearSendEmail } from '../../../server/correo.mjs';
import { depsDemo, envDemo } from '../../../server/demo/demo.mjs';

export const onRequest = (ctx) => handleRecursosTareas(ctx.request, envDemo(ctx), depsDemo(ctx, {
  db: ctx.env.DB, ahora: () => new Date(), sendEmail: crearSendEmail(ctx.env),
}));
