import { handleCorreosDePrueba } from '../../../server/handlers/correos-de-prueba.mjs';
import { crearSendEmail } from '../../../server/correo.mjs';

// Solo en vistas previas y con CORREOS_DE_PRUEBA_TOKEN; sin calendario, a propósito (ver el handler).
export const onRequest = (ctx) => handleCorreosDePrueba(ctx.request, ctx.env, {
  db: ctx.env.DB, ahora: () => new Date(), sendEmail: crearSendEmail(ctx.env),
});
