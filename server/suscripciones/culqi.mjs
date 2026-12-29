// Suscripciones que cobra Culqi (spec 2026-12-29-culqi-design, entrega 2). Culqi hace el primer cobro segundos después
// de crear la suscripción, así que la web lo espera y solo entonces confirma. Dos reglas:
// - Con un intento sin respuesta clara no se crea otra suscripción: se busca la del plan de ese intento.
// - Con la tarjeta rechazada, Culqi deja la suscripción viva para reintentar. Antes de dejar probar otra tarjeta se
//   cancela; si no se puede, queda en revisión, porque podría cobrar después.
import * as sus from './repo.mjs';
import { reservaPorId } from '../reservas/repo.mjs';
import { conPasarela } from '../pagos/pasarela.mjs';
import { asociar, avisarBaja, procesarCobro } from './procesar.mjs';
import { condicionesSuscripcion } from './calculo.mjs';
import { guardarProximo } from './citas.mjs';
import { dormir } from './reintento.mjs';

const VUELTAS = 8;
const PAUSA_COBRO_MS = 1500;
export const MSJ_NO_COBRADA = 'Tu banco no aprobó el primer cobro y no se te cobró nada. Prueba con otra tarjeta.';
const MSJ_SIN_CULQI = 'No pudimos registrar tu pago mensual y no se te cobró nada. Intenta de nuevo en un momento.';

// Lee la suscripción en Culqi y registra lo que falte: cobros, próxima fecha y, si Culqi ya la cortó, la baja.
// Idempotente. → 'cobrada' (tiene al menos un cobro) | 'rechazada' | 'esperando' | 'cancelada' | 'sin_suscripcion'
export async function sincronizarCulqi(deps, env, s) {
  const { mensual } = deps.culqi;
  if (!s.mp_preapproval_id && s.mp_plan_id) s = await asociar(deps, s, await mensual.porPlan(s.mp_plan_id));
  if (!s.mp_preapproval_id) return 'sin_suscripcion';
  const c = await mensual.leer(s.mp_preapproval_id);
  // Un cobro ya guardado se repasa solo si la cita todavía no se confirmó: esa vez pudo fallar la confirmación.
  const r = s.reserva_id ? await reservaPorId(deps.db, s.reserva_id) : null;
  const sinConfirmar = ['pagando', 'expirada'].includes(r?.estado);
  for (const x of c.cobros) {
    const guardado = await sus.estadoDeCobro(deps.db, x.id);
    if (guardado === (x.estado === 'cobrado' ? 'approved' : 'rejected') && !(sinConfirmar && x.estado === 'cobrado')) continue;
    await procesarCobro(conPasarela(deps, s), env, `${c.id}:${x.id}`);
  }
  const cobrada = c.cobros.some((x) => x.estado === 'cobrado');
  const actual = await sus.porId(deps.db, s.id);
  if (actual.estado === 'activa') {
    if (c.viva && c.proximo) await guardarProximo(deps.db, { clave: `s:${s.id}`, fecha: c.proximo, ahora: deps.ahora() }).run();
    if (!c.viva) await darDeBaja(deps, env, s.id, c.cobros.at(-1)?.estado === 'rechazado');
  }
  if (cobrada) return 'cobrada';
  if (!c.viva) return 'cancelada';
  return c.cobros.length ? 'rechazada' : 'esperando';
}

// Culqi la cortó: por pasar su límite de intentos (el último cobro falló) o porque alguien la canceló allá.
async function darDeBaja(deps, env, id, porCobro) {
  const res = await sus.cancelar(deps.db, { id, motivo: porCobro ? 'cobro_fallido' : 'paciente_mp', ahora: deps.ahora() });
  if (!res.cambio) return;
  const pagada = res.penalidad_estado === 'pagada';
  await avisarBaja(deps, env, id, { tipoEquipo: porCobro ? 'fallido' : pagada ? 'cancelada_pagada' : 'cancelada_pendiente',
    penalidad: res.penalidad_centimos, penalidadPagada: pagada, porCobroFallido: porCobro });
}

