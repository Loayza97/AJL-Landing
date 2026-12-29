// Qué pasa cuando Mercado Pago dice que hubo un pago. Lo llaman el webhook y,
// como respaldo, la página de regreso del paciente: los dos pueden llegar a la
// vez, así que todo es idempotente y solo el que confirma en la base crea el
// evento y manda los correos.
import * as repo from './repo.mjs';
import { horasLibres } from './disponibilidad.mjs';
import { resolverDia } from './config-disponibilidad.mjs';
import { cargarConfig } from './repo-disponibilidad.mjs';
import { cotizar } from './catalogo.mjs';
import { nombrePasarela } from '../../src/data/pasarelas.js';
import { etiquetaLima, finDeReserva, inicioUtc, sumarDias } from './tiempo.mjs';
import { correoConfirmacion, correoEquipoConfirmada, correoSinHora, correoEquipoAlerta, correoCompraPareja } from './correos.mjs';
import { siteUrl } from '../http.mjs';
import { contacto } from '../../src/data/contacto.js';
import { eventoEquipo } from './evento-equipo.mjs';
import { avisarEquipo } from './aviso-equipo.mjs';
import { borrarEventoCancelado } from './editar.mjs';
import * as sus from '../suscripciones/repo.mjs';
// Ciclo de módulos a propósito (procesar.mjs importa este): urlCancelar solo se usa al correr, nunca al cargar.
import { urlCancelar } from '../suscripciones/procesar.mjs';

const remitente = (env) => env.NEWSLETTER_FROM || 'AJL Nutrición <hola@ajlnutricion.com>';

export async function alertaEquipo(deps, env, asunto, detalle) {
  return deps.sendEmail({ from: remitente(env), to: env.NOTIFICATION_EMAIL, ...correoEquipoAlerta({ asunto, detalle }) });
}

async function sinHora(deps, env, r) {
  const res = await repo.marcarSinHora(deps.db, r.id, deps.ahora());
  if (res.meta.changes !== 1) return { estado: 'pagada_sin_hora' };
  const urlReubicar = `${siteUrl(env)}/reservar/reubicar/?r=${r.token}`;
  await Promise.all([
    deps.sendEmail({ from: remitente(env), to: r.email, ...correoSinHora({ nombre: r.nombre, urlReubicar }) }),
    alertaEquipo(deps, env, 'Pago sin hora', `${r.nombre} (${r.whatsapp}) pagó pero su hora se ocupó. Se le pidió elegir otra: ${urlReubicar}`),
  ]);
  return { estado: 'pagada_sin_hora' };
}

// El evento de Google de una reserva, con el paciente invitado. Si Google falla, queda marcada
// «calendario pendiente» y el correo al equipo lo dice.
async function crearEventoDe(deps, r, nutricionista) {
  let meet = null;
  let pendiente = false;
  try {
    const ev = await deps.google.crearEvento({
      reservaId: r.id,
      ...eventoEquipo(r, nutricionista),
      inicioUtc: r.inicio_utc,
      finUtc: finDeReserva(r),
      modalidad: r.modalidad,
      direccion: contacto.direccion,
      invitado: { email: r.email, nombre: r.nombre },
    });
    meet = ev.meet;
    await repo.guardarEvento(deps.db, r.id, ev.id, meet, deps.ahora());
  } catch (e) {
    console.error('crearEvento', e);
    pendiente = true;
    await repo.marcarCalendarioPendiente(deps.db, r.id, deps.ahora());
  }
  return { meet, pendiente };
}

// Pago mensual confirmado al autorizar, con el primer cobro todavía por llegar: el correo al equipo lo dice.
async function sinPrimerCobro(deps, r) {
  if ((r.forma_pago ?? 'completo') !== 'mensual') return false;
  const s = await sus.porReserva(deps.db, r.id);
  return Boolean(s) && s.cobros_aprobados === 0;
}

