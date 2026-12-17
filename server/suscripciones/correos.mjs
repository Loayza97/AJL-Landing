// Correos de suscripciones (spec 2026-10-27). El recibo de cada cobro lleva «Cancelar mi plan».
import { esc, marco, boton } from '../reservas/correos.mjs';
import { formatoSoles } from '../../src/data/duraciones.js';
import { condicionesSuscripcion } from './calculo.mjs';
import { etiquetaLima } from '../reservas/tiempo.mjs';

const soles = (c) => formatoSoles(Math.round(c / 100));

export function correoRecibo({ nombre, titulo, numero, cobros, cuota, urlCancelar, penalidadHoy }) {
  const ultimo = cobros && numero >= cobros;
  return {
    subject: `Recibimos tu pago${cobros ? ` · cobro ${numero} de ${cobros}` : ''} · AJL Nutrición`,
    html: marco(`
      <h2 style="font-family:Georgia,serif;color:#173C2C">Gracias, ${esc(nombre)}. Recibimos tu pago</h2>
      <p>${esc(titulo)}</p>
      <p><strong>${soles(cuota)}</strong>${cobros ? ` · cobro ${numero} de ${cobros}` : ''}</p>
      ${ultimo ? '<p>Este fue tu último cobro: tu plan termina sin renovación y no se te cobra nada más.</p>' : ''}
      <p>Escríbenos por WhatsApp para agendar tus sesiones.</p>
      ${ultimo ? '' : `<p style="font-size:13px;color:#5E6B63">¿Quieres dejar tu plan? <a href="${esc(urlCancelar)}">Cancelar mi plan</a>.${cobros && penalidadHoy > 0 ? ` Si cancelas antes del último cobro, pagas la diferencia entre lo que pagaste y el precio que corresponde a los meses usados: hoy serían ${soles(penalidadHoy)}.` : ''}</p>`}`),
  };
}

export function correoBaja({ nombre, titulo, penalidad, penalidadPagada, porCobroFallido = false }) {
  return {
    subject: 'Tu plan quedó cancelado · AJL Nutrición',
    html: marco(`
      <h2 style="font-family:Georgia,serif;color:#173C2C">${esc(nombre)}, tu plan quedó cancelado</h2>
      ${porCobroFallido ? '<p>No pudimos cobrar tu cuota mensual y Mercado Pago ya no lo volverá a intentar.</p>' : ''}
      <p>${esc(titulo)}. Ya no se te cobra nada más.</p>
      ${penalidad > 0 && !penalidadPagada ? `<p>${soles(penalidad)} quedan pendientes por la penalidad. Si vuelves a reservar con nosotros, te pediremos pagarlos antes.</p>` : ''}
      ${penalidad > 0 && penalidadPagada ? `<p>Recibimos el pago de la penalidad (${soles(penalidad)}).</p>` : ''}
      <p>Gracias por confiar en AJL Nutrición. Si quieres volver, escríbenos por WhatsApp.</p>`),
  };
}

// En lugar de correoBaja cuando Mercado Pago cancela antes del primer cobro y la cita ya se confirmó con la
// autorización (spec 2026-12-16-confirmacion-sin-espera): la cita no se cancela sola, el equipo le escribe.
export function correoPrimerPagoNoPaso({ nombre, titulo }) {
  return {
    subject: 'Tu primer pago no pasó · AJL Nutrición',
    html: marco(`
      <h2 style="font-family:Georgia,serif;color:#173C2C">${esc(nombre)}, tu primer pago no pasó</h2>
      <p>El primer cobro de tu plan (${esc(titulo)}) no se completó en Mercado Pago.</p>
      <p>Te escribimos por WhatsApp para resolverlo.</p>`),
  };
}

