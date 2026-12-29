// ─── Suscripciones, lado del paciente ───────────────────────────────────────
// GET  /api/suscripciones/cancelar?s=   datos de «Cancelar mi plan»
// POST /api/suscripciones/cancelar      { s, pagar } paga la penalidad o cancela sin pagar
//                                       En parejas, además { quien: 1 | 2 | 'ambos', traspaso? }: sale una persona o las dos
//                                       (traspaso: quien paga se retira y la otra persona pasa a una membresía propia)
// GET/POST /api/suscripciones/link      link de un solo uso creado en el panel
// GET  /api/suscripciones/estado?s=     estado del plan por token (&sync=1: antes le pregunta a Mercado Pago)
// POST /api/suscripciones/barrido       respaldo diario de cobros (cron, Authorization: Bearer RESUMEN_TOKEN)
import { json, readJson, siteUrl } from '../http.mjs';
import * as sus from '../suscripciones/repo.mjs';
import { penalidadAlCancelar, detallePenalidad, condicionesSuscripcion } from '../suscripciones/calculo.mjs';
import { avisarBaja, avisarPenalidadPendiente, barrerSuscripciones, MSJ_DEUDA, sincronizarSuscripcion } from '../suscripciones/procesar.mjs';
import { revisarCobros } from '../suscripciones/revision.mjs';
import { revisarCobrosPendientes } from './culqi.mjs';
import { marcaPenalidad, MSJ_EN_CURSO, revisarMensualesCulqi } from './suscripciones-culqi.mjs';
import { conPasarela } from '../pagos/pasarela.mjs';
import { culqiAbierto, MSJ_CULQI_APAGADO, ventanaCulqi } from '../pagos/culqi.mjs';
import { esCulqi, nombrePasarela } from '../../src/data/pasarelas.js';
import { mismoToken } from './reservas.mjs';
import { abrirPagoPenalidad, procesarPagoPenalidad } from '../suscripciones/penalidad.mjs';
import { sha256Hex } from '../tokens.mjs';
import { CONDICIONES_VERSION } from '../../src/data/condiciones.js';
import { esPareja } from '../reservas/pareja.mjs';
import { personasDe, cotizarSalida, salirUno, limiteTraspaso, salidaPorPersona, porTraspaso, vencerTraspasos } from '../suscripciones/pareja.mjs';

const bad = (status, error, extra = {}) => json(status, { ok: false, error, ...extra });
const titulo = (s) => condicionesSuscripcion(s.producto, s.duracion_meses)?.titulo ?? s.producto;

function modo(s) {
  if (['pendiente', 'activa'].includes(s.estado)) return 'activa';
  return s.penalidad_estado === 'pendiente' ? 'deuda' : 'cerrada';
}
// La madre de una pareja con cobro mensual (la fila hija de quien salió se trata como un plan individual).
const esMadrePareja = (s) => esPareja(s.producto) && !s.pareja_de;
const primerNombre = (n) => String(n ?? '').trim().split(/\s+/)[0] || null;

async function datosPareja(deps, env, s, m, penalidad) {
  const ps = await personasDe(deps.db, s);
  const quienPaga = ps.find((p) => p.paga)?.orden ?? null;
  const dos = m === 'activa' && ps.every((p) => p.sigue);
  // Sale una persona y la otra sigue: solo con el plan activo (ya hubo un primer cobro) y su cobro en Mercado Pago.
  const porPersona = dos && salidaPorPersona(s);
  // Retirarse y que la otra persona pague lo suyo: solo si quien se retira es quien paga (la pantalla lo
  // muestra en la fila de quien_paga_orden). Con MP_CAMBIO_MONTO apagado, toda salida de una persona es así.
  const sinMonto = porPersona && porTraspaso(env, false, s);
  let limite = s.traspaso_estado === 'pendiente' ? s.traspaso_limite : null;
  let aTiempo = true;
  if (porPersona && (quienPaga !== null || sinMonto)) {
    limite = await limiteTraspaso(deps, s);
    aTiempo = Date.parse(limite) > deps.ahora().getTime();
  }
  const soloAmbos = dos && (!porPersona || (sinMonto && !aTiempo));
  return {
    personas: ps.map((p) => ({ orden: p.orden, nombre: primerNombre(p.nombre), sigue: p.sigue,
      penalidad_centimos: p.sigue && m === 'activa' ? cotizarSalida(s, p.orden).penalidad_centimos : 0 })),
    ambos_penalidad_centimos: penalidad,
    // true: solo se puede cancelar el plan de las dos (antes del primer cobro, o sin tiempo para el traspaso).
    solo_ambos: soloAmbos,
    // Por qué (para el texto de la pantalla): antes del primer cobro, sin cobro mensual en Mercado Pago (o el plan
    // ya no figura con dos personas) o a menos de 24 h del siguiente cobro sin poder bajar el monto.
    motivo_solo_ambos: !soloAmbos ? null : s.estado === 'pendiente' ? 'primer_cobro' : !porPersona ? 'sin_cobro' : 'tarde',
    puede_traspaso: porPersona && quienPaga !== null && aTiempo,
    salida_por_traspaso: sinMonto,
    traspaso_limite: limite,
    traspaso_estado: s.traspaso_estado ?? null,
    quien_paga_orden: quienPaga,
  };
}

