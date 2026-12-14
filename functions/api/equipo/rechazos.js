import { handleEquipoRechazos } from '../../../server/handlers/equipo-rechazos.mjs';
import { makeEquipoDeps } from '../../../server/equipo/deps.mjs';
import { crearMp } from '../../../server/reservas/mercadopago.mjs';

// makeEquipoDeps ya trae db y acceso; solo le falta Mercado Pago.
export const onRequest = (ctx) => handleEquipoRechazos(ctx.request, ctx.env, { ...makeEquipoDeps(ctx.env), mp: crearMp(ctx.env) });