// Plan Parejas, cobro mensual: sale una persona y la otra sigue. Va a quien paga (salga quien salga).
// nombre: quien paga; sale y sigue: los nombres de las dos personas; saleQuienPaga: quien paga es quien sale.
export function correoSalidaUno({ nombre, titulo, sale, sigue, saleQuienPaga = false, cuota, penalidad, urlPagar }) {
  return {
    subject: `${saleQuienPaga ? 'Dejaste' : `${sale} dejó`} el Plan Parejas · AJL Nutrición`,
    html: marco(`
      <h2 style="font-family:Georgia,serif;color:#173C2C">${saleQuienPaga ? `${esc(nombre)}, dejaste el plan` : `${esc(nombre)}, ${esc(sale)} ya no sigue en el plan`}</h2>
      <p>${esc(titulo)}. ${esc(sigue)} continúa con su plan y sus sesiones.</p>
      <p>Desde el siguiente cobro, tu cuota mensual baja a <strong>${soles(cuota)}</strong>.</p>
      ${penalidad > 0 ? `<p>Por la salida ${saleQuienPaga ? 'tuya' : `de ${esc(sale)}`} quedan ${soles(penalidad)} de penalidad. Si ya la pagaste, no tienes que hacer nada. Si no, puedes pagarla aquí; si vuelves a reservar con nosotros, te pediremos pagarla antes.</p>
      ${boton(urlPagar, 'Pagar la penalidad')}` : ''}
      <p>Si tienes dudas, escríbenos por WhatsApp.</p>`),
  };
}

// Aviso al equipo de la salida de una persona. s: la madre (ya con la cuota de una persona).
export function correoEquipoSalidaUno(s, { sale, sigue, penalidad }) {
  const titulo = condicionesSuscripcion(s.producto, s.duracion_meses)?.titulo ?? s.producto;
  const asunto = `${sale} salió del Plan Parejas · el cobro baja a ${soles(s.cuota_centimos)}${penalidad > 0 ? ` · penalidad pendiente ${soles(penalidad)}` : ''}`;
  return {
    subject: asunto,
    html: marco(`
      <h2 style="color:#173C2C">${esc(asunto)}</h2>
      <ul style="padding-left:18px">
        <li>Plan: ${esc(titulo)}</li>
        <li>Sale: ${esc(sale)} · Sigue: ${esc(sigue)}</li>
        <li>Cobros pagados: ${s.cobros_aprobados} de ${s.duracion_meses}</li>
        <li>Quien paga: ${esc(s.nombre ?? 'sin dato')} · WhatsApp: ${esc(s.whatsapp ?? 'sin dato')} · Documento: ${esc(s.dni ?? 'sin dato')}</li>
      </ul>
      <p>No agendes más citas de ${esc(sale)} en este plan.${penalidad > 0 ? ' Si quien paga vuelve a reservar, la web le pedirá pagar la penalidad antes; si la paga ahora, te llega otro aviso.' : ''}</p>
      <p>Detalle en el panel, sección «Suscripciones».</p>`),
  };
}

