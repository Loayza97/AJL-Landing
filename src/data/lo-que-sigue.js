// «Lo que sigue» después de reservar o agendar (Alejandro, 20-dic-2026). Lo dibuja LoQueSigue.astro
// en /reservar/listo/ y en /agenda/; cada página elige sus pasos.

const PASO_CORREO = Object.freeze({ titulo: 'Revisa tu correo', texto: 'Te llega la invitación para tu calendario.' });
const PASO_RECORDATORIO = Object.freeze({ titulo: 'Te recordamos tu sesión', texto: 'Te escribimos 24 horas antes.' });
const TEXTO_WHATSAPP = 'Cuéntanos qué quieres lograr, así tu nutricionista llega preparada a tu sesión.';

/** /agenda/ (cita agendada con un link del equipo). @type {ReadonlyArray<{ titulo: string, texto: string }>} */
export const LO_QUE_SIGUE = Object.freeze([
  PASO_CORREO,
  Object.freeze({ titulo: 'Escríbenos por WhatsApp', texto: TEXTO_WHATSAPP }),
  PASO_RECORDATORIO,
]);

// /reservar/listo/ (después del pago). El paso 2 cuadra con el botón «Termina tu registro aquí»
// (Alejandro, 21-dic-2026: «Fusionemos, hagamos el tercero»).
/** @type {ReadonlyArray<{ titulo: string, texto: string }>} */
export const LO_QUE_SIGUE_RESERVA = Object.freeze([
  PASO_CORREO,
  Object.freeze({ titulo: 'Termina tu registro por WhatsApp', texto: TEXTO_WHATSAPP }),
  PASO_RECORDATORIO,
]);

// El botón dorado que va debajo, en /agenda/.
export const BOTON_WHATSAPP = 'Escribir ahora por WhatsApp';
// El de /reservar/listo/ (Alejandro, 16-dic-2026): abre WhatsApp de pacientes con el mensaje de registro.
export const BOTON_REGISTRO = 'Termina tu registro aquí';
