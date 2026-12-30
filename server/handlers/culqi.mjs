// ─── Pago con Culqi · AJL Nutrición ─────────────────────────────────────────
// POST /api/reservas/cobrar-culqi   cobra una reserva con el token que dio la ventana de Culqi
// POST /api/reservas/webhook-culqi  aviso de Culqi (cobros y devoluciones)
// A diferencia de Mercado Pago, aquí cobra nuestro servidor. Para no cobrar dos veces, la reserva se marca
// (`cobro_en`) en un solo paso antes de cobrar, y la marca solo se quita cuando Culqi dijo claramente que no
// cobró. Si no se sabe, se queda: se busca el cobro y, si no aparece, lo ve el equipo.
import { json, readJson } from '../http.mjs';
import * as repo from '../reservas/repo.mjs';
import { cotizar } from '../reservas/catalogo.mjs';
import { alertaEquipo, procesarPago } from '../reservas/confirmar.mjs';
import { culqiAbierto, esOrigenCulqi, MARGEN_BUSQUEDA_MS, MSJ_CULQI_APAGADO } from '../pagos/culqi.mjs';
import * as sus from '../suscripciones/repo.mjs';
import { resolverIntento, suscribirConCulqi } from '../suscripciones/culqi.mjs';
import { procesarPagoPenalidad } from '../suscripciones/penalidad.mjs';
import { avisoDeSuscripcion, marcaPenalidad, MSJ_EN_CURSO } from './suscripciones-culqi.mjs';

const bad = (status, error, extra = {}) => json(status, { ok: false, error, ...extra });
const PAGADA = ['confirmada', 'pagada_sin_hora'];
const VIEJO_MS = 2 * 60000; // un pedido que cobra ya no sigue vivo
// ¿Alguna de estas filas (la reserva, o las dos de una pareja) tiene un cobro sin resolver?
export const cobroPendiente = (filas) => filas.some((x) => x.cobro_en && ![...PAGADA, 'cancelada'].includes(x.estado));
export const enCurso = () => bad(409, MSJ_EN_CURSO, { motivo: 'en_curso' });

// La reserva que se paga: en una pareja, la 1, con la suma de las dos.
async function reservaYMonto(deps, r) {
  if (!r.pareja_id) return { r, monto: r.monto_centimos };
  const filas = await repo.reservasDePareja(deps.db, r.pareja_id);
  if (filas.length !== 2) throw new Error(`pareja ${r.pareja_id}: falta una reserva`);
  return { r: filas[0], monto: filas[0].monto_centimos + filas[1].monto_centimos };
}

const pagadorDe = (r) => ({ nombres: r.pagador_nombres, whatsapp: r.pagador_whatsapp,
  apellidos: [r.pagador_apellido_paterno, r.pagador_apellido_materno].filter(Boolean).join(' ') });

// Busca en Culqi el cobro de una reserva marcada y, si existe, la confirma. true si quedó pagada.
export async function revisarCobro(deps, env, reserva) {
  const { r, monto } = await reservaYMonto(deps, reserva);
  if (!r.cobro_en || PAGADA.includes(r.estado)) return PAGADA.includes(r.estado);
  if (r.forma_pago === 'mensual') return revisarMensual(deps, env, r);
  const pago = await deps.culqi.buscarCargo({ reservaId: r.id, email: r.pagador_email, montoCentimos: monto,
    desde: new Date(Date.parse(r.cobro_en) - MARGEN_BUSQUEDA_MS) });
  if (!pago) return false;
  return PAGADA.includes((await procesarPago(deps, env, pago.id, { reservaId: r.id, pago })).estado);
}

async function revisarMensual(deps, env, r) {
  const s = await sus.porReserva(deps.db, r.id);
  const viejo = deps.ahora().getTime() - Date.parse(r.cobro_en) > VIEJO_MS;
  if (s && await resolverIntento(deps, env, s, { viejo }) === 'libre') await repo.soltarCobro(deps.db, r.id);
  return PAGADA.includes((await repo.reservaPorId(deps.db, r.id)).estado);
}

