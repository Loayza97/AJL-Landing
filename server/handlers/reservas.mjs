// ─── API de reservas y pago · AJL Nutrición ─────────────────────────────────
// GET  /api/reservas/horas      horas libres de una semana
// POST /api/reservas/apartar    aparta una hora 15 min
// POST /api/reservas/pagar      guarda los datos y crea el pago en Mercado Pago (con `forma`, elige ahí cómo paga)
// POST /api/reservas/transferencia  guarda los datos y guarda la hora 2 h para pagar por transferencia
// GET  /api/reservas/estado     estado de la reserva (y respaldo del webhook)
// POST /api/reservas/webhook-mp aviso firmado de Mercado Pago
// GET  /api/reservas/ics        archivo para «Agregar a mi calendario»
// POST /api/reservas/reubicar   nueva hora para quien pagó y perdió la suya
// POST /api/reservas/resumen-diario  correo diario al equipo con quienes no pagaron (cron)
import { json, readJson, siteUrl, clientIp } from '../http.mjs';
import { origenValido } from '../../src/data/origen.js';
import { horaOrigen } from '../rastreo/topes.mjs';
import { randomToken } from '../tokens.mjs';
import { inicioUtc, sumarDias, fechaLima, etiquetaLima, finDeReserva, diasEntre } from '../reservas/tiempo.mjs';
import { horasLibres } from '../reservas/disponibilidad.mjs';
import { resolverDia } from '../reservas/config-disponibilidad.mjs';
import { cargarConfig } from '../reservas/repo-disponibilidad.mjs';
import { cotizar } from '../reservas/catalogo.mjs';
import { culqiAbierto } from '../pagos/culqi.mjs';
import { leerLinkPago } from '../pagos/links.mjs';
import { enCurso, revisarCobro, revisarCobrosPendientes } from './culqi.mjs';
import { esPareja, inicioSegunda } from '../reservas/pareja.mjs';
import { tipoDeReserva } from '../agenda/tipos.mjs';
import { correoResumenNoPagadas } from '../reservas/correos.mjs';
import { sincronizarCalendario, alertarFallidos } from '../reservas/sincronizar.mjs';
import { programarAvisos } from '../reservas/avisos-disponibilidad.mjs';
import { revisarAgenda } from '../reservas/salud-agenda.mjs';
import { DESDE_DIAS, MARGEN_MIN, HASTA_DIAS, MAX_RETENCIONES, MAX_DIAS_CONSULTA } from '../reservas/constantes.mjs';
import * as repo from '../reservas/repo.mjs';
import { procesarPago, finalizarConfirmacion, finalizarPareja, alertaEquipo } from '../reservas/confirmar.mjs';
import { firmaValida, pagadorMp } from '../reservas/mercadopago.mjs';
import { icsDeReserva, enlaceGoogleCalendar } from '../reservas/ics.mjs';
import { CONDICIONES_VERSION } from '../../src/data/condiciones.js';
import { contacto } from '../../src/data/contacto.js';
import { validarDatos, validarDatosPareja, hoyEnLima } from '../../src/data/validar-datos.js';
import { codigoReserva } from '../../src/data/transferencia.js';
import * as sus from '../suscripciones/repo.mjs';
import { procesarCobro, procesarPreapproval, sincronizarDeReserva, sincronizarPreapproval, avisarPenalidadPendiente, MSJ_DEUDA } from '../suscripciones/procesar.mjs';
import { procesarPagoPenalidad } from '../suscripciones/penalidad.mjs';
import { condicionesSuscripcion } from '../suscripciones/calculo.mjs';
import { datosPublicos } from '../../src/data/nutricionistas.js';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
// Id de un preapproval de Mercado Pago (hexadecimal): cualquier otra cosa no se le pasa a su API.
const PREAPPROVAL = /^[A-Za-z0-9]{1,64}$/;
// En punto o a y media: un tramo de D1 puede empezar a las 10:30 o el almuerzo terminar a y media
// (las horas salen de horasLibres; aquí solo se descarta lo que nunca puede ser un inicio).
const INICIO = /^\d{4}-\d{2}-\d{2}T\d{2}:(00|30):00Z$/;
const MODALIDADES = new Set(['presencial', 'video']);
const bad = (status, error, extra = {}) => json(status, { ok: false, error, ...extra });
const MSJ_OCUPADA = 'Esa hora acaba de ocuparse. Elige otra.';
const MSJ_TOPE = 'Ese día ya no tiene cupos. Elige otro día.';

const nutriValida = (deps, id) => !id || deps.nutricionistas.some((n) => n.id === id);

