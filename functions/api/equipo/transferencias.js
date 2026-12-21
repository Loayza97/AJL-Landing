import { handleTransferencias } from '../../../server/handlers/equipo-transferencias.mjs';
import { makeEquipoDeps } from '../../../server/equipo/deps.mjs';

export const onRequest = (ctx) => handleTransferencias(ctx.request, ctx.env, makeEquipoDeps(ctx.env, ctx));