// Cierra un intento cuyo primer cobro no pasó. false si no quedó claro (no se pudo cancelar, o cobró justo antes).
async function cerrarIntento(deps, s) {
  try {
    await deps.culqi.mensual.cancelar(s.mp_preapproval_id);
    if ((await deps.culqi.mensual.leer(s.mp_preapproval_id)).cobros.some((x) => x.estado === 'cobrado')) return false;
  } catch (e) {
    console.error('cerrar intento de Culqi', s.id, e);
    return false;
  }
  await sus.soltarIntento(deps.db, s.id, deps.ahora());
  return true;
}

// Suscribe con el token de la ventana de Culqi y espera el primer cobro. Quien llama ya tomó la marca de cobro.
// → { tipo: 'cobrada' | '3ds' | 'rechazado' | 'error' | 'incierto', mensaje? }. Con 'incierto' la marca no se suelta.
export async function suscribirConCulqi(deps, env, s, { origen, tds = null }) {
  const { mensual } = deps.culqi;
  const esperar = deps.esperar ?? dormir;
  let planId;
  let tarjeta;
  try {
    tarjeta = await mensual.guardarTarjeta({ email: s.email, nombre: s.nombre, whatsapp: s.whatsapp, origen, tds });
    if (tarjeta.tipo !== 'lista') return tarjeta;
    const c = condicionesSuscripcion(s.producto, s.duracion_meses);
    planId = await mensual.crearPlan({ suscripcionId: s.id, intento: Math.floor(deps.ahora().getTime() / 1000) + await sus.contarPlanes(deps.db, s.id), titulo: c.titulo, cuotaCentimos: s.cuota_centimos, cobros: c.cobros });
    // Guardado antes de suscribir: si después se corta todo, por este plan se encuentra lo que haya quedado.
    await sus.guardarPlan(deps.db, s.id, planId, deps.ahora());
  } catch (e) {
    console.error('suscribir con Culqi', s.id, e);
    return { tipo: 'error', mensaje: MSJ_SIN_CULQI };
  }
  const res = await mensual.crear({ tarjetaId: tarjeta.tarjetaId, planId, suscripcionId: s.id });
  if (res.tipo === 'rechazado') {
    await sus.soltarIntento(deps.db, s.id, deps.ahora());
    return { tipo: 'rechazado', mensaje: MSJ_NO_COBRADA };
  }
  if (res.tipo === 'creada') await sus.asociarPreapproval(deps.db, s.id, res.id, deps.ahora());
  for (let i = 0; i < VUELTAS; i++) {
    await esperar(PAUSA_COBRO_MS);
    try {
      const actual = await sus.porId(deps.db, s.id);
      const estado = await sincronizarCulqi(deps, env, actual);
      if (estado === 'cobrada') return { tipo: 'cobrada' };
      if (estado === 'rechazada') {
        return await cerrarIntento(deps, await sus.porId(deps.db, s.id)) ? { tipo: 'rechazado', mensaje: MSJ_NO_COBRADA } : { tipo: 'incierto' };
      }
    } catch (e) {
      console.error('esperar el primer cobro de Culqi', s.id, e);
    }
  }
  return { tipo: 'incierto' };
}

// Un intento que quedó a medias. viejo: ya pasó el tiempo en que el pedido que cobraba podía seguir vivo; antes de
// eso solo se registra lo cobrado. → 'cobrada' | 'libre' (no se cobró nada: puede pagar de nuevo) | 'pendiente'
export async function resolverIntento(deps, env, s, { viejo }) {
  const estado = await sincronizarCulqi(deps, env, s);
  if (estado === 'cobrada') return 'cobrada';
  if (!viejo || estado === 'esperando') return 'pendiente';
  if (estado === 'rechazada') return await cerrarIntento(deps, await sus.porId(deps.db, s.id)) ? 'libre' : 'pendiente';
  await sus.soltarIntento(deps.db, s.id, deps.ahora());
  return 'libre';
}
