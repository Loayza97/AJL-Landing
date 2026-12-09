import { handleOrigen } from '../../../server/handlers/equipo-guias.mjs';
import { makeEquipoDeps } from '../../../server/equipo/deps.mjs';

export const onRequest = (ctx) => handleOrigen(ctx.request, ctx.env, makeEquipoDeps(ctx.env, ctx));
