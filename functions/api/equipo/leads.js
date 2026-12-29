import { handleLeads } from '../../../server/handlers/equipo-leads.mjs';
import { makeEquipoDeps } from '../../../server/equipo/deps.mjs';

export const onRequest = (ctx) => handleLeads(ctx.request, ctx.env, makeEquipoDeps(ctx.env, ctx));
