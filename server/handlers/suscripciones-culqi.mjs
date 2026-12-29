// ─── Cobros de Culqi que no son de una reserva ──────────────────────────────
// POST /api/suscripciones/cobrar-culqi { s, origen, tds?, que }  que: 'plan' (link del panel, sin cita) o 'penalidad'
// Igual que en una reserva: una marca antes de cobrar, que solo se suelta cuando se sabe que no se cobró. La del link
// es su propio `link_usado_en`; la de la penalidad, una fila de sync_estado.
import { json, readJson } from '../http.mjs';
import * as sus from '../suscripciones/repo.mjs';
import { culqiAbierto, esOrigenCulqi, MARGEN_BUSQUEDA_MS, MSJ_CULQI_APAGADO } from '../pagos/culqi.mjs';
import { resolverIntento, sincronizarCulqi, suscribirConCulqi } from '../suscripciones/culqi.mjs';
import { procesarPagoPenalidad } from '../suscripciones/penalidad.mjs';
import { alertaEquipo } from '../reservas/confirmar.mjs';

const bad = (status, error, extra = {}) => json(status, { ok: false, error, ...extra });
export const MSJ_EN_CURSO = 'Estamos revisando tu pago. No pagues de nuevo: te escribimos apenas se confirme.';
const enCurso = () => bad(409, MSJ_EN_CURSO, { motivo: 'en_curso' });
const VIEJO_MS = 2 * 60000;
const POR_VUELTA = 2; // la revisión comparte con las demás el límite de consultas de Cloudflare

async function avisarPorRevisar(deps, env, s, que) {
  try {
    if (!(await sus.tomarMarca(deps.db, `culqi_avisado:${que}:${s.id}`, deps.ahora()))) return;
    const salio = await alertaEquipo(deps, env, 'Pago con Culqi por revisar',
      `${s.nombre} (${s.whatsapp ?? 'sin WhatsApp'}): Culqi no confirmó ${que === 'penalidad' ? 'el pago de su penalidad' : 'el primer cobro de su plan mensual'} y no sabemos si pasó. Búscalo en CulqiPanel por el correo ${s.email}. La web lo sigue buscando y no lo deja pagar de nuevo.`);
    if (salio === false) await sus.soltarMarca(deps.db, `culqi_avisado:${que}:${s.id}`);
  } catch (e) {
    console.error('aviso de cobro por revisar', s.id, e);
  }
}
async function enRevision(deps, env, s, que) {
  await avisarPorRevisar(deps, env, s, que);
  return json(202, { ok: true, estado: 'revisando' });
}

async function cobrarPlan(deps, env, s, d) {
  const x = await suscribirConCulqi(deps, env, s, { origen: d.origen, tds: d.tds });
  if (x.tipo === 'cobrada') return json(200, { ok: true, estado: 'activa' });
  if (x.tipo === 'incierto') return enRevision(deps, env, s, 'plan');
  await sus.soltarLink(deps.db, s.id);
  if (x.tipo === '3ds') return json(200, { ok: true, requiere_3ds: true });
  return x.tipo === 'rechazado' ? bad(402, x.mensaje, { motivo: 'rechazado' }) : bad(503, x.mensaje);
}

const refPenalidad = (s) => `pen-${s.id}`;
export const marcaPenalidad = (s) => `pen_cobro:${s.id}`;

// Busca en Culqi un pago de penalidad sin respuesta y lo registra. true si estaba.
export async function revisarPenalidad(deps, env, s, desde) {
  const pago = await deps.culqi.buscarCargo({ reservaId: refPenalidad(s), email: s.email, montoCentimos: s.penalidad_centimos,
    desde: new Date(Date.parse(desde) - MARGEN_BUSQUEDA_MS) });
  if (!pago) return false;
  await procesarPagoPenalidad(deps, env, pago);
  await sus.soltarMarca(deps.db, marcaPenalidad(s));
  return true;
}

async function cobrarPenalidad(deps, env, s, d, tomada) {
  const [nombres, ...apellidos] = String(s.nombre ?? '').split(' ');
  const res = await deps.culqi.cobrar({ reservaId: refPenalidad(s), montoCentimos: s.penalidad_centimos, titulo: 'AJL Nutrición · penalidad por cancelar', email: s.email,
    pagador: { nombres, apellidos: apellidos.join(' '), whatsapp: s.whatsapp }, origen: d.origen, tds: d.tds,
    dispositivo: typeof d.dispositivo === 'string' ? d.dispositivo.slice(0, 200) : null });
  if (res.tipo === '3ds' || res.tipo === 'rechazado') {
    await sus.soltarMarca(deps.db, marcaPenalidad(s));
    return res.tipo === '3ds' ? json(200, { ok: true, requiere_3ds: true }) : bad(402, res.mensaje, { motivo: 'rechazado' });
  }
  try {
    if (res.tipo === 'aprobado') {
      await procesarPagoPenalidad(deps, env, res.pago);
      await sus.soltarMarca(deps.db, marcaPenalidad(s));
      return json(200, { ok: true, estado: 'pagada' });
    }
    if (await revisarPenalidad(deps, env, s, tomada.toISOString())) return json(200, { ok: true, estado: 'pagada' });
  } catch (e) {
    console.error('penalidad con Culqi', s.id, e);
  }
  return enRevision(deps, env, s, 'penalidad');
}

