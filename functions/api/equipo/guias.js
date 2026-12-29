import { handleGuias } from '../../../server/handlers/equipo-guias.mjs';
import { makeEquipoDeps } from '../../../server/equipo/deps.mjs';

export const onRequest = (ctx) => handleGuias(ctx.request, ctx.env, makeEquipoDeps(ctx.env, ctx));