// Huella para el límite de retenciones: la IP no se guarda, solo un hash que
// cambia cada día y se borra cuando termina la retención.
async function huellaDe(request, fecha) {
  const datos = new TextEncoder().encode(`${clientIp(request) || 'sin-ip'}|${fecha}`);
  const hash = await crypto.subtle.digest('SHA-256', datos);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Lo que hace falta para calcular horas de `dias` fechas desde `desde`: eventos
// de Google, reservas activas y la configuración de disponibilidad de D1 para
// esas mismas fechas. Si algo no se puede leer, lanza: quien llama responde 503
// (nunca «sin horas» ni valores por defecto).
export async function contexto(deps, desde, dias) {
  const hasta = sumarDias(desde, dias - 1);
  const [eventos, reservas, config] = await Promise.all([
    deps.google.listarEventos(inicioUtc(desde, 0), inicioUtc(sumarDias(desde, dias), 0)),
    repo.reservasActivasEntre(deps.db, desde, sumarDias(desde, dias), deps.ahora()),
    cargarConfig(deps.db, { desde, hasta }),
  ]);
  return { eventos, reservas, config, desde, hasta };
}

// La disponibilidad de una fecha del contexto. cargarConfig solo trae los
// cambios de un día del rango pedido: fuera de él se ignorarían sin aviso, así
// que una fecha de afuera es un error.
export function diaDe(ctx, fecha) {
  if (!(fecha >= ctx.desde && fecha <= ctx.hasta)) {
    throw new Error(`disponibilidad: el ${fecha} está fuera del rango leído (${ctx.desde} a ${ctx.hasta})`);
  }
  return resolverDia(ctx.config, fecha);
}

// Los topes de ese día para las sentencias que escriben (repo.mjs, agenda/repo.mjs).
export const topesDe = (dia) => ({ tope: dia.topeEquipoMin, topeNutri: dia.topeNutriMin });

export function libresDelDia(deps, ctx, { fecha, modalidad, filtro, duracionMin = 60, pasoMin = 60 }) {
  const ahora = deps.ahora();
  // Fuera de la ventana de venta no se vende nada: ni hace falta resolver el día.
  const distancia = diasEntre(fechaLima(ahora), fecha);
  if (distancia < DESDE_DIAS || distancia > HASTA_DIAS) return [];
  return horasLibres({ fecha, modalidad, nutricionistas: deps.nutricionistas, eventos: ctx.eventos, reservas: ctx.reservas,
    ahora, dia: diaDe(ctx, fecha), filtroNutricionista: filtro || null, desdeDias: DESDE_DIAS, hastaDias: HASTA_DIAS,
    duracionMin, pasoMin, margenMin: MARGEN_MIN });
}

// Horas de un bloque de dos citas seguidas (2 × minutosCadaUno), de la misma nutricionista: empiezan
// siempre en punto y el bloque entero ha de caber libre (ventana, almuerzo, citas, eventos y topes,
// que ya cuentan los 2 × minutosCadaUno). Un turno que empieza a y media ofrece desde la hora en punto siguiente.
export function libresDeBloque(deps, ctx, { fecha, modalidad, filtro, minutosCadaUno }) {
  return libresDelDia(deps, ctx, { fecha, modalidad, filtro, duracionMin: 2 * minutosCadaUno, pasoMin: 30 })
    .filter((h) => h.hora.endsWith(':00'));
}

// Datos de la cita para el .ics y para el enlace de Google Calendar.
export function eventoDe(r) {
  const tipo = tipoDeReserva(r);
  const precio = tipo ? null : cotizar(r.producto, r.duracion_meses);
  return {
    titulo: `Tu ${tipo ? 'cita' : 'sesión'} en AJL Nutrición · ${tipo ? tipo.nombre : (precio?.titulo ?? '')}`,
    inicioUtc: r.inicio_utc,
    finUtc: finDeReserva(r),
    ubicacion: r.modalidad === 'presencial' ? contacto.direccion : (r.meet_url || 'Videollamada (enlace en tu invitación)'),
    descripcion: `Si necesitas mover tu cita, escríbenos por WhatsApp: ${contacto.telefonoPacientesTexto}.`,
  };
}

// pareja: las dos reservas del Plan Parejas en orden (r es la 1). La vista lleva el total de los dos
// y, en `pareja`, las dos citas. Una individual no trae `pareja`.
// formas: lo que cuesta la compra con cada forma de pago (formasDe). forma_fija: ya no se puede cambiar
// de forma, porque la reserva (o alguna de las dos de la pareja) dejó de estar solo apartada.
export function vista(r, deps, env, ultimo = null, pareja = null) {
  const precio = cotizar(r.producto, r.duracion_meses, r.forma_pago ?? 'completo');
  const n = deps.nutricionistas.find((x) => x.id === r.nutricionista_id);
  const ahoraMs = deps.ahora().getTime();
  const vencida = ['apartada', 'pagando'].includes(r.estado) && Date.parse(r.retencion_hasta) < ahoraMs;
  const soloApartada = (x) => x.estado === 'apartada' && Date.parse(x.retencion_hasta) >= ahoraMs;
  const nutri = (id) => {
    const x = deps.nutricionistas.find((y) => y.id === id);
    return x ? { id: x.id, nombre: x.nombre } : null;
  };
  const extra = pareja ? {
    monto_centimos: pareja.reduce((t, x) => t + x.monto_centimos, 0),
    pareja: pareja.map((x) => ({
      orden: x.pareja_orden, nombre: x.nombre ? x.nombre.split(' ')[0] : null, etiqueta: etiquetaLima(x.inicio_utc), inicio: x.inicio_utc,
      modalidad: x.modalidad, nutricionista: nutri(x.nutricionista_id), meet: x.meet_url || null,
      google_calendar: x.estado === 'confirmada' ? enlaceGoogleCalendar(eventoDe(x)) : null,
    })),
  } : {};
  return {
    ok: true,
    estado: vencida ? 'expirada' : r.estado,
    titulo: precio?.titulo ?? r.producto,
    producto: r.producto,
    duracion_meses: r.duracion_meses,
    monto_centimos: r.monto_centimos,
    requiere_dni: Boolean(precio?.requiereDni),
    retencion_hasta: r.retencion_hasta,
    inicio: r.inicio_utc,
    etiqueta: etiquetaLima(r.inicio_utc),
    modalidad: r.modalidad,
    nutricionista: n ? { id: n.id, nombre: n.nombre } : null,
    nombre: r.nombre ? r.nombre.split(' ')[0] : null,
    meet: r.meet_url || null,
    google_calendar: r.estado === 'confirmada' ? enlaceGoogleCalendar(eventoDe(r)) : null,
    ultimo_pago: ultimo?.estado ?? null,
    // Motivo real (status_detail) y n.º de operación del último intento: la pantalla de rechazo los muestra.
    ultimo_pago_detalle: ultimo?.detalle ?? null,
    ultimo_pago_id: ultimo?.mp_payment_id && /^\d+$/.test(ultimo.mp_payment_id) ? ultimo.mp_payment_id : null,
    whatsapp_equipo: contacto.whatsappNumber,
    forma_pago: r.forma_pago ?? 'completo',
    pasarela: r.pasarela ?? 'mercadopago',
    // Pago por transferencia: el código que el paciente manda con su comprobante y el equipo busca en el panel.
    ...(r.forma_pago === 'transferencia' ? { codigo: codigoReserva(r.pareja_id ?? r.id) } : {}),
    cobros: precio?.cobros ?? null,
    formas: formasDe(env, r.producto, r.duracion_meses, r.pasarela),
    forma_fija: !(pareja ?? [r]).every(soloApartada),
    ...extra,
  };
}

// La vista de una reserva: si es de una pareja, con las dos.
async function vistaDe(deps, env, r, ultimo = null) {
  const pareja = r.pareja_id ? await repo.reservasDePareja(deps.db, r.pareja_id) : null;
  return vista(r, deps, env, ultimo, pareja);
}

// En una pareja, el pago y el estado son de la reserva 1: con el token de la 2 se trabaja con la 1.
async function reservaDelPago(deps, token) {
  const r = await repo.reservaPorToken(deps.db, token);
  if (r?.pareja_id && r.id !== r.pareja_id) return repo.reservaPorId(deps.db, r.pareja_id);
  return r;
}

export async function handleHoras(request, env, deps) {
  if (request.method !== 'GET') return bad(405, 'Método no permitido');
  const q = new URL(request.url).searchParams;
  const desde = q.get('desde') || '';
  const modalidad = q.get('modalidad');
  const precio = cotizar(q.get('producto'), Number(q.get('duracion')));
  const filtro = q.get('nutricionista') || '';
  // Cuántos días mirar: 7 por defecto; el calendario pide las seis semanas (42 días) de una vez.
  const n = q.has('dias') ? Number(q.get('dias')) : 7;
  if (!FECHA.test(desde) || !MODALIDADES.has(modalidad) || !precio || !nutriValida(deps, filtro)
    || !Number.isInteger(n) || n < 1 || n > MAX_DIAS_CONSULTA) return bad(400, 'Parámetros inválidos');
  const bloque = esPareja(q.get('producto'));
  // Venta de parejas cerrada: solo reubicar un bloque ya pagado (r de su reserva pagada sin hora) ve las horas.
  if (bloque && !parejasAbiertas(env) && !(await pagadaSinHoraDe(deps, q.get('r'), q.get('producto')))) return bad(400, MSJ_PAREJAS_CERRADO);
  try {
    const ctx = await contexto(deps, desde, n);
    const dias = [];
    for (let i = 0; i < n; i++) {
      const fecha = sumarDias(desde, i);
      dias.push({ fecha, horas: bloque ? libresDeBloque(deps, ctx, { fecha, modalidad, filtro, minutosCadaUno: 60 })
        : libresDelDia(deps, ctx, { fecha, modalidad, filtro }) });
    }
    return json(200, { ok: true, dias, nutricionistas: deps.nutricionistas.map(datosPublicos) });
  } catch (e) {
    console.error('horas', e);
    return bad(503, 'No pudimos consultar la agenda. Intenta en un momento.');
  }
}

// Interruptor del pago mensual: apagado salvo que SUSCRIPCIONES_ABIERTAS sea exactamente "1".
export const suscripcionesAbiertas = (env) => env?.SUSCRIPCIONES_ABIERTAS === '1';

// Por qué una compra de esa duración no se puede pagar con un cobro cada mes (null si se puede).
// Una sola regla para /apartar, /pagar y `formas`.
function sinMensual(env, duracion, pasarela) {
  // Con Culqi, por ahora, solo el pago único (spec 2026-12-29-culqi-design, entrega 1).
  if (pasarela === 'culqi') return 'Este link es para un solo pago. Si prefieres pagar cada mes, escríbenos por WhatsApp.';
  if (!suscripcionesAbiertas(env)) return 'El pago mensual todavía no está disponible.';
  // El mes a mes se paga una sola vez: el cobro automático sin fin quedó fuera (Alejandro, 2026-11-06).
  if (Number(duracion) === 1) return 'El plan de 1 mes se paga una sola vez, sin cobro automático.';
  return null;
}

// Lo que cuesta la compra entera con cada forma de pago (en parejas, lo de los dos), para que el paso de
// datos y pago pregunte «¿Cómo quieres pagar?» (Alejandro, 22-dic-2026). `mensual` es null si esa compra
// no se puede pagar cada mes (1 mes, producto sin cobro mensual o pago mensual cerrado). null si el
// producto no se vende en /reservar/.
export function formasDe(env, producto, duracion, pasarela = 'mercadopago') {
  const completo = cotizar(producto, duracion, 'completo');
  if (!completo) return null;
  const m = sinMensual(env, duracion, pasarela) ? null : cotizar(producto, duracion, 'mensual');
  return {
    completo: { monto_centimos: completo.monto_centimos },
    mensual: m ? { monto_centimos: m.monto_centimos, cobros: m.cobros ?? null, precio_mes_centimos: m.precio_mes_centimos ?? null,
      precio_3m_centimos: m.precio_3m_centimos ?? null } : null,
  };
}

// Interruptor de la venta web del Plan Parejas: apagado salvo que PAREJAS_ABIERTAS sea exactamente "1". Apagado,
// /reservar/?plan=parejas muestra el plan con el botón de WhatsApp y el servidor no aparta ni cobra parejas nuevas;
// lo ya comprado (confirmar, reubicar, cancelar, links, panel) sigue igual.
export const parejasAbiertas = (env) => env?.PAREJAS_ABIERTAS === '1';
const MSJ_PAREJAS_CERRADO = 'El Plan Parejas todavía no se vende en la web. Escríbenos por WhatsApp y lo vemos contigo.';

async function pagadaSinHoraDe(deps, token, producto) {
  if (!token) return false;
  const r = await repo.reservaPorToken(deps.db, String(token));
  return Boolean(r?.pareja_id && r.estado === 'pagada_sin_hora' && r.producto === producto);
}

// Qué ofrece /reservar/ hoy (el navegador no ve las variables del servidor).
export function handleOpciones(request, env) {
  if (request.method !== 'GET') return bad(405, 'Método no permitido');
  return json(200, { ok: true, suscripciones: suscripcionesAbiertas(env), parejas: parejasAbiertas(env), ...(culqiAbierto(env) ? { culqi: true } : {}) });
}

export async function handleApartar(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const d = await readJson(request);
  const forma = d.forma === 'mensual' ? 'mensual' : 'completo';
  if (esPareja(d.producto) && !parejasAbiertas(env)) return bad(400, MSJ_PAREJAS_CERRADO);
  // Un link de Culqi trae su código: si no vale, se dice; nunca se pasa en silencio a Mercado Pago.
  let pasarela = 'mercadopago';
  if (d.k != null) {
    const link = await leerLinkPago(deps.db, d.k);
    if (!link) return bad(400, 'Este link no es válido. Pídenos uno nuevo por WhatsApp.', { motivo: 'link' });
    pasarela = link.pasarela;
    if (!culqiAbierto(env)) return bad(400, 'Este link no está disponible por ahora. Escríbenos por WhatsApp.', { motivo: 'link' });
  }
  const motivo = forma === 'mensual' ? sinMensual(env, d.duracion, pasarela) : null;
  if (motivo) return bad(400, motivo);
  const precio = cotizar(d.producto, Number(d.duracion), forma);
  if (!precio || !MODALIDADES.has(d.modalidad) || !INICIO.test(d.inicio || '') || !nutriValida(deps, d.nutricionista)) return bad(400, 'Datos inválidos');
  // Los bloques de pareja empiezan siempre en punto.
  if (precio.pareja && !d.inicio.endsWith(':00:00Z')) return bad(400, 'Datos inválidos');
  const ahora = deps.ahora();
  const fecha = fechaLima(new Date(d.inicio));
  try {
    // Si eligió otra hora en la misma visita, primero se suelta la anterior.
    if (typeof d.liberar === 'string' && d.liberar) {
      // Con un cobro de Culqi sin resolver, otra hora sería pagar dos veces.
      if (await cobroSinResolver(deps, await repo.reservaPorToken(deps.db, d.liberar))) return enCurso();
      await repo.liberarRetencion(deps.db, d.liberar, ahora);
    }
    const ctx = await contexto(deps, fecha, 1);
    if (precio.pareja) return await apartarPareja(request, env, deps, { d, precio, forma, pasarela, fecha, ctx, ahora });
    const hora = libresDelDia(deps, ctx, { fecha, modalidad: d.modalidad, filtro: d.nutricionista }).find((h) => h.inicio === d.inicio);
    if (!hora) return bad(409, MSJ_OCUPADA, { motivo: 'ocupada' });
    const token = randomToken();
    const idReserva = crypto.randomUUID();
    const res = await repo.crearRetencion(deps.db, {
      id: idReserva, token, producto: d.producto, duracion_meses: precio.duracion_meses, monto_centimos: precio.monto_centimos,
      peso_tope: precio.peso, nutricionista_id: hora.nutricionista_id, inicio_utc: hora.inicio, fecha_lima: fecha, modalidad: d.modalidad,
      ...topesDe(diaDe(ctx, fecha)), ahora, forma_pago: forma, pasarela,
      huella: await huellaDe(request, fechaLima(ahora)), maxRetenciones: MAX_RETENCIONES,
      // Versión del botón de la portada que vio (prueba A/B); cualquier otra cosa se descarta.
      variante: ['hero_a', 'hero_b'].includes(d.variante) ? d.variante.slice(-1) : null,
    });
    if (!res.ok && res.motivo === 'limite') {
      return bad(429, 'Ya tienes horas apartadas. Termina tu pago o espera unos minutos.', { motivo: 'limite' });
    }
    if (!res.ok) return bad(409, res.motivo === 'tope' ? MSJ_TOPE : MSJ_OCUPADA, { motivo: res.motivo });
    await guardarOrigen(deps, d, [idReserva], ahora);
    deps.enSegundoPlano?.(repo.purgarNoPagadas(deps.db, ahora).catch((e) => console.error('purga', e)));
    const n = deps.nutricionistas.find((x) => x.id === hora.nutricionista_id);
    return json(200, {
      ok: true, token, retencion_hasta: res.retencion_hasta, titulo: precio.titulo, monto_centimos: precio.monto_centimos,
      requiere_dni: precio.requiereDni, inicio: hora.inicio, etiqueta: etiquetaLima(hora.inicio), modalidad: d.modalidad,
      nutricionista: { id: n.id, nombre: n.nombre },
      forma, precio_mes_centimos: precio.precio_mes_centimos ?? null, precio_3m_centimos: precio.precio_3m_centimos ?? null, cobros: precio.cobros ?? null,
      // La forma se elige al pagar (22-dic-2026): lo que cuesta cada una; recién apartada, todavía se puede cambiar.
      pasarela, formas: formasDe(env, d.producto, precio.duracion_meses, pasarela), forma_fija: false,
    });
  } catch (e) {
    console.error('apartar', e);
    return bad(503, 'No pudimos apartar la hora. Intenta en un momento.');
  }
}

// ¿Hay un cobro de Culqi en curso o sin respuesta? Mientras no se sepa, no se paga de otra forma. En pareja, lo guarda la 1.
async function cobroSinResolver(deps, r) {
  if (r?.pasarela !== 'culqi') return false;
  const filas = r.pareja_id ? await repo.reservasDePareja(deps.db, r.pareja_id) : [r];
  return filas.some((x) => x.cobro_en && !['confirmada', 'pagada_sin_hora', 'cancelada'].includes(x.estado));
}
// No se guardaron los datos: o el cobro empezó mientras tanto, o la hora venció.
const noGuardado = async (deps, r) => (await cobroSinResolver(deps, await repo.reservaPorId(deps.db, r.id)) ? enCurso() : bad(410, MSJ_VENCIDA, { motivo: 'vencida' }));

// Origen del enlace con el que llegó (rastreo, 2026-12-09). Inválido = vacío; nunca hace fallar la reserva.
async function guardarOrigen(deps, d, ids, ahora) {
  const origen = origenValido(d.origen);
  if (origen) await repo.guardarOrigenReserva(deps.db, ids, origen, horaOrigen(d.origen_en, ahora));
}

// Citas de cada persona de la pareja: 60 min (el bloque, 2 h). El de 30 min (bloque de 1 h) aún no se vende.
const MINUTOS_CADA_UNO_PAREJA = 60;

// Plan Parejas: aparta las dos citas seguidas del bloque, enteras o ninguna
// (repo.crearRetencionPareja). Cada fila guarda la mitad del monto; la
// respuesta lleva el token de la reserva 1 y el monto de la pareja.
async function apartarPareja(request, env, deps, { d, precio, forma, pasarela, fecha, ctx, ahora }) {
  const minutosCadaUno = MINUTOS_CADA_UNO_PAREJA;
  const hora = libresDeBloque(deps, ctx, { fecha, modalidad: d.modalidad, filtro: d.nutricionista, minutosCadaUno }).find((h) => h.inicio === d.inicio);
  if (!hora) return bad(409, MSJ_OCUPADA, { motivo: 'ocupada' });
  const id = crypto.randomUUID();
  const comun = {
    producto: d.producto, duracion_meses: precio.duracion_meses, monto_centimos: precio.por_persona_centimos, peso_tope: precio.peso,
    nutricionista_id: hora.nutricionista_id, fecha_lima: fecha, modalidad: d.modalidad, duracion_min: minutosCadaUno, forma_pago: forma, pasarela,
    variante: ['hero_a', 'hero_b'].includes(d.variante) ? d.variante.slice(-1) : null, pareja_id: id,
  };
  const a = { ...comun, id, token: randomToken(), inicio_utc: hora.inicio, pareja_orden: 1 };
  const b = { ...comun, id: crypto.randomUUID(), token: randomToken(), inicio_utc: inicioSegunda(hora.inicio, minutosCadaUno), pareja_orden: 2 };
  const res = await repo.crearRetencionPareja(deps.db, {
    a, b, minutosBloque: 2 * minutosCadaUno, ahora, ...topesDe(diaDe(ctx, fecha)),
    huella: await huellaDe(request, fechaLima(ahora)), maxRetenciones: MAX_RETENCIONES,
  });
  if (!res.ok && res.motivo === 'limite') {
    return bad(429, 'Ya tienes horas apartadas. Termina tu pago o espera unos minutos.', { motivo: 'limite' });
  }
  if (!res.ok) return bad(409, res.motivo === 'tope' ? MSJ_TOPE : MSJ_OCUPADA, { motivo: res.motivo });
  await guardarOrigen(deps, d, [a.id, b.id], ahora);
  deps.enSegundoPlano?.(repo.purgarNoPagadas(deps.db, ahora).catch((e) => console.error('purga', e)));
  const n = deps.nutricionistas.find((x) => x.id === hora.nutricionista_id);
  return json(200, {
    ok: true, pareja: true, token: a.token, retencion_hasta: res.retencion_hasta, titulo: precio.titulo, monto_centimos: precio.monto_centimos,
    por_persona_centimos: precio.por_persona_centimos, requiere_dni: precio.requiereDni, inicio: a.inicio_utc, inicio_segunda: b.inicio_utc,
    etiqueta: etiquetaLima(a.inicio_utc), modalidad: d.modalidad, nutricionista: { id: n.id, nombre: n.nombre },
    forma, precio_mes_centimos: precio.precio_mes_centimos ?? null, precio_3m_centimos: precio.precio_3m_centimos ?? null, cobros: precio.cobros ?? null,
    pasarela, formas: formasDe(env, d.producto, precio.duracion_meses, pasarela), forma_fija: false,
  });
}

// Device ID del script de seguridad de Mercado Pago (MP_DEVICE_SESSION_ID): se pasa tal cual solo si parece uno.
const idDispositivo = (v) => (typeof v === 'string' && /^[A-Za-z0-9.:_-]{8,200}$/.test(v) ? v : null);

// ─── La forma de pago se elige al pagar (Alejandro, 22-dic-2026) ─────────────
// «¿Cómo quieres pagar?» pasó al paso de datos y pago: /pagar recibe `forma` y, mientras la reserva siga
// solo apartada, cambia la forma y el monto guardados (repo.fijarForma). Con el pago ya empezado («pagando»)
// la forma queda fija: una preferencia o una suscripción de Mercado Pago abierta con el monto anterior
// podría pagarse después (confirmar.mjs la marcaría `monto_invalido`). Sin `forma` (páginas en caché, que
// la mandaron al apartar) se cobra lo guardado, como siempre.

// La forma que piden /pagar y /transferencia: 'mensual' o 'completo'. Cualquier otra cosa es no pedir ninguna.
const formaPedida = (v) => (v === 'mensual' || v === 'completo' ? v : null);
// La forma guardada, para compararlas: la transferencia es el pago completo pagado de otra manera.
const formaGuardada = (r) => (r.forma_pago === 'mensual' ? 'mensual' : 'completo');
// Lo que guarda cada fila: en parejas, la mitad.
const montoPorFila = (precio) => (precio.pareja ? precio.por_persona_centimos : precio.monto_centimos);
const MSJ_FORMA_FIJA = 'Ya empezaste este pago. Para cambiar la forma de pago, vuelve a elegir tu hora.';
const formaFija = () => bad(409, MSJ_FORMA_FIJA, { motivo: 'forma_fija' });
// filas: la reserva, o las dos de la pareja. Basta con que una ya esté «pagando» y sin vencer.
const pagoEmpezado = (filas, ahora) => filas.some((x) => x?.estado === 'pagando' && Date.parse(x.retencion_hasta) >= ahora.getTime());
const filasDe = async (deps, r) => (r.pareja_id ? repo.reservasDePareja(deps.db, r.pareja_id) : [await repo.reservaPorId(deps.db, r.id)]);

// Si esa compra no se puede pagar con la forma pedida, el mismo 400 que daría /apartar; null si se puede.
function rechazoDeForma(env, r, forma) {
  const motivo = forma === 'mensual' ? sinMensual(env, r.duracion_meses, r.pasarela) : null;
  if (motivo) return bad(400, motivo);
  return cotizar(r.producto, r.duracion_meses, forma) ? null : bad(400, 'Datos inválidos');
}

// fijarForma no cambió nada: o el pago ya empezó (otro intento llegó antes) o la retención venció.
async function rechazoSinFijar(deps, r, ahora) {
  return pagoEmpezado(await filasDe(deps, r), ahora) ? formaFija() : bad(410, MSJ_VENCIDA, { motivo: 'vencida' });
}

export async function handlePagar(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const d = await readJson(request);
  const r = await repo.reservaPorToken(deps.db, String(d.token || ''));
  if (!r) return bad(404, 'No encontramos tu reserva. Vuelve a elegir tu hora.');
  if (esPareja(r.producto) && !parejasAbiertas(env)) return bad(400, MSJ_PAREJAS_CERRADO);
  if (await cobroSinResolver(deps, r)) return enCurso();
  if (r.pareja_id) return pagarPareja(env, deps, d, r);
  const forma = formaPedida(d.forma) ?? formaGuardada(r);
  const cambia = forma !== formaGuardada(r);
  if (cambia) {
    const rechazo = rechazoDeForma(env, r, forma);
    if (rechazo) return rechazo;
    if (pagoEmpezado([r], deps.ahora())) return formaFija();
  }
  const precio = cotizar(r.producto, r.duracion_meses, forma);
  const v = validarDatos(d, hoyEnLima(deps.ahora()));
  if (!v.ok) return bad(400, v.error);
  const { cliente, pagador, paraMi } = v;
  if (forma === 'mensual' && d.acepto_suscripcion !== true) return bad(400, MSJ_ACEPTA_COBROS);
  // Una penalidad pendiente bloquea al paciente y también a quien paga (es quien asume los cobros).
  const bloqueo = await bloqueoPorDeuda(deps, env, [cliente.dni, pagador.documento]);
  if (bloqueo) return bloqueo;

  const ahora = deps.ahora();
  if (cambia && !(await repo.fijarForma(deps.db, { ids: [r.id], forma, montoCentimos: montoPorFila(precio), ahora }))) {
    return rechazoSinFijar(deps, r, ahora);
  }
  const res = await repo.guardarDatosYPagar(deps.db, {
    reserva: r, cliente, pagador, paraMi,
    condicionesVersion: CONDICIONES_VERSION, novedades: d.novedades === true, ahora,
  });
  if (!res.ok) return noGuardado(deps, r);
  // Ya «pagando», la forma no cambia más: se cobra lo que quedó guardado. Si otro intento a la vez dejó
  // la otra forma, este no abre nada en Mercado Pago.
  const actual = await repo.reservaPorId(deps.db, r.id);
  if (formaGuardada(actual) !== forma) return formaFija();
  try {
    if (forma === 'mensual') {
      return await iniciarMensual(env, deps, { reserva: r, pagador, titulo: precio.titulo, cobros: precio.cobros, ahora,
        fila: { cuota_centimos: actual.monto_centimos, precio_mes_centimos: precio.precio_mes_centimos, precio_3m_centimos: precio.precio_3m_centimos } });
    }
    return await abrirPreferencia(env, deps, { reserva: r, titulo: precio.titulo, montoCentimos: actual.monto_centimos, pagador,
      dispositivo: d.dispositivo, retencionHasta: res.retencion_hasta, ahora });
  } catch (e) {
    console.error('pagar', e);
    return bad(503, 'No pudimos abrir Mercado Pago. Intenta de nuevo.');
  }
}

// Pago por transferencia (Alejandro, 21-dic-2026): las mismas validaciones y la misma ficha que el pago con
// Mercado Pago, pero sin Mercado Pago: la reserva queda «pagando» con forma_pago 'transferencia' y la hora
// guardada 2 horas (RETENCION_TRANSFERENCIA_MIN) mientras llega el comprobante por WhatsApp. El equipo la
// confirma en el panel (confirmarTransferencia) o la libera; si nadie hace nada, vence como cualquier retención.
// Solo el pago completo: el cobro mensual es solo con tarjeta. Con `forma: 'completo'` (22-dic-2026, la forma
// se elige al pagar), una reserva que quedó apartada como mensual pasa a pago completo y sigue; con el pago
// mensual ya empezado, no. Pedir `forma: 'mensual'` aquí se rechaza siempre.
const MSJ_TRANSF_MENSUAL = 'El pago mensual es solo con tarjeta. Para transferir, elige pagar todo ahora.';

// Deja en pago completo la reserva apartada como mensual (filas: ella, o las dos de la pareja). Devuelve el
// rechazo si no se pudo (el pago mensual ya empezó, o la retención venció), o null.
async function pasarACompleto(deps, filas, ahora) {
  const precio = cotizar(filas[0].producto, filas[0].duracion_meses, 'completo');
  if (!precio) return bad(400, 'Datos inválidos');
  if (await repo.fijarForma(deps.db, { ids: filas.map((x) => x.id), forma: 'completo', montoCentimos: montoPorFila(precio), ahora })) return null;
  const actuales = await filasDe(deps, filas[0]);
  if (!pagoEmpezado(actuales, ahora)) return bad(410, MSJ_VENCIDA, { motivo: 'vencida' });
  return actuales.some((x) => x.forma_pago === 'mensual') ? bad(400, MSJ_TRANSF_MENSUAL, { motivo: 'mensual' }) : null;
}
export async function handleTransferencia(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const d = await readJson(request);
  const r = await repo.reservaPorToken(deps.db, String(d.token || ''));
  if (!r) return bad(404, 'No encontramos tu reserva. Vuelve a elegir tu hora.');
  if (esPareja(r.producto) && !parejasAbiertas(env)) return bad(400, MSJ_PAREJAS_CERRADO);
  if (await cobroSinResolver(deps, r)) return enCurso();
  const aCompleto = r.forma_pago === 'mensual' && d.forma === 'completo' && r.estado === 'apartada';
  if ((r.forma_pago === 'mensual' && !aCompleto) || d.forma === 'mensual') return bad(400, MSJ_TRANSF_MENSUAL, { motivo: 'mensual' });
  if (r.pareja_id) return transferenciaPareja(env, deps, d, r, aCompleto);
  const v = validarDatos(d, hoyEnLima(deps.ahora()));
  if (!v.ok) return bad(400, v.error);
  const { cliente, pagador, paraMi } = v;
  const bloqueo = await bloqueoPorDeuda(deps, env, [cliente.dni, pagador.documento]);
  if (bloqueo) return bloqueo;
  const ahora = deps.ahora();
  const rechazo = aCompleto ? await pasarACompleto(deps, [r], ahora) : null;
  if (rechazo) return rechazo;
  const res = await repo.guardarDatosYPagar(deps.db, {
    reserva: r, cliente, pagador, paraMi, transferencia: true,
    condicionesVersion: CONDICIONES_VERSION, novedades: d.novedades === true, ahora,
  });
  if (!res.ok) return noGuardado(deps, r);
  return json(200, await vistaDe(deps, env, await repo.reservaPorId(deps.db, r.id)));
}

// Plan Parejas por transferencia: los datos de los dos, como pagarPareja, y el monto de los dos.
async function transferenciaPareja(env, deps, d, r, aCompleto) {
  const v = validarDatosPareja(d, hoyEnLima(deps.ahora()));
  if (!v.ok) return bad(400, v.error, v.campo ? { campo: v.campo } : {});
  const { pacientes, pagador, quienPaga } = v;
  const [a, b] = await repo.reservasDePareja(deps.db, r.pareja_id);
  if (!a || !b || a.pareja_orden !== 1 || b.pareja_orden !== 2) return bad(404, 'No encontramos tu reserva. Vuelve a elegir tu hora.');
  const bloqueo = await bloqueoPorDeuda(deps, env, [pacientes[0].dni, pacientes[1].dni, pagador.documento]);
  if (bloqueo) return bloqueo;
  const ahora = deps.ahora();
  const rechazo = aCompleto ? await pasarACompleto(deps, [a, b], ahora) : null;
  if (rechazo) return rechazo;
  const guardado = await repo.guardarDatosPareja(deps.db, { a, b, pacientes, pagador, quienPaga, transferencia: true,
    condicionesVersion: CONDICIONES_VERSION, novedades: d.novedades === true, ahora });
  if (!guardado) return noGuardado(deps, a);
  return json(200, await vistaDe(deps, env, await repo.reservaPorId(deps.db, a.id)));
}

const MSJ_ACEPTA_COBROS = 'Para continuar, acepta los cobros mensuales automáticos.';
const MSJ_VENCIDA = 'Se venció el tiempo para pagar. Elige tu hora de nuevo.';

// Una penalidad pendiente en cualquiera de los documentos bloquea la compra: 409 y el aviso al deudor.
async function bloqueoPorDeuda(deps, env, documentos) {
  for (const doc of [...new Set(documentos)]) {
    const deuda = await sus.deudaPorDni(deps.db, doc);
    if (deuda) {
      await avisarPenalidadPendiente(deps, env, deuda);
      return bad(409, MSJ_DEUDA, { motivo: 'penalidad' });
    }
  }
  return null;
}

const nombreDe = (g) => [g.nombres, g.apellido_paterno, g.apellido_materno].filter(Boolean).join(' ');

// Pago mensual: la suscripción (recibos, «Cancelar mi plan», penalidad) es de quien paga y apunta a
// `reserva` (en parejas, la reserva 1). fila: cuota y precios de referencia (y personas, en parejas).
async function iniciarMensual(env, deps, { reserva: r, pagador, titulo, cobros, fila, ahora }) {
  const nombrePagador = nombreDe(pagador);
  const existente = await sus.porReserva(deps.db, r.id);
  const id = existente?.id ?? crypto.randomUUID();
  if (existente) {
    if (existente.estado !== 'pendiente') {
      return bad(409, 'Tu pago mensual ya está registrado. Escríbenos por WhatsApp si necesitas ayuda.', { motivo: 'suscripcion_existente' });
    }
    // Ya autorizó en Mercado Pago y falta el primer cobro: un plan nuevo dejaría dos suscripciones cobrando.
    if (existente.mp_preapproval_id || existente.mp_plan_id) {
      let pre;
      try {
        // Sin preapproval guardado todavía, puede haber autorizado en el plan sin que lo sepamos: se busca por el plan.
        pre = existente.mp_preapproval_id
          ? await deps.mp.obtenerSuscripcion(existente.mp_preapproval_id)
          : await deps.mp.buscarSuscripcionDePlan(existente.mp_plan_id);
      } catch (e) {
        console.error('pagar/revisar suscripción', e);
        return bad(503, 'No pudimos revisar tu pago. Intenta en unos minutos.');
      }
      if (pre?.status === 'authorized') {
        return bad(409, 'Ya autorizaste tu pago mensual. Estamos esperando el primer cobro de Mercado Pago; te llega un correo cuando se confirme.', { motivo: 'esperando_cobro' });
      }
    }
    await sus.actualizarContacto(deps.db, id, { nombre: nombrePagador, email: pagador.email, dni: pagador.documento, whatsapp: pagador.whatsapp, ahora });
  } else {
    await sus.crear(deps.db, { id, token: randomToken(), reserva_id: r.id, nombre: nombrePagador, email: pagador.email, dni: pagador.documento,
      whatsapp: pagador.whatsapp, producto: r.producto, duracion_meses: r.duracion_meses, ...fila, estado: 'pendiente',
      acepto_condiciones_version: CONDICIONES_VERSION, creado_en: ahora.toISOString() });
  }
  // Un plan por suscripción y sin correo: Mercado Pago exige que payer_email sea el de la cuenta que paga.
  // Cada reintento crea un plan distinto (key con el número de plan): lo que salga de uno anterior
  // se reconoce como de un plan reemplazado.
  const plan = await deps.mp.crearSuscripcion({ suscripcionId: id, titulo, cuotaCentimos: fila.cuota_centimos, cobros,
    urlRetorno: `${siteUrl(env)}/reservar/listo/?r=${r.token}`, numeroPlan: await sus.contarPlanes(deps.db, id) });
  await sus.guardarPlan(deps.db, id, plan.planId, ahora);
  // Reintento: solo con el plan ya guardado se cancela el preapproval anterior sin autorizar (guardarPlan
  // lo soltó) y, si el plan cambió, se desactiva el anterior. Si falla, sigue: el plan viejo queda en
  // suscripcion_planes y lo que salga de él se trata como anómalo.
  if (existente?.mp_preapproval_id) {
    try {
      await deps.mp.cancelarSuscripcion(existente.mp_preapproval_id);
    } catch (e) {
      console.error('cancelar suscripción anterior', e);
    }
  }
  if (existente?.mp_plan_id && existente.mp_plan_id !== plan.planId) {
    try {
      await deps.mp.desactivarPlan(existente.mp_plan_id);
    } catch (e) {
      console.error('desactivar plan anterior', e);
    }
  }
  return json(200, { ok: true, url: plan.init_point });
}

// Pago único (Checkout Pro) a nombre de `reserva` (en parejas, la reserva 1).
// Con Culqi no se crea nada todavía: se devuelve lo que necesita su ventana y cobra /cobrar-culqi.
const TOPE_YAPE_CULQI = 200000; // Yape en Culqi: hasta S/2000 por pago (su guía)
async function abrirPreferencia(env, deps, { reserva: r, titulo, montoCentimos, pagador, dispositivo, retencionHasta, ahora }) {
  if (r.pasarela === 'culqi') {
    if (!culqiAbierto(env)) return bad(503, 'El pago con este link no está disponible por ahora. Escríbenos por WhatsApp.');
    return json(200, { ok: true, culqi: { llave: env.CULQI_PUBLIC_KEY, monto_centimos: montoCentimos, titulo, email: pagador.email, nombres: pagador.nombres,
      apellidos: [pagador.apellido_paterno, pagador.apellido_materno].filter(Boolean).join(' '), yape: montoCentimos <= TOPE_YAPE_CULQI } });
  }
  const pref = await deps.mp.crearPreferencia({
    reservaId: r.id, titulo, montoCentimos, dispositivo: idDispositivo(dispositivo),
    pagador: pagadorMp({ nombres: pagador.nombres, apellidos: [pagador.apellido_paterno, pagador.apellido_materno].filter(Boolean).join(' '),
      email: pagador.email, tipoDocumento: pagador.tipo_documento, documento: pagador.documento, whatsapp: pagador.whatsapp }),
    venceEn: new Date(retencionHasta), ahora, urlRetorno: `${siteUrl(env)}/reservar/listo/?r=${r.token}`,
    urlNotificacion: `${siteUrl(env)}/api/reservas/webhook-mp`,
  });
  await repo.guardarPreferencia(deps.db, r.id, pref.id, ahora);
  return json(200, { ok: true, url: pref.init_point });
}

// Plan Parejas: datos de los dos pacientes (validarDatosPareja) y un solo pago, a nombre de la reserva 1:
// una preferencia por el total de la pareja o una suscripción con la cuota de los dos (personas = 2).
// Con `forma` distinta a la guardada, las dos filas cambian juntas (cada una con su mitad) o ninguna.
async function pagarPareja(env, deps, d, r) {
  const forma = formaPedida(d.forma) ?? formaGuardada(r);
  const cambia = forma !== formaGuardada(r);
  if (cambia) {
    const rechazo = rechazoDeForma(env, r, forma);
    if (rechazo) return rechazo;
    if (pagoEmpezado(await filasDe(deps, r), deps.ahora())) return formaFija();
  }
  const v = validarDatosPareja(d, hoyEnLima(deps.ahora()));
  if (!v.ok) return bad(400, v.error, v.campo ? { campo: v.campo } : {});
  const { pacientes, pagador, quienPaga } = v;
  if (forma === 'mensual' && d.acepto_suscripcion !== true) return bad(400, MSJ_ACEPTA_COBROS);
  const [a, b] = await repo.reservasDePareja(deps.db, r.pareja_id);
  if (!a || !b || a.pareja_orden !== 1 || b.pareja_orden !== 2) return bad(404, 'No encontramos tu reserva. Vuelve a elegir tu hora.');
  const precio = cotizar(a.producto, a.duracion_meses, forma);
  const bloqueo = await bloqueoPorDeuda(deps, env, [pacientes[0].dni, pacientes[1].dni, pagador.documento]);
  if (bloqueo) return bloqueo;

  const ahora = deps.ahora();
  if (cambia && !(await repo.fijarForma(deps.db, { ids: [a.id, b.id], forma, montoCentimos: montoPorFila(precio), ahora }))) {
    return rechazoSinFijar(deps, a, ahora);
  }
  const guardado = await repo.guardarDatosPareja(deps.db, { a, b, pacientes, pagador, quienPaga,
    condicionesVersion: CONDICIONES_VERSION, novedades: d.novedades === true, ahora });
  if (!guardado) return noGuardado(deps, a);
  // Ya «pagando», la forma no cambia más: se cobra lo que quedó guardado (ver handlePagar).
  const [a2, b2] = await repo.reservasDePareja(deps.db, a.id);
  if (formaGuardada(a2) !== forma || formaGuardada(b2) !== forma) return formaFija();
  try {
    if (forma === 'mensual') {
      const c = condicionesSuscripcion(a.producto, a.duracion_meses);
      return await iniciarMensual(env, deps, { reserva: a, pagador, titulo: precio.titulo, cobros: c.cobros, ahora,
        fila: { cuota_centimos: c.cuota_centimos, precio_mes_centimos: c.precio_mes_centimos, precio_3m_centimos: c.precio_3m_centimos, personas: 2 } });
    }
    return await abrirPreferencia(env, deps, { reserva: a, titulo: precio.titulo, montoCentimos: a2.monto_centimos + b2.monto_centimos, pagador,
      dispositivo: d.dispositivo, retencionHasta: a2.retencion_hasta, ahora });
  } catch (e) {
    console.error('pagar pareja', e);
    return bad(503, 'No pudimos abrir Mercado Pago. Intenta de nuevo.');
  }
}

export async function handleEstado(request, env, deps) {
  if (request.method !== 'GET') return bad(405, 'Método no permitido');
  const q = new URL(request.url).searchParams;
  let r = await reservaDelPago(deps, q.get('r') || '');
  if (!r) return bad(404, 'No encontramos tu reserva.');
  const paymentId = q.get('payment_id');
  if (paymentId && /^\d+$/.test(paymentId) && !['confirmada', 'pagada_sin_hora'].includes(r.estado)) {
    try {
      await procesarPago(deps, env, paymentId, { reservaId: r.id });
      r = await repo.reservaPorToken(deps.db, r.token);
    } catch (e) {
      console.error('estado/procesarPago', e);
    }
  }
  // Culqi no respondió al cobrar: la página de espera pide buscar el cobro.
  if (r.cobro_en && q.get('sync') === '1' && !['confirmada', 'pagada_sin_hora'].includes(r.estado)) {
    try {
      await revisarCobro(deps, env, r);
      r = await repo.reservaPorToken(deps.db, r.token);
    } catch (e) {
      console.error('estado/culqi', e);
    }
  }
  // Pago mensual: el regreso del plan puede no traer preapproval_id, así que la página también pide
  // sincronizar con sync=1 (en el primer sondeo y cada 5) y se busca por el plan. Con el preapproval
  // autorizado la reserva se confirma sin esperar el primer cobro (spec 2026-12-16): si el regreso lo
  // trae, se mira directo (la búsqueda por plan puede tardar en verlo).
  if (r.forma_pago === 'mensual' && !['confirmada', 'pagada_sin_hora'].includes(r.estado) && (q.get('preapproval_id') || q.get('sync') === '1')) {
    try {
      const pre = q.get('preapproval_id') ?? '';
      const s = PREAPPROVAL.test(pre) ? await sus.porReserva(deps.db, r.id) : null;
      if (s) {
        try {
          await procesarPreapproval(deps, env, pre, { soloDe: s.id });
        } catch (e) {
          console.error('estado/preapproval', e);
        }
        r = await repo.reservaPorToken(deps.db, r.token);
      }
      if (!['confirmada', 'pagada_sin_hora'].includes(r.estado)) {
        await sincronizarDeReserva(deps, env, r.id);
        r = await repo.reservaPorToken(deps.db, r.token);
      }
    } catch (e) {
      console.error('estado/suscripción', e);
    }
  }
  return json(200, await vistaDe(deps, env, r, await repo.ultimoPago(deps.db, r.id)));
}

// Mercado Pago puede avisar un cobro un segundo antes de aprobarlo y no volver a avisar cuando se
// aprueba (caso Nico, 12-nov-2026; antes, Josué). Si el aviso encuentra el pago sin resolver, la web
// vuelve a revisarlo una vez, en segundo plano (waitUntil da ~30 s tras responder). Procesar es
// idempotente: si en el intermedio llegó otro aviso, la segunda revisión no cuenta dos veces.
const PAGO_SIN_RESOLVER = new Set(['pending', 'in_process', 'authorized']);
export const ESPERA_REVISION_MS = 15000;
function revisarDespues(deps, revisar) {
  if (!deps.enSegundoPlano) return;
  const esperar = deps.esperar ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  deps.enSegundoPlano(esperar(ESPERA_REVISION_MS).then(revisar).catch((e) => console.error('revisión diferida del aviso', e)));
}

// Aviso `payment`: penalidad, pago de una reserva o cobro de suscripción. Devuelve el pago consultado.
async function procesarAvisoPago(deps, env, dataId) {
  const pago = await deps.mp.obtenerPago(dataId);
  if (String(pago?.external_reference ?? '').startsWith('pen-')) await procesarPagoPenalidad(deps, env, pago);
  else {
    const r = await procesarPago(deps, env, dataId, { pago });
    // Un cobro de suscripción llega como `payment` y no trae una reserva en su referencia: si el pago
    // dice de qué preapproval es, se revisan los cobros de esa suscripción (el aviso del cobro
    // pudo llegar antes, cuando todavía no tenía payment.id).
    const pre = r?.estado === 'desconocido' ? (pago?.metadata?.preapproval_id ?? pago?.point_of_interaction?.transaction_data?.subscription_id) : null;
    if (pre) await sincronizarPreapproval(deps, env, String(pre));
  }
  return pago;
}

export async function handleWebhookMp(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const q = new URL(request.url).searchParams;
  const cuerpo = await readJson(request);
  const TIPOS = { payment: 'payment', subscription_preapproval: 'preapproval', preapproval: 'preapproval',
    subscription_authorized_payment: 'cobro', authorized_payment: 'cobro' };
  const tipo = TIPOS[q.get('type') || q.get('topic') || cuerpo.type];
  const dataId = String(q.get('data.id') || q.get('id') || cuerpo?.data?.id || '');
  if (!tipo || !dataId) return json(200, { ok: true, ignorado: true });
  if (!env.MP_WEBHOOK_SECRET) {
    console.error('Falta MP_WEBHOOK_SECRET');
    return bad(503, 'Webhook sin configurar');
  }
  const valida = await firmaValida({ xSignature: request.headers.get('x-signature'), xRequestId: request.headers.get('x-request-id'),
    dataId, secreto: env.MP_WEBHOOK_SECRET });
  if (!valida) return bad(401, 'Firma inválida');
  try {
    if (tipo === 'preapproval') await procesarPreapproval(deps, env, dataId);
    else if (tipo === 'cobro') {
      const r = await procesarCobro(deps, env, dataId);
      if (PAGO_SIN_RESOLVER.has(r?.estado)) revisarDespues(deps, () => procesarCobro(deps, env, dataId));
    } else {
      const pago = await procesarAvisoPago(deps, env, dataId);
      if (PAGO_SIN_RESOLVER.has(pago?.status)) revisarDespues(deps, () => procesarAvisoPago(deps, env, dataId));
    }
    return json(200, { ok: true });
  } catch (e) {
    console.error('webhook', e);
    return bad(500, 'Error procesando el aviso'); // Mercado Pago reintenta
  }
}

export async function handleIcs(request, env, deps) {
  const r = await repo.reservaPorToken(deps.db, new URL(request.url).searchParams.get('r') || '');
  if (!r || r.estado !== 'confirmada') return bad(404, 'No encontramos tu reserva.');
  const texto = icsDeReserva({ uid: r.id, ...eventoDe(r), ahora: deps.ahora() });
  return new Response(texto, { status: 200, headers: { 'Content-Type': 'text/calendar; charset=utf-8',
    'Content-Disposition': 'attachment; filename="sesion-ajl.ics"', 'Cache-Control': 'no-store' } });
}

export async function handleReubicar(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const d = await readJson(request);
  const r = await reservaDelPago(deps, String(d.token || ''));
  if (!r) return bad(404, 'No encontramos tu reserva.');
  if (r.estado !== 'pagada_sin_hora') return bad(409, 'Esta reserva ya tiene hora.', { motivo: 'estado' });
  if (!MODALIDADES.has(d.modalidad) || !INICIO.test(d.inicio || '') || !nutriValida(deps, d.nutricionista)) return bad(400, 'Datos inválidos');
  const fecha = fechaLima(new Date(d.inicio));
  if (r.pareja_id) return reubicarBloque(env, deps, r, d, fecha);
  try {
    const ctx = await contexto(deps, fecha, 1);
    const hora = libresDelDia(deps, ctx, { fecha, modalidad: d.modalidad, filtro: d.nutricionista,
      duracionMin: r.duracion_min ?? 60 }).find((h) => h.inicio === d.inicio);
    if (!hora) return bad(409, MSJ_OCUPADA, { motivo: 'ocupada' });
    const res = await repo.reubicar(deps.db, { id: r.id, nutricionista_id: hora.nutricionista_id, inicio_utc: hora.inicio, fecha_lima: fecha,
      modalidad: d.modalidad, ...topesDe(diaDe(ctx, fecha)), ahora: deps.ahora() });
    if (!res.ok) return bad(409, res.motivo === 'tope' ? MSJ_TOPE : MSJ_OCUPADA, { motivo: res.motivo });
    const actual = await repo.reservaPorToken(deps.db, r.token);
    await finalizarConfirmacion(deps, env, actual);
    return json(200, vista(await repo.reservaPorToken(deps.db, r.token), deps, env));
  } catch (e) {
    console.error('reubicar', e);
    return bad(503, 'No pudimos guardar tu nueva hora. Intenta en un momento.');
  }
}

// Plan Parejas: pagó y perdió el bloque; elige otro entero (una hora de libresDeBloque, siempre en
// punto). Las dos citas se confirman juntas y se avisa como al confirmar el pago.
async function reubicarBloque(env, deps, a, d, fecha) {
  try {
    const ctx = await contexto(deps, fecha, 1);
    const hora = libresDeBloque(deps, ctx, { fecha, modalidad: d.modalidad, filtro: d.nutricionista, minutosCadaUno: a.duracion_min ?? MINUTOS_CADA_UNO_PAREJA })
      .find((h) => h.inicio === d.inicio);
    if (!hora) return bad(409, MSJ_OCUPADA, { motivo: 'ocupada' });
    const res = await repo.reubicarPareja(deps.db, { aId: a.id, inicio: hora.inicio, nutricionista_id: hora.nutricionista_id,
      modalidad: d.modalidad, ...topesDe(diaDe(ctx, fecha)), ahora: deps.ahora() });
    if (res !== 'ok') return bad(409, res === 'tope' ? MSJ_TOPE : MSJ_OCUPADA, { motivo: res });
    const [ca, cb] = await repo.reservasDePareja(deps.db, a.id);
    // Ya están confirmadas las dos: si falla el aviso, se alerta al equipo y se responde ok (como confirmarPagoPareja).
    try {
      await finalizarPareja(deps, env, ca, cb);
    } catch (e) {
      console.error('finalizarPareja (reubicar)', e);
      await alertaEquipo(deps, env, 'Reserva confirmada sin aviso',
        `Reservas ${ca.id} y ${cb.id} (pareja) quedaron confirmadas en su nueva hora pero falló el aviso: ${e.message}. Revisa el calendario y escríbeles a los pacientes.`);
    }
    return json(200, await vistaDe(deps, env, await repo.reservaPorId(deps.db, a.id)));
  } catch (e) {
    console.error('reubicar pareja', e);
    return bad(503, 'No pudimos guardar tu nueva hora. Intenta en un momento.');
  }
}

// Comparación de tokens en tiempo constante.
export async function mismoToken(a, b) {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
  const u = new Uint8Array(x);
  const w = new Uint8Array(y);
  let dif = 0;
  for (let i = 0; i < u.length; i++) dif |= u[i] ^ w[i];
  return dif === 0;
}

export async function handleResumenDiario(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  if (!env.RESUMEN_TOKEN) return bad(503, 'Resumen sin configurar');
  if (!(await mismoToken(request.headers.get('Authorization') || '', `Bearer ${env.RESUMEN_TOKEN}`))) return bad(401, 'No autorizado');
  const ahora = deps.ahora();
  const fecha = fechaLima(ahora);
  // Desde el último envío; como máximo 30 días atrás (después se borran los datos).
  const tope = new Date(ahora.getTime() - 30 * 86400000).toISOString();
  const ultimo = await repo.ultimoResumen(deps.db);
  const desde = ultimo && ultimo > tope ? ultimo : tope;
  const filas = await repo.noPagadasEntre(deps.db, desde, ahora.toISOString());
  const unicas = [...new Map(filas.map((f) => [f.email, f])).values()];
  if (!unicas.length) return json(200, { ok: true, enviados: 0 });
  if (!(await repo.marcarResumen(deps.db, fecha, ahora))) return json(200, { ok: true, enviados: 0, repetido: true });
  const personas = unicas.map((f) => ({
    nombre: f.nombre, whatsapp: f.whatsapp, titulo: cotizar(f.producto, f.duracion_meses)?.titulo ?? f.producto,
    etiqueta: etiquetaLima(f.inicio_utc), modalidad: f.modalidad,
    nutricionista: deps.nutricionistas.find((x) => x.id === f.nutricionista_id)?.nombre ?? 'el equipo',
  }));
  const enviado = await deps.sendEmail({
    from: env.NEWSLETTER_FROM || 'AJL Nutrición <hola@ajlnutricion.com>', to: env.NOTIFICATION_EMAIL,
    ...correoResumenNoPagadas({ fecha, personas }),
  });
  if (!enviado) {
    await repo.desmarcarResumen(deps.db, fecha);
    return bad(503, 'No se pudo enviar el resumen');
  }
  return json(200, { ok: true, enviados: personas.length });
}

// Lo llamaba el cron cada 10 min; desde el 21-oct-2026 nadie lo llama (workers/resumen-cron).
// Queda para correrlo a mano. Mismo token que el resumen.
export async function handleSincronizarCalendario(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  if (!env.RESUMEN_TOKEN) return bad(503, 'Sincronización sin configurar');
  if (!(await mismoToken(request.headers.get('Authorization') || '', `Bearer ${env.RESUMEN_TOKEN}`))) return bad(401, 'No autorizado');
  let res;
  try {
    res = await sincronizarCalendario(deps);
  } catch (e) {
    console.error('sincronizar-calendario', e);
    return bad(503, 'No se pudo leer el calendario');
  }
  await alertarFallidos(deps, env, res.fallidos);
  return json(200, { ok: true, ...res });
}

// Lo que revisa la salud de la agenda: lo mismo que la página de reservas (Google, reservas
// y configuración de D1) y la disponibilidad de los próximos 7 días, para que una semana
// tipo a medias (un día sin horario del consultorio) avise aunque hoy esté bien.
export const DIAS_SALUD = 7;
export async function probarAgenda(deps) {
  const hoy = fechaLima(deps.ahora());
  const ctx = await contexto(deps, hoy, DIAS_SALUD);
  for (let i = 0; i < DIAS_SALUD; i++) diaDe(ctx, sumarDias(hoy, i));
}

// Lo llama el cron cada 15 min (workers/resumen-cron): prueba lo mismo que la página de
// reservas (Google + D1) y avisa si la agenda se cae. Mismo token que el resumen.
export async function handleSaludAgenda(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  if (!env.RESUMEN_TOKEN) return bad(503, 'Revisión sin configurar');
  if (!(await mismoToken(request.headers.get('Authorization') || '', `Bearer ${env.RESUMEN_TOKEN}`))) return bad(401, 'No autorizado');
  const r = await revisarAgenda(deps, env, () => probarAgenda(deps), { esperar: deps.esperar });
  // Ya revisada la agenda (y mandado el aviso, si tocaba): los avisos pendientes de la
  // pestaña «Disponibilidad», en segundo plano. Es lo único programado que los reintenta;
  // no cambia ni demora esta respuesta y nunca la hace fallar.
  programarAvisos(deps);
  // Y los cobros de Culqi que quedaron sin respuesta, también sin demorar ni hacer fallar esto.
  deps.enSegundoPlano?.(revisarCobrosPendientes(deps, env).catch((e) => console.error('cobros de Culqi pendientes', e)));
  // 200 aunque la agenda esté caída: el aviso ya salió por correo; el cron solo marca error si esto no responde.
  return json(200, r);
}