// Un solo correo por cobro; si el correo no sale, queda para la siguiente vuelta del cron.
async function avisarPorRevisar(deps, env, r, motivo) {
  try {
    const salio = await alertaEquipo(deps, env, 'Pago con Culqi por revisar',
      `Reserva ${r.id}: ${r.pagador_nombres ?? r.nombre} (${r.pagador_whatsapp ?? r.whatsapp}). ${motivo} Búscalo en CulqiPanel, en Ventas, por el correo ${r.pagador_email}. La web lo sigue buscando 24 horas y no deja pagar esa reserva de nuevo.`);
    if (salio !== false) await repo.marcarCobroAvisado(deps.db, r.id, deps.ahora());
  } catch (e) {
    console.error('cobrar-culqi/alerta', e);
  }
}
async function enRevision(deps, env, r, motivo) {
  await avisarPorRevisar(deps, env, r, motivo);
  return json(202, { ok: true, estado: 'revisando' });
}

export async function handleCobrarCulqi(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const d = await readJson(request);
  const leida = await repo.reservaPorToken(deps.db, String(d.token || ''));
  if (!leida) return bad(404, 'No encontramos tu reserva. Vuelve a elegir tu hora.');
  if (!culqiAbierto(env)) return bad(503, MSJ_CULQI_APAGADO);
  const { r, monto } = await reservaYMonto(deps, leida);
  if (r.pasarela !== 'culqi' || !esOrigenCulqi(d.origen)) return bad(400, 'Datos inválidos');
  if (PAGADA.includes(r.estado)) return json(200, { ok: true, estado: r.estado });
  if (r.cobro_en) return enCurso();
  if (r.estado === 'apartada' || !['completo', 'mensual'].includes(r.forma_pago)) return bad(400, 'Vuelve a tocar «Pagar» para continuar.');

  const ahora = deps.ahora();
  if (!(await repo.marcarCobro(deps.db, r.id, ahora))) {
    // Otro pedido ganó la marca, o la hora venció. En ninguno de los dos casos se cobra.
    const actual = await repo.reservaPorId(deps.db, r.id);
    return actual.cobro_en ? enCurso() : bad(410, 'Se venció el tiempo para pagar. Elige tu hora de nuevo.', { motivo: 'vencida' });
  }
  // Desde aquí puede haber plata de por medio: si la persona pierde la conexión, Cloudflare corta el pedido a la
  // mitad salvo que el trabajo quede registrado con waitUntil.
  const trabajo = r.forma_pago === 'mensual' ? suscribirYConfirmar(deps, env, { r, d }) : cobrarYConfirmar(deps, env, { r, monto, d });
  deps.enSegundoPlano?.(trabajo.catch((e) => console.error('cobrar-culqi', e)));
  return trabajo;
}

// Pago mensual: la cita se confirma con el primer cobro hecho (procesarCobro), que Culqi hace en segundos.
async function suscribirYConfirmar(deps, env, { r, d }) {
  const s = await sus.porReserva(deps.db, r.id);
  if (s?.pasarela !== 'culqi' || s.estado !== 'pendiente') {
    await repo.soltarCobro(deps.db, r.id);
    return bad(400, 'Vuelve a tocar «Pagar» para continuar.');
  }
  const x = await suscribirConCulqi(deps, env, s, { origen: d.origen, tds: d.tds && typeof d.tds === 'object' ? d.tds : null });
  if (x.tipo === 'cobrada') {
    const { estado } = await repo.reservaPorId(deps.db, r.id);
    if (PAGADA.includes(estado)) return json(200, { ok: true, estado });
  }
  if (['cobrada', 'incierto'].includes(x.tipo)) {
    return enRevision(deps, env, r, x.tipo === 'cobrada' ? 'Culqi hizo el primer cobro mensual, pero la cita no quedó confirmada.' : 'Culqi no confirmó el primer cobro mensual y no sabemos si pasó.');
  }
  await repo.soltarCobro(deps.db, r.id);
  if (x.tipo === '3ds') return json(200, { ok: true, requiere_3ds: true });
  return x.tipo === 'rechazado' ? bad(402, x.mensaje, { motivo: 'rechazado' }) : bad(503, x.mensaje);
}