export async function finalizarConfirmacion(deps, env, r) {
  const nutricionista = deps.nutricionistas.find((n) => n.id === r.nutricionista_id);
  const precio = cotizar(r.producto, r.duracion_meses, r.forma_pago ?? 'completo');
  const titulo = precio ? precio.titulo : r.producto;
  const etiqueta = etiquetaLima(r.inicio_utc);
  const { meet, pendiente } = await crearEventoDe(deps, r, nutricionista);
  // Si pagó otra persona (un familiar), también recibe la confirmación, salvo que sea el mismo correo.
  const otroPagador = r.paciente_es_pagador === 0 && r.pagador_nombres;
  const destinos = [r.email, ...(r.pagador_email && r.pagador_email !== r.email ? [r.pagador_email] : [])];
  const confirmacion = correoConfirmacion({ nombre: r.nombre, titulo, etiqueta, modalidad: r.modalidad, direccion: contacto.direccion, meet,
    nutricionista: nutricionista.nombre, urlIcs: `${siteUrl(env)}/api/reservas/ics?r=${r.token}` });
  const porCobrar = await sinPrimerCobro(deps, r);
  await Promise.all([
    ...destinos.map((to) => deps.sendEmail({ from: remitente(env), to, ...confirmacion })),
    deps.sendEmail({
      from: remitente(env), to: env.NOTIFICATION_EMAIL,
      ...correoEquipoConfirmada({ nombre: r.nombre, whatsapp: r.whatsapp, email: r.email, dni: r.dni,
        tipo_documento: r.tipo_documento, fecha_nacimiento: r.fecha_nacimiento, titulo, etiqueta,
        modalidad: r.modalidad, nutricionista: nutricionista.nombre, monto: r.monto_centimos / 100,
        calendarioPendiente: pendiente, novedades: Boolean(r.novedades_optin), porCobrar,
        pagador: otroPagador ? { nombre: [r.pagador_nombres, r.pagador_apellido_paterno, r.pagador_apellido_materno].filter(Boolean).join(' '),
          whatsapp: r.pagador_whatsapp, email: r.pagador_email, tipo_documento: r.pagador_tipo_documento, documento: r.pagador_documento } : null }),
    }),
    avisarEquipo(deps, env, { tipo: 'nueva', r }),
  ]);
}

// Lo que pasa con un pago ya leído de Mercado Pago y su reserva. Lo usan el pago único
// (procesarPago) y el primer cobro de una suscripción (suscripciones/procesar.mjs).
export async function confirmarConPago(deps, env, reserva, pago) {
  const r = reserva;
  const montoPagado = Math.round(Number(pago.transaction_amount) * 100);
  // Lo que queda tras la comisión de Mercado Pago; un pago pendiente aún no lo trae (0 o sin dato).
  const neto = Number(pago.transaction_details?.net_received_amount);
  await repo.registrarPago(deps.db, { reserva_id: r.id, mp_payment_id: String(pago.id), estado: pago.status,
    monto_centimos: montoPagado, metodo: pago.payment_method_id || null, neto_centimos: neto > 0 ? Math.round(neto * 100) : null,
    detalle: pago.status_detail || null, ahora: deps.ahora() });

  if (pago.status !== 'approved') return { estado: r.estado, pago: pago.status };
  if (r.estado === 'confirmada' || r.estado === 'pagada_sin_hora') {
    const otro = await repo.otroPagoAprobado(deps.db, r.id, String(pago.id));
    if (otro) {
      await alertaEquipo(deps, env, 'Pago duplicado: devolver',
        `${r.nombre} (${r.whatsapp}) pagó dos veces la reserva ${r.id}: pagos ${otro.mp_payment_id} y ${pago.id}. Devuelve uno desde ${nombrePasarela(r)}.`);
    }
    return { estado: r.estado };
  }
  // Plan Parejas: el pago es de las dos reservas (cada una guarda la mitad) y apunta a la 1.
  const pareja = r.pareja_id ? await repo.reservasDePareja(deps.db, r.pareja_id) : null;
  if (pareja && (pareja.length !== 2 || pareja[0].id !== r.id)) throw new Error(`pareja ${r.pareja_id}: el pago no es de la reserva 1 o falta una`);
  const esperado = pareja ? pareja[0].monto_centimos + pareja[1].monto_centimos : r.monto_centimos;
  if (pago.currency_id !== 'PEN' || montoPagado !== esperado) {
    await alertaEquipo(deps, env, 'Pago con monto distinto',
      `Reserva ${r.id}: ${nombrePasarela(r)} cobró ${pago.transaction_amount} ${pago.currency_id}; se esperaba ${esperado / 100} PEN. Pago ${pago.id}.`);
    return { estado: 'monto_invalido' };
  }
  return confirmarHora(deps, env, r, pareja);
}

