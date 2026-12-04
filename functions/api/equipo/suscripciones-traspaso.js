import { handleEquipoSuscripcionTraspaso } from '../../../server/handlers/equipo-suscripciones.mjs';
import { makeEquipoDeps } from '../../../server/equipo/deps.mjs';
import { crearMp } from '../../../server/reservas/mercadopago.mjs';

// makeEquipoDeps ya trae db, acceso y correo; solo le falta Mercado Pago (cancela la suscripción original).
export const onRequest = (ctx) => handleEquipoSuscripcionTraspaso(ctx.request, ctx.env, { ...makeEquipoDeps(ctx.env), mp: crearMp(ctx.env) });