async function cobrarYConfirmar(deps, env, { r, monto, d }) {
  const cuotas = Number(d.cuotas);
  const res = await deps.culqi.cobrar({
    reservaId: r.id, montoCentimos: monto, titulo: cotizar(r.producto, r.duracion_meses)?.titulo ?? 'AJL Nutrición',
    email: r.pagador_email, pagador: pagadorDe(r), origen: d.origen,
    dispositivo: typeof d.dispositivo === 'string' ? d.dispositivo.slice(0, 200) : null,
    tds: d.tds && typeof d.tds === 'object' ? d.tds : null,
    cuotas: Number.isInteger(cuotas) && cuotas > 0 && cuotas <= 48 ? cuotas : 0,
  });
  if (res.tipo === '3ds') {
    await repo.soltarCobro(deps.db, r.id);
    return json(200, { ok: true, requiere_3ds: true });
  }
  if (res.tipo === 'rechazado') {
    await repo.soltarCobro(deps.db, r.id);
    if (res.cargoId) {
      await repo.registrarPago(deps.db, { reserva_id: r.id, mp_payment_id: res.cargoId, estado: 'rejected', monto_centimos: monto,
        metodo: null, detalle: res.codigo, ahora: deps.ahora() }).catch((e) => console.error('cobrar-culqi/registrar rechazo', e));
    }
    return bad(402, res.mensaje, { motivo: 'rechazado' });
  }
  try {
    if (res.tipo === 'aprobado') {
      const { estado } = await procesarPago(deps, env, res.pago.id, { reservaId: r.id, pago: res.pago });
      if (PAGADA.includes(estado)) return json(200, { ok: true, estado });
      return enRevision(deps, env, r, `Culqi cobró (${res.pago.id}), pero la cita no quedó confirmada.`);
    }
    if (await revisarCobro(deps, env, await repo.reservaPorId(deps.db, r.id))) {
      return json(200, { ok: true, estado: (await repo.reservaPorId(deps.db, r.id)).estado });
    }
  } catch (e) {
    console.error('cobrar-culqi', e);
    if (res.tipo === 'aprobado') return enRevision(deps, env, r, `Culqi cobró (${res.pago.id}), pero falló la confirmación de la cita.`);
  }
  return enRevision(deps, env, r, 'Culqi no respondió y no sabemos si se cobró.');
}

// Culqi avisa un cobro o una devolución. Su guía no describe una firma, así que el aviso no se cree: solo se
// toma el id del cobro y se le pregunta a Culqi qué pasó. Quien invente avisos solo logra que preguntemos.
const CARGO = /\bchr_(?:test|live)_[A-Za-z0-9]{8,64}\b/;
const SUSCRIPCION = /\bsxn_(?:test|live)_[A-Za-z0-9]{8,64}\b/;
const deCulqi = (s) => s?.pasarela === 'culqi';

export async function handleWebhookCulqi(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const texto = (await request.text().catch(() => '')).slice(0, 50000);
  const id = texto.match(CARGO)?.[0];
  const susId = texto.match(SUSCRIPCION)?.[0];
  if (!id && !susId) return json(200, { ok: true, ignorado: true });
  try {
    if (!id) {
      const s = await sus.porPreapproval(deps.db, susId);
      if (!deCulqi(s)) return json(200, { ok: true, ignorado: true });
      await avisoDeSuscripcion(deps, env, s);
      return json(200, { ok: true });
    }
    const pago = await deps.culqi.obtenerCargo(id);
    if (pago.suscripcion_id) {
      const s = await sus.porId(deps.db, pago.suscripcion_id);
      if (!deCulqi(s)) return json(200, { ok: true, ignorado: true });
      await avisoDeSuscripcion(deps, env, s, pago);
      return json(200, { ok: true });
    }
    if (pago.external_reference?.startsWith('pen-')) {
      await procesarPagoPenalidad(deps, env, pago);
      const s = await sus.porId(deps.db, pago.external_reference.slice(4));
      if (s?.penalidad_estado === 'pagada') await sus.soltarMarca(deps.db, marcaPenalidad(s));
      return json(200, { ok: true });
    }
    const r = pago.external_reference ? await repo.reservaPorId(deps.db, pago.external_reference) : null;
    // La cuenta también cobra por otros lados (CulqiLink, a mano): eso no es de la web.
    if (r?.pasarela !== 'culqi') return json(200, { ok: true, ignorado: true });
    await procesarPago(deps, env, pago.id, { reservaId: r.id, pago });
    return json(200, { ok: true });
  } catch (e) {
    console.error('webhook-culqi', e);
    return bad(500, 'Error procesando el aviso');
  }
}