// Pago mensual autorizado en Mercado Pago (spec 2026-12-16-confirmacion-sin-espera): la reserva se confirma
// como con un pago aprobado, sin pago que registrar ni monto que revisar (el monto es el del plan que creó
// la web). Cuando llegue el primer cobro, confirmarConPago la encuentra confirmada y solo registra el pago.
export async function confirmarAutorizada(deps, env, reserva) {
  if (reserva.forma_pago !== 'mensual') throw new Error(`reserva ${reserva.id}: solo un pago mensual se confirma al autorizar`);
  const pareja = reserva.pareja_id ? await repo.reservasDePareja(deps.db, reserva.pareja_id) : null;
  if (pareja && (pareja.length !== 2 || pareja[0].id !== reserva.id)) throw new Error(`pareja ${reserva.pareja_id}: la suscripción no es de la reserva 1 o falta una`);
  return confirmarHora(deps, env, reserva, pareja);
}

// Transferencia confirmada por el equipo en el panel (21-dic-2026): lo mismo que cuando Mercado Pago aprueba un
// pago completo (confirmarConPago): se registra el pago y la hora pasa a «confirmada», con evento y correos, o
// a «pagada sin hora» si venció y se ocupó. El pago no tiene id de Mercado Pago: se guarda con uno propio,
// `transf-<id de la reserva>` (uno por reserva, así confirmar dos veces no lo duplica), método
// 'transferencia', el monto esperado y el neto igual al monto (no hay comisión). `por`: correo de quien confirmó.
// Devuelve { estado } como confirmarConPago; 'no_transferencia' o el estado actual si no se puede confirmar.
export const idPagoTransferencia = (reservaId) => `transf-${reservaId}`;
export async function confirmarTransferencia(deps, env, reserva, { por }) {
  let r = reserva;
  // En pareja el pago es de la reserva 1.
  if (r.pareja_id && r.id !== r.pareja_id) r = await repo.reservaPorId(deps.db, r.pareja_id);
  if (!r || r.forma_pago !== 'transferencia') return { estado: 'no_transferencia' };
  if (r.estado === 'confirmada' || r.estado === 'pagada_sin_hora') return { estado: r.estado };
  if (!['pagando', 'expirada'].includes(r.estado)) return { estado: r.estado };
  const pareja = r.pareja_id ? await repo.reservasDePareja(deps.db, r.pareja_id) : null;
  if (pareja && (pareja.length !== 2 || pareja[0].id !== r.id)) throw new Error(`pareja ${r.pareja_id}: falta una reserva`);
  const monto = pareja ? pareja[0].monto_centimos + pareja[1].monto_centimos : r.monto_centimos;
  await repo.registrarPago(deps.db, { reserva_id: r.id, mp_payment_id: idPagoTransferencia(r.id), estado: 'approved',
    monto_centimos: monto, metodo: 'transferencia', neto_centimos: monto, detalle: `Transferencia confirmada en el panel por ${por}`,
    ahora: deps.ahora() });
  return confirmarHora(deps, env, r, pareja);
}

