// «Lo que sigue» después de reservar o agendar (Alejandro, 20-dic-2026). Lo dibuja LoQueSigue.astro
// en /reservar/listo/ y en /agenda/.

/** @type {ReadonlyArray<{ titulo: string, texto: string }>} */
export const LO_QUE_SIGUE = Object.freeze([
  { titulo: 'Revisa tu correo', texto: 'Te llega la invitación para tu calendario.' },
  { titulo: 'Escríbenos por WhatsApp', texto: 'Cuéntanos qué quieres lograr, así tu nutricionista llega preparada a tu sesión.' },
  { titulo: 'Te recordamos tu sesión', texto: 'Te escribimos 24 horas antes.' },
]);

// El botón dorado que va debajo.
export const BOTON_WHATSAPP = 'Escribir ahora por WhatsApp';
