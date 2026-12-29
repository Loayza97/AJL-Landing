import { handleVideollamada } from '../../server/handlers/videollamada.mjs';
import { crearSendEmail } from '../../server/correo.mjs';
import { calendarioDe } from '../../server/recursos/calendario-videollamada.mjs';
import { depsDemo, envDemo } from '../../server/demo/demo.mjs';

// calendario: ninguno mientras VIDEOLLAMADA_CALENDARIO no esté definida (hoy).
// depsDemo: solo en el demo local (DEMO_LOCAL y dirección local); en cualquier otro sitio devuelve las mismas dependencias.
export const onRequest = (ctx) => handleVideollamada(ctx.request, envDemo(ctx), depsDemo(ctx, {
  db: ctx.env.DB, ahora: () => new Date(), sendEmail: crearSendEmail(ctx.env), calendario: calendarioDe(ctx.env),
}));
