import { handleEquipoLinksPago } from '../../../server/handlers/equipo-links-pago.mjs';
import { makeEquipoDeps } from '../../../server/equipo/deps.mjs';

export const onRequest = (ctx) => handleEquipoLinksPago(ctx.request, ctx.env, makeEquipoDeps(ctx.env));
