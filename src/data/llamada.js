// ─── Página previa a la videollamada y lista de espera de la clase (prototipo, 25-dic-2026) ─────
// Orden de la página: video → formulario corto → horario → confirmación con la tarea previa.
// Quien ya respondió «Quiero mi plan» pasa del video al horario.

// Video de la página previa. Mientras sea null no se muestra nada de él: ni hueco ni aviso.
// Cuando exista: { src: '/video/llamada.mp4', poster: '/video/llamada.jpg' }.
export const VIDEO_LLAMADA = null;

export const CONTENIDO_LLAMADA = {
  que: 'Una videollamada gratuita de 30 minutos con Alejandro Loayza, Jefe de Nutrición de AJL. Nos cuentas qué has intentado, cómo comes hoy y qué es lo que más te cuesta.',
};

// Bloque bajo el calendario y en la página previa.
export const DIAGNOSTICO_LLAMADA = {
  titulo: 'Tu diagnóstico, en 30 minutos',
  pasos: [
    'Revisamos tu caso para entender tus objetivos y retos.',
    'Identificamos qué te está frenando: qué ya intentaste y por qué no funcionó.',
    'Resolvemos tus dudas para que entiendas paso a paso cómo debería verse un proceso exitoso.',
  ],
  cierre: 'Es una llamada de diagnóstico, no una consulta. Ven con 30 minutos sin interrupciones y con ganas de hablar en serio de tu caso.',
};

// Testimonios ya publicados en /testimonios/ (slugs de src/data/testimonios.js).
export const TESTIMONIOS_LLAMADA = ['belinda', 'joseph', 'solange'];

// Lista de espera de la clase: las 3 guías gratis que se ofrecen en la confirmación. Vacío = oculto.
// Cada una: { titulo, href }.
export const GUIAS_CLASE = [];

export const AVISO_LLAMADA = 'Al continuar aceptas la Política de Privacidad y que te escribamos por correo y WhatsApp sobre tu videollamada.';
// Lista de espera: lo que lee ANTES de anotarse, también con un toque. Se guarda el texto que leyó y cuándo.
export const AVISO_CLASE = 'Te escribiremos por correo o WhatsApp cuando abramos la clase.';
// Quien llega sin enlace todavía no aceptó la política: se le suma esta frase.
export const AVISO_CLASE_DIRECTO = `${AVISO_CLASE} Al anotarte aceptas la Política de Privacidad.`;
export const VERSION_LLAMADA = 'llamada-2026-12-25'; // versión de AVISO_LLAMADA
export const VERSION_CLASE = 'clase-2026-12-25'; // versión de AVISO_CLASE
export const VERSION_CLASE_DIRECTO = 'clase-directo-2026-12-25'; // versión de AVISO_CLASE_DIRECTO
// Bajo «Confirmar mi llamada». Al agendar se guarda como un permiso, con su versión (lead_permisos).
// agenda-2026-12-26: «Al confirmar, aceptas que te escribamos por WhatsApp sobre tu llamada.»
// agenda-2026-12-28b: el texto de abajo. La política (2.9) nombra los medios y limita el uso a esa videollamada.
// Quien agendó con una versión anterior la conserva.
export const AVISO_AGENDA = 'Al confirmar, aceptas que te contactemos sobre tu videollamada.';
export const VERSION_AGENDA = 'agenda-2026-12-28b';

export const EDAD_MIN = 10;
export const EDAD_MAX = 100;
export function edadDe(texto) {
  const n = Number(String(texto ?? '').trim());
  return Number.isInteger(n) && n >= EDAD_MIN && n <= EDAD_MAX ? n : null;
}