// La hora pagada (o autorizada) pasa a «confirmada», con evento y correos, o a «pagada sin hora» si se ocupó.
// pareja: las dos reservas del Plan Parejas (r es la 1), o null.
async function confirmarHora(deps, env, r, pareja) {
  if (pareja) return confirmarPagoPareja(deps, env, pareja[0], pareja[1]);

  // La disponibilidad de ese día (D1), leída solo para esa fecha. Si no se puede leer, el pago
  // no se pierde ni se rechaza: la hora todavía apartada se confirma (para ella la base no mira
  // los topes) y la vencida queda «pagada sin hora», como cuando Google no responde abajo.
  let dia = null;
  try {
    dia = resolverDia(await cargarConfig(deps.db, { desde: r.fecha_lima, hasta: r.fecha_lima }), r.fecha_lima);
  } catch (e) {
    console.error('confirmar: configuración de disponibilidad', e);
  }

  if (r.estado === 'expirada') {
    // Pagó tarde: solo se revive si la hora sigue libre de verdad.
    try {
      if (!dia) throw new Error('sin configuración de disponibilidad');
      const eventos = await deps.google.listarEventos(inicioUtc(r.fecha_lima, 0), inicioUtc(sumarDias(r.fecha_lima, 1), 0));
      const reservas = await repo.reservasActivasEntre(deps.db, r.fecha_lima, sumarDias(r.fecha_lima, 1), deps.ahora());
      const sigue = horasLibres({ fecha: r.fecha_lima, modalidad: r.modalidad, nutricionistas: deps.nutricionistas,
        eventos, reservas, ahora: deps.ahora(), dia, filtroNutricionista: r.nutricionista_id, desdeDias: 0,
        // Con la duración real de la cita; paso de 30 porque una cita corta puede empezar a y media.
        duracionMin: r.duracion_min ?? 60, pasoMin: 30 })
        .some((h) => h.inicio === r.inicio_utc);
      if (!sigue) return sinHora(deps, env, r);
    } catch (e) {
      console.error('verificar hora vencida', e);
      return sinHora(deps, env, r);
    }
  }

  // Sin configuración, tope 0: si la retención venció entre la lectura y la confirmación (la
  // confirmación la vence primero), no entra y queda «pagada sin hora» en vez de pasar el tope.
  const res = await repo.confirmarReserva(deps.db, { id: r.id, fecha_lima: r.fecha_lima,
    tope: dia?.topeEquipoMin ?? 0, topeNutri: dia?.topeNutriMin ?? 0, ahora: deps.ahora() });
  if (!res.ok) {
    if (res.motivo === 'ya_confirmada') return { estado: 'confirmada' };
    return sinHora(deps, env, r);
  }
  r = await repo.reservaPorId(deps.db, r.id);
  try {
    await finalizarConfirmacion(deps, env, r);
  } catch (e) {
    console.error('finalizarConfirmacion', e);
    await alertaEquipo(deps, env, 'Reserva confirmada sin aviso',
      `Reserva ${r.id} quedó confirmada pero falló el aviso: ${e.message}. Revisa el calendario y escríbele al paciente.`);
  }
  return { estado: 'confirmada' };
}

// Plan Parejas: pagó y la hora se ocupó. Las dos pasan a «pagada sin hora» y quien pagó vuelve a elegir
// el bloque entero con el token de la reserva 1. Solo quien las cambia avisa.
async function sinHoraPareja(deps, env, a) {
  const res = await repo.marcarSinHoraPareja(deps.db, a.id, deps.ahora());
  if (res.meta.changes === 0) return { estado: 'pagada_sin_hora' };
  const urlReubicar = `${siteUrl(env)}/reservar/reubicar/?r=${a.token}`;
  const pagador = pagadorDe(a);
  await Promise.all([
    deps.sendEmail({ from: remitente(env), to: pagador.email, ...correoSinHora({ nombre: pagador.nombres, urlReubicar }) }),
    alertaEquipo(deps, env, 'Pago sin hora',
      `${pagador.nombre} (${pagador.whatsapp}) pagó el Plan Parejas pero el bloque se ocupó. Se le pidió elegir otro: ${urlReubicar}`),
  ]);
  return { estado: 'pagada_sin_hora' };
}

// Quien pagó una pareja: los datos de quien paga están en las dos fichas (sea uno de los dos u otra persona).
const pagadorDe = (r) => ({
  nombres: r.pagador_nombres,
  nombre: [r.pagador_nombres, r.pagador_apellido_paterno, r.pagador_apellido_materno].filter(Boolean).join(' '),
  email: r.pagador_email, whatsapp: r.pagador_whatsapp, tipo_documento: r.pagador_tipo_documento, documento: r.pagador_documento,
});