const penalidadDe = (s) => (modo(s) === 'deuda' ? s.penalidad_centimos : modo(s) === 'activa' ? penalidadAlCancelar(s) : 0);

async function cobrarPenalidad(env, deps, s) {
  // Un pago de Culqi sin respuesta: no se ofrece otro.
  if (esCulqi(s) && await sus.hayMarca(deps.db, marcaPenalidad(s))) return bad(409, MSJ_EN_CURSO, { motivo: 'en_curso' });
  return json(200, { ok: true, ...(await abrirPagoPenalidad(env, deps, s)) });
}

async function cancelarYa(env, deps, s) {
  const { mp } = conPasarela(deps, s);
  try {
    if (s.mp_preapproval_id) await mp.cancelarSuscripcion(s.mp_preapproval_id);
  } catch (e) {
    console.error('cancelar en', nombrePasarela(s), s.id, e);
    // Si ya estaba cancelada en Mercado Pago (por ejemplo, desde la cuenta del paciente), la baja sigue.
    let pre = null;
    try {
      pre = await mp.obtenerSuscripcion(s.mp_preapproval_id);
    } catch (e2) {
      console.error('consultar suscripción', s.id, e2);
    }
    if (pre?.status !== 'cancelled') return bad(503, 'No pudimos cancelar en este momento. Intenta de nuevo en unos minutos o escríbenos por WhatsApp.');
  }
  let res;
  try {
    res = await sus.cancelar(deps.db, { id: s.id, motivo: 'paciente_boton', ahora: deps.ahora() });
  } catch (e) {
    console.error('cancelar plan (base)', s.id, e);
    const actual = await sus.porId(deps.db, s.id);
    if (actual && !['pendiente', 'activa'].includes(actual.estado)) return json(200, { ok: true, cancelada: true, penalidad_centimos: actual.penalidad_centimos });
    return bad(503, 'No pudimos cancelar en este momento. Intenta de nuevo en unos minutos o escríbenos por WhatsApp.');
  }
  if (res.cambio) await avisarBaja(deps, env, s.id, { tipoEquipo: 'cancelada_pendiente', penalidad: res.penalidad_centimos });
  return json(200, { ok: true, cancelada: true, penalidad_centimos: res.penalidad_centimos });
}

