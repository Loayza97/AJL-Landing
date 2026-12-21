// Pantalla de confirmación de /reservar/listo/: la misma para el pago completo, el mensual y el Plan Parejas.
// Une la spec 2026-12-16-confirmacion-sin-espera (#10) con la parte 5 de la web remasterizada (#16), según
// Alejandro el 21-dic-2026 («Fusionemos, hagamos el tercero»): «✓ Pago aceptado», fecha y hora, modalidad y
// nutricionista, dónde (lo agrega la página con nodoDonde), requisitos (nodoRequisitos), plan y monto, la nota
// de recibos del mensual, «Lo que sigue» (la página lo pone en #ls-sigue-aqui) y un solo botón, dorado,
// «Termina tu registro aquí», que abre WhatsApp de pacientes con el mensaje ya escrito. Sin botones de
// calendario: la invitación llega por correo. Solo arma texto: se puede probar sin navegador.
import { formatoSoles } from '../data/duraciones.js';
import { contacto } from '../data/contacto.js';
import { BOTON_REGISTRO } from '../data/lo-que-sigue.js';
import { NOMBRE_MODALIDAD } from './donde.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const soles = (c) => formatoSoles(Math.round(c / 100));
const donde = (modalidad) => (modalidad === 'video' ? 'por videollamada' : 'en Lince');
const nutri = (x) => x.nutricionista?.nombre ?? 'el equipo';
const esPareja = (d) => Array.isArray(d.pareja) && d.pareja.length > 0;

export const TEXTO_BOTON = BOTON_REGISTRO;

// Empieza como el mensaje de antes («Hola, acabo de reservar…»), que es lo que el equipo ya ve de quien compró.
export function mensajeRegistro(d) {
  if (esPareja(d)) {
    const citas = d.pareja.map((x) => `${x.nombre ?? `Paciente ${x.orden}`}, ${x.etiqueta}, ${donde(x.modalidad)}, con ${nutri(x)}`).join('; ');
    return `Hola, acabamos de reservar el Plan Parejas en la web y queremos terminar nuestro registro: ${citas}. Plan: ${d.titulo}.`;
  }
  return `Hola, acabo de reservar mi primera sesión en la web y quiero terminar mi registro: ${d.etiqueta}, ${donde(d.modalidad)}, con ${nutri(d)}. Plan: ${d.titulo}.`;
}

export const enlaceRegistro = (d) => `https://wa.me/${contacto.whatsappPacientes}?text=${encodeURIComponent(mensajeRegistro(d))}`;

// Dorado (la clase base), como el botón del #16; no el verde de WhatsApp.
const boton = (d) => `<a class="rs-btn" href="${esc(enlaceRegistro(d))}" target="_blank" rel="noopener" style="text-decoration:none">${esc(TEXTO_BOTON)}</a>`;
const nota = (texto) => `<p class="rs-nota">${texto}</p>`;
const etiqueta = '<span class="rs-est rs-est--ok">✓ Pago aceptado</span>';
// Aquí la página pone la caja «Lo que sigue» (LoQueSigue.astro, ya dibujada y oculta).
const HUECO_SIGUE = '<div id="ls-sigue-aqui"></div>';

// Individual: la página agrega el «dónde» dentro de .rs-resumen y los requisitos después.
// Parejas: una tarjeta por persona ([data-orden], con su «dónde») y los requisitos en #ls-requisitos.
export function htmlConfirmada(d) {
  const mensual = d.forma_pago === 'mensual';
  if (esPareja(d)) {
    const tarjetas = d.pareja.map((x) => `
        <div class="rs-resumen" data-orden="${esc(x.orden)}"><b>${esc(x.nombre ?? `Paciente ${x.orden}`)}</b><div>${esc(x.etiqueta)}</div><div>${NOMBRE_MODALIDAD[x.modalidad] ?? ''} · con ${esc(nutri(x))}</div></div>`).join('');
    return `
        ${etiqueta}
        <h1>Listo. Las dos sesiones están reservadas.</h1>
        ${tarjetas}
        <div id="ls-requisitos"></div>
        <p class="rs-lead">${esc(d.titulo)} · ${soles(d.monto_centimos)}${mensual ? ' al mes' : ''} por los dos</p>
        ${mensual ? nota('Te llega un recibo con cada cobro. Desde ese correo puedes cancelar el plan de uno o de los dos.') : ''}
        ${HUECO_SIGUE}
        ${boton(d)}
        ${nota('Cada uno recibe en su correo la invitación y la confirmación de su cita. Si necesitas mover las citas, escríbenos por WhatsApp.')}`;
  }
  return `
        ${etiqueta}
        <h1>Listo${d.nombre ? `, ${esc(d.nombre)}` : ''}. Tu primera sesión está reservada.</h1>
        <div class="rs-resumen"><div><b>${esc(d.etiqueta)}</b></div><div>${NOMBRE_MODALIDAD[d.modalidad] ?? ''} · con ${esc(nutri(d))}</div><div>${esc(d.titulo)} · ${soles(d.monto_centimos)}${mensual ? ' al mes' : ''}</div></div>
        ${mensual ? nota('Te llega un recibo con cada cobro. Desde ese correo puedes cancelar tu plan cuando quieras.') : ''}
        ${HUECO_SIGUE}
        ${boton(d)}
        ${nota('Si necesitas mover tu cita, escríbenos por WhatsApp.')}`;
}