// Igual que el camino individual de confirmarConPago, con el bloque entero: si la retención venció, el
// bloque [inicio de A, fin de B) tiene que seguir libre (Google, citas y topes); las dos se confirman en
// un solo batch y solo quien recibe 'ok' manda los correos y crea los eventos.
async function confirmarPagoPareja(deps, env, a, b) {
  let dia = null;
  try {
    dia = resolverDia(await cargarConfig(deps.db, { desde: a.fecha_lima, hasta: a.fecha_lima }), a.fecha_lima);
  } catch (e) {
    console.error('confirmar pareja: configuración de disponibilidad', e);
  }
  if (a.estado === 'expirada' || b.estado === 'expirada') {
    try {
      if (!dia) throw new Error('sin configuración de disponibilidad');
      const eventos = await deps.google.listarEventos(inicioUtc(a.fecha_lima, 0), inicioUtc(sumarDias(a.fecha_lima, 1), 0));
      const reservas = (await repo.reservasActivasEntre(deps.db, a.fecha_lima, sumarDias(a.fecha_lima, 1), deps.ahora()))
        .filter((x) => x.id !== a.id && x.id !== b.id);
      const sigue = horasLibres({ fecha: a.fecha_lima, modalidad: a.modalidad, nutricionistas: deps.nutricionistas,
        eventos, reservas, ahora: deps.ahora(), dia, filtroNutricionista: a.nutricionista_id, desdeDias: 0,
        duracionMin: (a.duracion_min ?? 60) + (b.duracion_min ?? 60), pasoMin: 30 })
        .some((h) => h.inicio === a.inicio_utc);
      if (!sigue) return sinHoraPareja(deps, env, a);
    } catch (e) {
      console.error('verificar bloque vencido', e);
      return sinHoraPareja(deps, env, a);
    }
  }
  const res = await repo.confirmarPareja(deps.db, { aId: a.id, tope: dia?.topeEquipoMin ?? 0, topeNutri: dia?.topeNutriMin ?? 0, ahora: deps.ahora() });
  if (res === 'ya_confirmada') return { estado: 'confirmada' };
  if (res !== 'ok') return sinHoraPareja(deps, env, a);
  const [ca, cb] = await repo.reservasDePareja(deps.db, a.id);
  try {
    await finalizarPareja(deps, env, ca, cb);
  } catch (e) {
    console.error('finalizarPareja', e);
    await alertaEquipo(deps, env, 'Reserva confirmada sin aviso',
      `Reservas ${ca.id} y ${cb.id} (pareja) quedaron confirmadas pero falló el aviso: ${e.message}. Revisa el calendario y escríbeles a los pacientes.`);
  }
  return { estado: 'confirmada' };
}

