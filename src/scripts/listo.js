// Pantalla de confirmación de /reservar/listo/ (spec 2026-12-16-confirmacion-sin-espera): la misma para el
// pago completo, el mensual y el Plan Parejas. Fecha y hora, modalidad y nutricionista, dónde (lo agrega la
// página con nodoDonde), requisitos (nodoRequisitos), plan y monto, la nota de recibos del mensual y un solo
// botón: el de WhatsApp, «Termina tu registro aquí», con el mensaje ya escrito. Sin botones de calendario:
// la invitación llega por correo. Solo arma texto: se puede probar sin navegador.
import { formatoSoles } from '../data/duraciones.js';
import { contacto } from '../data/contacto.js';
import { NOMBRE_MODALIDAD } from './donde.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const soles = (c) => formatoSoles(Math.round(c / 100));
const donde = (modalidad) => (modalidad === 'video' ? 'por videollamada' : 'en Lince');
const nutri = (x) => x.nutricionista?.nombre ?? 'el equipo';
const esPareja = (d) => Array.isArray(d.pareja) && d.pareja.length > 0;

export const TEXTO_BOTON = 'Termina tu registro aquí';

// Empieza como el mensaje de antes («Hola, acabo de reservar…»), que es lo que el equipo ya ve de quien compró.
export function mensajeRegistro(d) {
  if (esPareja(d)) {
    const citas = d.pareja.map((x) => `${x.nombre ?? `Paciente ${x.orden}`}, ${x.etiqueta}, ${donde(x.modalidad)}, con ${nutri(x)}`).join('; ');
    return `Hola, acabamos de reservar el Plan Parejas en la web y queremos terminar nuestro registro: ${citas}. Plan: ${d.titulo}.`;
  }
  return `Hola, acabo de reservar mi primera sesión en la web y quiero terminar mi registro: ${d.etiqueta}, ${donde(d.modalidad)}, con ${nutri(d)}. Plan: ${d.titulo}.`;
}

export const enlaceRegistro = (d) => `https://wa.me/${contacto.whatsappPacientes}?text=${encodeURIComponent(mensajeRegistro(d))}`;

const boton = (d) => `<a class="rs-btn rs-btn--wa" href="${esc(enlaceRegistro(d))}" target="_blank" rel="noopener">${esc(TEXTO_BOTON)}</a>`;
const nota = (texto, centro = false) => `<p class="rs-nota"${centro ? ' style="text-align:center;margin-top:6px"' : ''}>${texto}</p>`;

// Individual: la página agrega el «dónde» dentro de .rs-resumen y los requisitos después.
// Parejas: una tarjeta por persona ([data-orden], con su «dónde») y los requisitos en #ls-requisitos.
export function htmlConfirmada(d) {
  const mensual = d.forma_pago === 'mensual';
  if (esPareja(d)) {
    const tarjetas = d.pareja.map((x) => `
        <div class="rs-resumen" data-orden="${esc(x.orden)}"><b>${esc(x.nombre ?? `Paciente ${x.orden}`)}</b><div>${esc(x.etiqueta)}</div><div>${NOMBRE_MODALIDAD[x.modalidad] ?? ''} · con ${esc(x.nutricionista?.nombre)}</div></div>`).join('');
    return `
        <h1>Listo. Las dos sesiones están reservadas.</h1>
        ${tarjetas}
        <div id="ls-requisitos"></div>
        <p class="rs-lead">${esc(d.titulo)} · ${soles(d.monto_centimos)}${mensual ? ' al mes' : ''} por los dos</p>
        ${mensual ? nota('Te llega un recibo con cada cobro. Desde ese correo puedes cancelar el plan de uno o de los dos.') : ''}
        ${boton(d)}
        ${nota('Por ahí terminamos el registro de los dos y resolvemos sus dudas antes de las sesiones.', true)}
        ${nota('Cada uno recibe en su correo la invitación y la confirmación de su cita. Si necesitas mover las citas, escríbenos por WhatsApp.')}`;
  }
  return `
        <h1>Listo${d.nombre ? `, ${esc(d.nombre)}` : ''}. Tu primera sesión está reservada.</h1>
        <div class="rs-resumen"><div>${esc(d.etiqueta)}</div><div>${NOMBRE_MODALIDAD[d.modalidad] ?? ''} · con ${esc(d.nutricionista?.nombre)}</div><div>${esc(d.titulo)} · ${soles(d.monto_centimos)}${mensual ? ' al mes' : ''}</div></div>
        ${mensual ? nota('Te llega un recibo con cada cobro. Desde ese correo puedes cancelar tu plan cuando quieras.') : ''}
        ${boton(d)}
        ${nota('Por ahí terminamos tu registro y resolvemos tus dudas antes de la sesión.', true)}
        ${nota('Te enviamos la invitación y la confirmación a tu correo. Si necesitas mover tu cita, escríbenos por WhatsApp.')}`;
}

// Pagada sin hora: la hora (o el bloque de Parejas) se ocupó mientras pagaba. Si el mensual solo quedó autorizado
// (todavía sin el primer cobro: pago_autorizado), no se dice que el pago está confirmado.
const frasePago = (d, ya = false) => (d.pago_autorizado ? 'Tu pago quedó autorizado.' : `Tu pago ${ya ? 'ya ' : ''}está confirmado.`);
const enlaceReubicar = (token, texto) => `<a class="rs-btn" href="/reservar/reubicar/?r=${encodeURIComponent(token)}" style="text-align:center;text-decoration:none">${texto}</a>`;

export function htmlSinHora(d, token) {
  return esPareja(d)
    ? `<h1>${frasePago(d)}</h1><p class="rs-lead">El bloque que elegiste se ocupó mientras pagabas. No tienes que pagar de nuevo: elige otro para los dos.</p>${enlaceReubicar(token, 'Elegir otro bloque')}`
    : `<h1>${frasePago(d)}</h1><p class="rs-lead">La hora que elegiste se ocupó mientras pagabas. No tienes que pagar de nuevo.</p>${enlaceReubicar(token, 'Elegir otra hora')}`;
}

// La bajada de /reservar/reubicar/.
export function bajadaReubicar(d) {
  return esPareja(d)
    ? `${frasePago(d, true)} Solo falta la hora: cada horario es un bloque de 2 horas, primero la sesión de uno y, enseguida, la del otro, con la misma nutricionista.`
    : `${frasePago(d, true)} Solo falta la hora.`;
}
