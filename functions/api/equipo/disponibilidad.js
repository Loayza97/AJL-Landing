import { handleDisponibilidad } from '../../../server/handlers/equipo-disponibilidad.mjs';
import { makeEquipoDeps } from '../../../server/equipo/deps.mjs';

export const onRequest = (ctx) => handleDisponibilidad(ctx.request, ctx.env, makeEquipoDeps(ctx.env, ctx));