export async function handleCobrarSuscripcionCulqi(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const leido = await readJson(request);
  const s = typeof leido.s === 'string' && leido.s ? await sus.porToken(deps.db, leido.s) : null;
  if (!s) return bad(404, 'No encontramos tu plan.');
  if (!culqiAbierto(env)) return bad(503, MSJ_CULQI_APAGADO);
  const d = { ...leido, tds: leido.tds && typeof leido.tds === 'object' ? leido.tds : null };
  if (s.pasarela !== 'culqi' || !esOrigenCulqi(d.origen) || !['plan', 'penalidad'].includes(d.que)) return bad(400, 'Datos inválidos');
  const ahora = deps.ahora();
  let trabajo;
  if (d.que === 'plan') {
    if (s.estado !== 'pendiente') return json(200, { ok: true, estado: s.estado });
    // Solo un link del panel, con sus datos y condiciones ya aceptados. El mensual con cita se paga en su reserva.
    if (!s.link_token_hash || s.reserva_id || !s.acepto_condiciones_version) return bad(400, 'Datos inválidos');
    if (!(await sus.tomarLink(deps.db, s.id, ahora))) return s.link_usado_en || Date.parse(s.vence_en) > ahora.getTime() ? enCurso() : bad(410, 'Este link ya no sirve. Pídele uno nuevo al equipo por WhatsApp.', { motivo: 'vencida' });
    trabajo = cobrarPlan(deps, env, s, d);
  } else {
    if (s.penalidad_estado === 'pagada') return json(200, { ok: true, estado: 'pagada' });
    if (!(s.penalidad_centimos > 0)) return bad(400, 'Vuelve a tocar «Pagar» para continuar.');
    if (!(await sus.tomarMarca(deps.db, marcaPenalidad(s), ahora))) return enCurso();
    trabajo = cobrarPenalidad(deps, env, s, d, ahora);
  }
  deps.enSegundoPlano?.(trabajo.catch((e) => console.error('cobrar-culqi suscripción', e)));
  return trabajo;
}

// Un aviso de Culqi sobre un cobro mensual. Si el cobro no es de la suscripción vigente (un intento que se cerró y
// cobró igual), se registra sin contar y se avisa una vez: hay que devolverlo.
export async function avisoDeSuscripcion(deps, env, s, pago = null) {
  await sincronizarCulqi(deps, env, s);
  if (pago?.status !== 'approved' || await sus.estadoDeCobro(deps.db, pago.id)) return;
  const { pagoNuevoAprobado } = await sus.registrarCobro(deps.db, { suscripcionId: s.id, mpPaymentId: pago.id, estado: 'approved',
    montoCentimos: Math.round(pago.transaction_amount * 100), metodo: pago.payment_method_id, ahora: deps.ahora(), contar: false });
  if (pagoNuevoAprobado) {
    await alertaEquipo(deps, env, 'Cobro de Culqi que no corresponde: devolver',
      `${s.nombre} (${s.whatsapp ?? 'sin WhatsApp'}): Culqi cobró S/${pago.transaction_amount} (${pago.id}) en un intento anterior de su plan. Devuélvelo en CulqiPanel y revisa que no le quede otra suscripción activa.`);
  }
}

// Cada 15 min, por si un aviso no llegó: links y penalidades sin respuesta, y suscripciones cuya fecha de cobro ya
// pasó. Las que siguen vencidas porque Culqi reintenta se turnan (las revisadas hace más tiempo, primero).
export async function revisarMensualesCulqi(deps, env) {
  const ahora = deps.ahora();
  const viejo = new Date(ahora.getTime() - VIEJO_MS).toISOString();
  const intentar = async (s, fn) => { try { await fn(); } catch (e) { console.error('revisar Culqi mensual', s.id, e); } };
  for (const s of await sus.linksCulqiSinResolver(deps.db, viejo, POR_VUELTA)) {
    await intentar(s, async () => {
      const r = await resolverIntento(deps, env, s, { viejo: true });
      if (r === 'libre') await sus.soltarLink(deps.db, s.id);
      if (r === 'pendiente') await avisarPorRevisar(deps, env, s, 'plan');
    });
  }
  for (const { desde, ...s } of await sus.penalidadesCulqiSinResolver(deps.db, viejo, POR_VUELTA)) {
    await intentar(s, async () => { if (!(await revisarPenalidad(deps, env, s, desde))) await avisarPorRevisar(deps, env, s, 'penalidad'); });
  }
  for (const s of await sus.culqiPorCobrar(deps.db, ahora.toISOString(), POR_VUELTA)) await intentar(s, () => sincronizarCulqi(deps, env, s));
}
