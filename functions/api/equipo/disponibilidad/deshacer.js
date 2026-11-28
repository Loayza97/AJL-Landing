import { handleDeshacer } from '../../../../server/handlers/equipo-disponibilidad.mjs';
import { makeEquipoDeps } from '../../../../server/equipo/deps.mjs';

export const onRequest = (ctx) => handleDeshacer(ctx.request, ctx.env, makeEquipoDeps(ctx.env, ctx));