// Plan Parejas, ya confirmadas las dos: un evento por reserva; a cada paciente su confirmación (sin monto,
// con quién va seguida); a quien paga, el resumen de la compra (en mensual, con el link para cancelar);
// al equipo, un solo correo de reserva pagada y un solo aviso con los dos.
export async function finalizarPareja(deps, env, a, b) {
  const nutricionista = deps.nutricionistas.find((n) => n.id === a.nutricionista_id);
  const forma = a.forma_pago ?? 'completo';
  const precio = cotizar(a.producto, a.duracion_meses, forma);
  const titulo = precio ? precio.titulo : a.producto;
  const primerNombre = (r) => (r.nombre ?? '').split(' ')[0];
  const citas = [];
  for (const r of [a, b]) citas.push({ r, etiqueta: etiquetaLima(r.inicio_utc), ...(await crearEventoDe(deps, r, nutricionista)) });
  const pagador = pagadorDe(a);
  const total = a.monto_centimos + b.monto_centimos;
  const s = forma === 'mensual' ? await sus.porReserva(deps.db, a.id) : null;
  const resumen = ({ r, etiqueta }) => ({ nombre: r.nombre, etiqueta, modalidad: r.modalidad, nutricionista: nutricionista.nombre });
  const datosPaciente = ({ r, etiqueta }) => ({ nombre: r.nombre, whatsapp: r.whatsapp, email: r.email, dni: r.dni,
    tipo_documento: r.tipo_documento, fecha_nacimiento: r.fecha_nacimiento, etiqueta });
  const [ia, ib] = citas;
  await Promise.all([
    ...citas.map(({ r, etiqueta, meet }, i) => deps.sendEmail({ from: remitente(env), to: r.email,
      ...correoConfirmacion({ nombre: r.nombre, titulo, etiqueta, modalidad: r.modalidad, direccion: contacto.direccion, meet,
        nutricionista: nutricionista.nombre, urlIcs: `${siteUrl(env)}/api/reservas/ics?r=${r.token}`,
        pareja: { con: primerNombre(citas[1 - i].r) } }) })),
    deps.sendEmail({ from: remitente(env), to: pagador.email,
      ...correoCompraPareja({ a: resumen(ia), b: resumen(ib), pagador: { nombre: pagador.nombres }, titulo, monto_centimos: total, forma,
        cobros: precio?.cobros ?? null, urlCancelar: s ? urlCancelar(env, s) : null }) }),
    deps.sendEmail({
      from: remitente(env), to: env.NOTIFICATION_EMAIL,
      ...correoEquipoConfirmada({ ...datosPaciente(ia), titulo, modalidad: a.modalidad, nutricionista: nutricionista.nombre,
        monto: total / 100, calendarioPendiente: citas.some((c) => c.pendiente), novedades: Boolean(a.novedades_optin || b.novedades_optin),
        porCobrar: Boolean(s) && s.cobros_aprobados === 0, pareja: datosPaciente(ib),
        pagador: { nombre: pagador.nombre, whatsapp: pagador.whatsapp, email: pagador.email, tipo_documento: pagador.tipo_documento, documento: pagador.documento } }),
    }),
    avisarEquipo(deps, env, { tipo: 'nueva', r: a, pareja: b }),
  ]);
}

export async function procesarPago(deps, env, paymentId, { reservaId = null, pago = null } = {}) {
  pago = pago ?? await deps.mp.obtenerPago(paymentId);
  const id = pago?.external_reference;
  if (!id || (reservaId && id !== reservaId)) return { estado: 'desconocido' };
  const r = await repo.reservaPorId(deps.db, id);
  if (!r) return { estado: 'desconocido' };
  const res = await confirmarConPago(deps, env, r, pago);
  if (pago.status === 'refunded') await cancelarPorDevolucion(deps, env, r, pago);
  return res;
}

// Devolución total de un pago único (Alejandro, 13-nov-2026; caso Nico Borda del 12-nov, cuya cita
// siguió viva tras la devolución): se cancela la cita igual que con el botón del panel. No aplica a
// pagos mensuales (las suscripciones tienen sus propias reglas y se ven a mano) ni si la reserva tiene
// otro pago aprobado (era la devolución de un duplicado). Una devolución parcial deja el pago en
// `approved`, así que no llega aquí. Al paciente no se le escribe. Idempotente: cancelarCita solo
// cambia una cita confirmada y futura.
async function cancelarPorDevolucion(deps, env, r, pago) {
  if (r.forma_pago === 'mensual') return;
  if (await repo.otroPagoAprobado(deps.db, r.id, String(pago.id))) return;
  // En el Plan Parejas el pago es de las dos citas: se cancelan las dos.
  const ids = r.pareja_id ? (await repo.reservasDePareja(deps.db, r.pareja_id)).map((x) => x.id) : [r.id];
  const canceladas = [];
  for (const id of ids) {
    const hecho = await repo.cancelarCita(deps.db, { id, por: `${nombrePasarela(r)} (devolución)`, ahora: deps.ahora(),
      cambios: 'Cancelada por devolución' });
    if (hecho) canceladas.push(await repo.reservaPorId(deps.db, id));
  }
  if (!canceladas.length) return;
  for (const c of canceladas) await borrarEventoCancelado(deps, env, c);
  await avisarEquipo(deps, env, { tipo: 'cancelada', r: canceladas[0], pareja: canceladas[1] ?? null,
    motivo: `Motivo: devolución del pago en ${nombrePasarela(r)} (pago ${pago.id}). ${canceladas.length === 2
      ? 'Las dos citas se cancelaron solas y las horas quedaron libres.' : 'La cita se canceló sola y la hora quedó libre.'}` });
}