export async function handleSuscripcionCancelar(request, env, deps) {
  if (!['GET', 'POST'].includes(request.method)) return bad(405, 'Método no permitido');
  const d = request.method === 'POST' ? await readJson(request) : Object.fromEntries(new URL(request.url).searchParams);
  let s = typeof d.s === 'string' && d.s ? await sus.porToken(deps.db, d.s) : null;
  if (!s) return bad(404, 'No encontramos tu plan.');
  // Respaldo de la vuelta del pago de la penalidad (como handleEstado): si el webhook no llegó,
  // se procesa el pago aquí. Solo cuenta un pago cuya referencia es la de este plan.
  if (request.method === 'GET' && /^\d+$/.test(d.payment_id ?? '') && modo(s) !== 'cerrada') {
    try {
      const pago = await deps.mp.obtenerPago(d.payment_id);
      if (pago?.external_reference === `pen-${s.id}`) {
        await procesarPagoPenalidad(deps, env, pago);
        s = await sus.porId(deps.db, s.id);
      }
    } catch (e) {
      console.error('cancelar/procesarPagoPenalidad', s.id, e);
    }
  }
  const m = modo(s);
  const penalidad = penalidadDe(s);
  if (request.method === 'GET') {
    return json(200, { ok: true, modo: m, titulo: titulo(s), cobros_aprobados: s.cobros_aprobados, duracion_meses: s.duracion_meses,
      pasarela: s.pasarela, cuota_centimos: s.cuota_centimos, penalidad_centimos: penalidad, detalle: m === 'activa' ? detallePenalidad(s) : '',
      ...(esMadrePareja(s) ? { pareja: await datosPareja(deps, env, s, m, penalidad) } : {}) });
  }
  try {
    // Pareja: sale una persona y la otra sigue. Si ya queda una sola, se cancela la madre como siempre.
    if (esMadrePareja(s) && d.quien !== undefined && d.quien !== 'ambos') {
      if (![1, 2].includes(d.quien)) return bad(400, 'Elige quién deja el plan.');
      if (m === 'activa') {
        const ps = await personasDe(deps.db, s);
        if (!ps.find((p) => p.orden === d.quien)?.sigue) return bad(409, 'Esa persona ya dejó el plan.');
        if (ps.filter((p) => p.sigue).length > 1) {
          const r = await salirUno(deps, env, s, { orden: d.quien, pagar: d.pagar === true, traspaso: d.traspaso === true });
          if (!r.ok) return bad(r.status, r.error);
          const madre = await sus.porId(deps.db, s.id);
          return json(200, { ok: true, salio: d.quien, cuota_centimos: madre.cuota_centimos, penalidad_centimos: r.hija.penalidad_centimos,
            ...r.pago, ...(r.traspaso_limite ? { traspaso: true, traspaso_limite: r.traspaso_limite } : {}) });
        }
      }
    }
    if (m === 'cerrada') return bad(409, 'Tu plan ya está cerrado. No tienes nada pendiente.');
    if (m === 'deuda') return d.pagar === true ? await cobrarPenalidad(env, deps, s) : bad(409, 'Tu plan ya está cancelado. Solo queda pagar la penalidad.');
    if (d.pagar === true && penalidad > 0) return await cobrarPenalidad(env, deps, s);
    return await cancelarYa(env, deps, s);
  } catch (e) {
    console.error('cancelar plan', e);
    return bad(503, `No pudimos abrir ${nombrePasarela(s)}. Intenta de nuevo.`);
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DOCUMENTO = { dni: /^\d{8}$/, ce: /^[A-Z0-9]{6,12}$/, pasaporte: /^[A-Z0-9]{6,12}$/ };
const MSJ_LINK = 'Este link ya no sirve. Pídele uno nuevo al equipo por WhatsApp.';

async function linkVigente(deps, l) {
  const s = typeof l === 'string' && l ? await sus.porLinkHash(deps.db, await sha256Hex(l)) : null;
  if (!s || s.link_usado_en || s.estado !== 'pendiente' || Date.parse(s.vence_en) <= deps.ahora().getTime()) return null;
  return s;
}

export async function handleSuscripcionLink(request, env, deps) {
  if (!['GET', 'POST'].includes(request.method)) return bad(405, 'Método no permitido');
  if (request.method === 'GET') {
    const s = await linkVigente(deps, new URL(request.url).searchParams.get('l'));
    if (!s) return bad(410, MSJ_LINK);
    const c = condicionesSuscripcion(s.producto, s.duracion_meses);
    return json(200, { ok: true, nombre: s.nombre.split(' ')[0], titulo: c.titulo, cuota_centimos: s.cuota_centimos,
      pasarela: s.pasarela, precio_mes_centimos: s.precio_mes_centimos, cobros: c.cobros, ahorro_centimos: s.precio_mes_centimos - s.cuota_centimos });
  }
  const d = await readJson(request);
  const s = await linkVigente(deps, d.l);
  if (!s) return bad(410, MSJ_LINK);
  const email = String(d.email ?? '').trim();
  const tipo = String(d.tipo_documento ?? '');
  const documento = String(d.documento ?? '').replace(/[\s.-]+/g, '').toUpperCase();
  const whatsapp = String(d.whatsapp ?? '').replace(/[^\d+]/g, '');
  if (!EMAIL.test(email)) return bad(400, 'Revisa tu correo.');
  if (!Object.hasOwn(DOCUMENTO, tipo) || !DOCUMENTO[tipo].test(documento)) return bad(400, 'Revisa tu documento.');
  if (!/^\+?\d{9,15}$/.test(whatsapp)) return bad(400, 'Revisa tu número de WhatsApp.');
  if (d.acepto !== true) return bad(400, 'Para continuar, acepta los cobros mensuales y las condiciones.');
  const deuda = await sus.deudaPorDni(deps.db, documento);
  if (deuda) {
    await avisarPenalidadPendiente(deps, env, deuda);
    return bad(409, MSJ_DEUDA, { motivo: 'penalidad' });
  }
  const ahora = deps.ahora();
  if (esCulqi(s)) {
    if (!culqiAbierto(env)) return bad(503, MSJ_CULQI_APAGADO);
    if (!(await sus.prepararLink(deps.db, { id: s.id, email, dni: documento, whatsapp, condicionesVersion: CONDICIONES_VERSION, ahora }))) return bad(410, MSJ_LINK);
    const [nombres, ...apellidos] = s.nombre.split(' ');
    return json(200, { ok: true, s: s.token, culqi: ventanaCulqi(env, { titulo: titulo(s), montoCentimos: s.cuota_centimos, email, nombres, apellidos: apellidos.join(' '), mensual: true }) });
  }
  if (!(await sus.usarLink(deps.db, { hash: await sha256Hex(d.l), nombre: s.nombre, email, dni: documento, whatsapp, condicionesVersion: CONDICIONES_VERSION, ahora }))) {
    return bad(410, MSJ_LINK);
  }
  try {
    const c = condicionesSuscripcion(s.producto, s.duracion_meses);
    // El correo es para nuestros recibos; a Mercado Pago no se le manda (el preapproval llega por el plan).
    const plan = await deps.mp.crearSuscripcion({ suscripcionId: s.id, titulo: c.titulo, cuotaCentimos: s.cuota_centimos, cobros: c.cobros,
      urlRetorno: `${siteUrl(env)}/suscribirse/listo/?s=${s.token}`, numeroPlan: await sus.contarPlanes(deps.db, s.id) });
    await sus.guardarPlan(deps.db, s.id, plan.planId, ahora);
    return json(200, { ok: true, url: plan.init_point });
  } catch (e) {
    console.error('link de suscripción', e);
    return bad(503, 'No pudimos abrir Mercado Pago. Pídele al equipo un link nuevo.');
  }
}

export async function handleSuscripcionEstado(request, env, deps) {
  if (request.method !== 'GET') return bad(405, 'Método no permitido');
  const q = new URL(request.url).searchParams;
  let s = await sus.porToken(deps.db, q.get('s') || '');
  if (!s) return bad(404, 'No encontramos tu plan.');
  // Mercado Pago a veces no avisa cuando el primer cobro pendiente se aprueba: la página de regreso pide
  // sync=1 de vez en cuando y la web le pregunta ella misma. Si Mercado Pago falla, responde lo guardado.
  if (q.get('sync') === '1' && s.estado === 'pendiente' && (s.mp_plan_id || s.mp_preapproval_id)) {
    try {
      await sincronizarSuscripcion(deps, env, s);
      s = await sus.porId(deps.db, s.id);
    } catch (e) {
      console.error('estado/sincronizar suscripción', s.id, e);
    }
  }
  return json(200, { ok: true, estado: s.estado, titulo: titulo(s), nombre: s.nombre?.split(' ')[0] ?? null });
}

// Respaldo diario de cobros: lo llama el cron de las 8:00 con el mismo token que el resumen diario.
export async function handleBarridoSuscripciones(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  if (!env.RESUMEN_TOKEN) return bad(503, 'Respaldo sin configurar');
  if (!(await mismoToken(request.headers.get('Authorization') || '', `Bearer ${env.RESUMEN_TOKEN}`))) return bad(401, 'No autorizado');
  return json(200, { ok: true, ...(await barrerSuscripciones(deps, env)) });
}

// Revisión de cobros cada 15 min (spec 2026-11-26-citas-por-cobro): mismo cron y token.
export async function handleRevisionCobros(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  if (!env.RESUMEN_TOKEN) return bad(503, 'Revisión sin configurar');
  if (!(await mismoToken(request.headers.get('Authorization') || '', `Bearer ${env.RESUMEN_TOKEN}`))) return bad(401, 'No autorizado');
  // Primero los traspasos vencidos (Plan Parejas): pocos y con fecha; la original debe cancelarse antes del cobro.
  let vencidos = 0;
  try {
    vencidos = await vencerTraspasos(deps, env, deps.ahora());
  } catch (e) {
    console.error('vencer traspasos', e);
  }
  // Los cobros de Culqi que quedaron sin respuesta (pago único).
  try {
    await revisarCobrosPendientes(deps, env);
  } catch (e) {
    console.error('cobros de Culqi pendientes', e);
  }
  try {
    await revisarMensualesCulqi(deps, env);
  } catch (e) {
    console.error('mensuales de Culqi', e);
  }
  return json(200, { ok: true, ...(await revisarCobros(deps, env)), traspasos_vencidos: vencidos });
}