// Plan Parejas, traspaso: sale una persona y la que sigue pasa a una membresía propia que le manda el equipo.
// Va a quien paga. limite: hasta cuándo puede autorizarla (24 h antes del siguiente cobro). sigueQuienPaga: quien
// paga es quien sigue (salió la otra persona, con MP_CAMBIO_MONTO apagado): la membresía nueva es suya.
// explicito: lo pidió quien paga («me retiro y la otra persona paga lo suyo»): si vence, cuenta como salida de las dos.
// Si no (Mercado Pago no deja bajar el monto), vencer solo termina el plan, sin penalidad nueva.
export function correoTraspaso({ nombre, titulo, sale, sigue, saleQuienPaga = false, sigueQuienPaga = false, explicito = true, penalidad, segunda, urlPagar, limite }) {
  const cuando = `<strong>${esc(etiquetaLima(limite))}</strong>`;
  const monto = segunda > 0 ? ` (${soles(segunda)})` : '';
  const siVence = (autoriza) => (explicito
    ? `<p>Si no ${autoriza} a tiempo, cancelamos el plan igual y cuenta como salida de las dos personas: asumes también ${sigueQuienPaga ? 'la penalidad de tu salida' : 'su penalidad'}${monto}.</p>`
    : `<p>Si no ${autoriza} a tiempo, el plan termina: cancelamos el cobro mensual, sin otra penalidad.</p>`);
  const membresia = sigueQuienPaga
    ? `<p>${esc(titulo)}. Sigues con tu plan y tus sesiones, ahora con una membresía propia por tu cuota y los cobros que faltan, sin penalidad por el cambio.</p>
      <p>Nuestro equipo te enviará el link por WhatsApp. Autorízala antes del ${cuando}. Cuando la autorices, cancelamos el cobro mensual de las dos personas.</p>
      ${siVence('la autorizas')}`
    : `<p>${esc(titulo)}. ${esc(sigue)} continúa con su plan y sus sesiones, con una membresía propia por su cuota y los cobros que faltan, sin penalidad por el cambio.</p>
      <p>Nuestro equipo le enviará el link por WhatsApp. Tiene que autorizarla antes del ${cuando}. Cuando la autorice, cancelamos el cobro mensual de las dos personas.</p>
      ${siVence('la autoriza')}`;
  return {
    subject: `${saleQuienPaga ? 'Dejaste' : `${sale} dejó`} el Plan Parejas · ${sigueQuienPaga ? 'pasas' : `${sigue} pasa`} a una membresía propia · AJL Nutrición`,
    html: marco(`
      <h2 style="font-family:Georgia,serif;color:#173C2C">${saleQuienPaga ? `${esc(nombre)}, dejaste el plan` : `${esc(nombre)}, ${esc(sale)} ya no sigue en el plan`}</h2>
      ${membresia}
      ${penalidad > 0 ? `<p>Por la salida ${saleQuienPaga ? 'tuya' : `de ${esc(sale)}`} quedan ${soles(penalidad)} de penalidad. Si ya la pagaste, no tienes que hacer nada. Si no, puedes pagarla aquí; si vuelves a reservar con nosotros, te pediremos pagarla antes.</p>
      ${boton(urlPagar, 'Pagar la penalidad')}` : ''}
      <p>Si tienes dudas, escríbenos por WhatsApp.</p>`),
  };
}

// Se venció el traspaso: la original se canceló (con la penalidad de quien seguía solo si el traspaso fue explícito).
// Va a quien paga. previa: la penalidad de quien salió sigue pendiente (si no, no se nombra).
export function correoTraspasoVencido({ nombre, titulo, sigue, penalidad, previa = false, urlPagar }) {
  return {
    subject: 'Tu Plan Parejas quedó cancelado · AJL Nutrición',
    html: marco(`
      <h2 style="font-family:Georgia,serif;color:#173C2C">${esc(nombre)}, tu plan quedó cancelado</h2>
      <p>${esc(titulo)}. ${esc(sigue)} no autorizó su membresía nueva antes del siguiente cobro, así que cancelamos el cobro mensual. Ya no se te cobra nada más.</p>
      ${penalidad > 0 ? `<p>Como avisamos, cuenta como salida de las dos personas: quedan ${soles(penalidad)} de penalidad por la salida de ${esc(sigue)}${previa ? ', además de la que ya tenías' : ''}. Si vuelves a reservar con nosotros, te pediremos ${previa ? 'pagarlas' : 'pagarla'} antes.</p>
      ${boton(urlPagar, 'Pagar la penalidad')}` : ''}
      <p>Si ${esc(sigue)} quiere seguir, escríbenos por WhatsApp y lo vemos.</p>`),
  };
}

const fechaLimite = (iso) => (iso ? etiquetaLima(iso) : 'sin fecha');
const ASUNTO = {
  traspaso: (s, x) => `Traspaso del Plan Parejas: mándale a ${x.sigue} su membresía antes del ${fechaLimite(x.limite)}`,
  traspaso_vencido: (s, x) => `Se venció el traspaso de ${x.sigue}: se canceló el plan de ${s.nombre}${x.penalidad > 0 ? ` · penalidad pendiente ${soles(x.penalidad)}` : ''}`,
  nueva: (s) => `Suscripción nueva: ${s.nombre}`,
  ultimo: (s) => `${s.nombre} pagó su último cobro: ofrécele seguir`,
  cancelada_pagada: (s) => `${s.nombre} canceló su plan y pagó la penalidad`,
  cancelada_pendiente: (s, x) => (x.penalidad > 0 ? `${s.nombre} canceló su plan · penalidad pendiente ${soles(x.penalidad)}` : `${s.nombre} canceló su plan`),
  fallido: (s, x) => `Cobro fallido: ${s.nombre}${x.penalidad > 0 ? ` · penalidad ${soles(x.penalidad)}` : ''}`,
  penalidad_pagada: (s) => `${s.nombre} pagó su penalidad pendiente`,
};

