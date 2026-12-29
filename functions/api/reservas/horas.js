import { handleHoras } from '../../../server/handlers/reservas.mjs';
import { makeReservasDeps } from '../../../server/reservas/deps.mjs';
import { esDemo } from '../../../server/demo/local.mjs';
import { depsHorasDemo } from '../../../server/demo/horas-demo.mjs';

// En el demo local (y solo ahí) la agenda es de ejemplo: server/demo/horas-demo.mjs (28-dic-2026).
export const onRequest = (ctx) => {
  const deps = makeReservasDeps(ctx.env, ctx);
  return handleHoras(ctx.request, ctx.env, esDemo(ctx.env, ctx.request) ? depsHorasDemo(deps) : deps);
};
