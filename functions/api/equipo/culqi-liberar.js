import { handleLiberarCobro } from '../../../server/handlers/culqi.mjs';
import { makeEquipoDeps } from '../../../server/equipo/deps.mjs';
import { crearMp } from '../../../server/reservas/mercadopago.mjs';

// makeEquipoDeps ya trae db, acceso, correo, Google y Culqi; solo le falta Mercado Pago.
export const onRequest = (ctx) => handleLiberarCobro(ctx.request, ctx.env, { ...makeEquipoDeps(ctx.env, ctx), mp: crearMp(ctx.env) });
