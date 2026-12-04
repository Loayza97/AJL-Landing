// Correos de suscripciones (spec 2026-10-27). El recibo de cada cobro lleva «Cancelar mi plan».
import { esc, marco, boton } from '../reservas/correos.mjs';
import { formatoSoles } from '../../src/data/duraciones.js';
import { condicionesSuscripcion } from './calculo.mjs';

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

const ASUNTO = {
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
      <h2 style="color:${['fallido', 'cancelada_pendiente'].includes(tipo) ? '#9B2C2C' : '#173C2C'}">${esc(ASUNTO[tipo](s, x))}</h2>
      <ul style="padding-left:18px">
        <li>Plan: ${esc(titulo)}</li>
        <li>Cobros pagados: ${s.cobros_aprobados}${s.duracion_meses > 1 ? ` de ${s.duracion_meses}` : ''}</li>
        <li>WhatsApp: ${esc(s.whatsapp ?? 'sin dato')} · Documento: ${esc(s.dni ?? 'sin dato')}</li>
      </ul>
      ${tipo === 'fallido' || tipo === 'cancelada_pendiente' ? '<p>Si vuelve a reservar, la web le pedirá pagar la penalidad antes. También puedes escribirle.</p>' : ''}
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