export function correoEquipoSuscripcion(tipo, s, extra = {}) {
  const x = { penalidad: 0, ...extra };
  const titulo = condicionesSuscripcion(s.producto, s.duracion_meses)?.titulo ?? s.producto;
  return {
    subject: ASUNTO[tipo](s, x),
    html: marco(`
      <h2 style="color:${['fallido', 'cancelada_pendiente', 'traspaso_vencido'].includes(tipo) ? '#9B2C2C' : '#173C2C'}">${esc(ASUNTO[tipo](s, x))}</h2>
      <ul style="padding-left:18px">
        <li>Plan: ${esc(titulo)}</li>
        <li>Cobros pagados: ${s.cobros_aprobados}${s.duracion_meses > 1 ? ` de ${s.duracion_meses}` : ''}</li>
        <li>WhatsApp: ${esc(s.whatsapp ?? 'sin dato')} · Documento: ${esc(s.dni ?? 'sin dato')}</li>
      </ul>
      ${x.lineas?.length ? `<ul style="padding-left:18px">${x.lineas.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
      ${x.texto ? `<p>${esc(x.texto)}</p>` : ''}
      ${tipo === 'fallido' || tipo === 'cancelada_pendiente' || (tipo === 'traspaso_vencido' && x.penalidad > 0) ? '<p>Si vuelve a reservar, la web le pedirá pagar la penalidad antes. También puedes escribirle.</p>' : ''}
      <p>Detalle en el panel, sección «Suscripciones».</p>`),
  };
}

// Cada cobro mensual que hay que agendar (spec 2026-11-26-citas-por-cobro). `faltan` null: todavía no se sabe.
export function correoCobroEquipo({ quien, titulo, monto, numero, cobros, faltan, sinAsignar = false }) {
  const asunto = `Pago de ${quien}${sinAsignar ? ' (sin asignar)' : ''}: agendar sus citas`;
  const citas = sinAsignar ? 'Sin asignar: al agendar desde su fila queda unida a la paciente o el paciente.'
    : faltan == null ? 'Mira cuántas citas faltan en su fila del panel.'
      : faltan > 0 ? `Faltan agendar: <strong>${faltan}</strong>` : 'Las citas de este cobro ya están agendadas.';
  return {
    subject: asunto,
    html: marco(`
      <h2 style="color:#173C2C">${esc(asunto)}</h2>
      <ul style="padding-left:18px">
        ${titulo ? `<li>Plan: ${esc(titulo)}</li>` : ''}
        <li>Pagó ${soles(monto)}${numero ? ` · cobro ${numero}${cobros ? ` de ${cobros}` : ''}` : ''}</li>
        <li>${citas}</li>
      </ul>
      <p>Agéndalas en el panel, sección «Por agendar».</p>`),
  };
}

// Cobro de una pareja: un solo correo con lo que le falta agendar a cada persona.
export function correoCobroEquipoPareja({ titulo, monto, numero, cobros, personas }) {
  const nombres = personas.map((p) => p.nombre ?? 'sin nombre').join(' y ');
  const asunto = `Pago de ${nombres}: agendar sus citas`;
  const linea = (p) => `<li>${esc(p.nombre ?? 'sin nombre')}: ${p.faltan == null ? 'mira cuántas citas faltan en su fila del panel'
    : p.faltan > 0 ? `faltan agendar <strong>${p.faltan}</strong>` : 'sus citas de este cobro ya están agendadas'}</li>`;
  return {
    subject: asunto,
    html: marco(`
      <h2 style="color:#173C2C">${esc(asunto)}</h2>
      <ul style="padding-left:18px">
        ${titulo ? `<li>Plan: ${esc(titulo)}</li>` : ''}
        <li>Pagaron ${soles(monto)}${numero ? ` · cobro ${numero}${cobros ? ` de ${cobros}` : ''}` : ''}</li>
      </ul>
      <p>Faltan agendar:</p>
      <ul style="padding-left:18px">${personas.map(linea).join('')}</ul>
      <p>Agéndalas en el panel, sección «Por agendar»: cada persona tiene su fila.</p>`),
  };
}

export function correoPenalidadPendiente({ nombre, monto, url }) {
  return {
    subject: 'Tu penalidad pendiente · AJL Nutrición',
    html: marco(`
      <h2 style="font-family:Georgia,serif;color:#173C2C">${esc(nombre || 'Hola')}, tienes una penalidad pendiente</h2>
      <p>Alguien intentó reservar o suscribirse con tu documento y tienes ${soles(monto)} pendientes de tu plan anterior. Págalos para poder continuar.</p>
      ${boton(url, 'Pagar la penalidad')}
      <p style="font-size:13px;color:#5E6B63">Si no fuiste tú, puedes ignorar este correo.</p>`),
  };
}

// Respaldo diario: qué cobros recuperó (Mercado Pago los aprobó sin avisar) y con qué suscripciones falló.
export function correoRespaldo({ recuperados, errores }) {
  const li = (t) => `<li>${esc(t)}</li>`;
  const partes = [];
  if (recuperados.length) {
    partes.push(`<p>Mercado Pago aprobó estos cobros y no avisó a la web. Ya quedaron registrados y el paciente recibió su recibo:</p><ul>${
      recuperados.map((r) => li(`${r.nombre}: cobro ${r.numero}${r.cobros ? ` de ${r.cobros}` : ''}, ${soles(r.monto)}`)).join('')}</ul>`);
  }
  if (errores.length) {
    partes.push(`<p>No se pudo revisar (se intenta de nuevo mañana):</p><ul>${errores.map((e) => li(`${e.nombre}: ${e.error}`)).join('')}</ul>`);
  }
  return { subject: `Reservas web: Respaldo diario de cobros (${recuperados.length} recuperados, ${errores.length} con error)`,
    html: marco(`<h2>Respaldo diario de cobros</h2>${partes.join('')}`) };
}

// La revisión de cada 15 min lleva varias vueltas seguidas sin poder con algo.
export function correoRevisionFallida(fallos) {
  return { subject: 'Reservas web: la revisión de cobros está fallando',
    html: marco(`<h2>La revisión de cobros está fallando</h2><p>Lleva 4 vueltas seguidas (cerca de una hora) sin poder revisar:</p><ul>${
      fallos.map((f) => `<li>${esc(f.clave === 'lista' ? 'La lista de suscripciones' : `Suscripción ${f.clave}`)}: ${esc(f.error)}</li>`).join('')
    }</ul><p>Se sigue intentando. Los cobros pueden tardar en salir en el panel.</p>`) };
}

// Aviso al equipo de un traspaso. s: la madre (ya con la cuota de una persona); faltan: cobros que faltan.
export function correoEquipoTraspaso(s, { sale, sigue, cuota, faltan, limite, penalidad, explicito = true }) {
  return correoEquipoSuscripcion('traspaso', s, {
    sigue, limite, penalidad,
    lineas: [
      `Sale: ${sale} · Sigue: ${sigue}`,
      `Membresía nueva para ${sigue}: ${soles(cuota)} al mes, ${faltan} ${faltan === 1 ? 'cobro' : 'cobros'} que faltan, sin penalidad por el cambio`,
      `Límite para que la autorice: ${fechaLimite(limite)}`,
      ...(penalidad > 0 ? [`Penalidad de ${sale}: ${soles(penalidad)}, pendiente en el documento de quien paga`] : []),
    ],
    texto: `Cuando ${sigue} autorice su membresía nueva, marca «Traspaso hecho» en el panel: la web cancela la suscripción original sin penalidad. Si no la autoriza antes del límite, la web la cancela sola${explicito ? ` y quien paga asume también la penalidad de ${sigue}` : ', sin penalidad nueva (el traspaso es porque Mercado Pago no deja bajar el monto)'}.`,
  });
}