// La corre el cron de cada 15 min: busca los cobros que quedaron sin respuesta, por si el aviso no llegó.
// Devuelve cuántas citas confirmó. La marca no se quita sola: si el cobro nunca aparece, decide el equipo.
export async function revisarCobrosPendientes(deps, env) {
  const ahora = deps.ahora().getTime();
  const filas = await repo.cobrosSinResolver(deps.db, { antesDe: new Date(ahora - 2 * 60000), desde: new Date(ahora - 24 * 3600000) });
  let confirmadas = 0;
  for (const f of filas) {
    try {
      if (await revisarCobro(deps, env, await repo.reservaPorId(deps.db, f.id))) { confirmadas++; continue; }
    } catch (e) {
      console.error('revisar cobro de Culqi', f.id, e);
    }
    // El pedido que cobraba pudo morir antes de avisar.
    const r = await repo.reservaPorId(deps.db, f.id);
    if (r.cobro_en && !r.cobro_avisado_en && !PAGADA.includes(r.estado)) await avisarPorRevisar(deps, env, r, 'El cobro quedó a medias y no sabemos si pasó.');
  }
  return confirmadas;
}

// POST /api/equipo/culqi-liberar { id }: el equipo no encontró el cobro en CulqiPanel y suelta la reserva para que el
// paciente pueda pagar de nuevo. Antes se busca otra vez en Culqi: si sí se cobró, se confirma en vez de liberar.
const ESPERA_LIBERAR_MS = 10 * 60000;
export async function handleLiberarCobro(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const acceso = await deps.acceso(request, env);
  if (!acceso.ok) return bad(401, 'Tu sesión venció. Entra de nuevo.');
  const d = await readJson(request);
  const pedida = typeof d.id === 'string' && d.id ? await repo.reservaPorId(deps.db, d.id) : null;
  if (!pedida) return bad(404, 'No encontramos esa reserva.');
  const { r } = await reservaYMonto(deps, pedida);
  if (!r.cobro_en || !['pagando', 'expirada'].includes(r.estado)) return bad(409, 'Esa reserva ya no tiene un cobro por revisar. Recarga la página.');
  if (deps.ahora().getTime() - Date.parse(r.cobro_en) < ESPERA_LIBERAR_MS) return bad(409, 'El cobro es muy reciente. Espera 10 minutos y prueba de nuevo.');
  try {
    if (await revisarCobro(deps, env, r)) return json(200, { ok: true, estado: 'confirmada' });
  } catch (e) {
    console.error('liberar cobro de Culqi', r.id, e);
    return bad(502, 'Culqi no respondió y no liberamos nada. Prueba de nuevo en unos minutos.');
  }
  if (r.forma_pago === 'mensual') {
    // En el mensual ya la soltó revisarCobro, salvo que en Culqi quede una suscripción viva que todavía puede cobrar.
    if ((await repo.reservaPorId(deps.db, r.id)).cobro_en) return bad(409, 'En Culqi queda una suscripción de esta persona que todavía puede cobrar. Cancélala en CulqiPanel y prueba de nuevo.');
  } else await repo.soltarCobro(deps.db, r.id);
  console.log('cobro de Culqi liberado', r.id, acceso.email);
  return json(200, { ok: true, estado: 'liberada' });
}
