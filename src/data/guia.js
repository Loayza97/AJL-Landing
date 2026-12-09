// ─── Página de guías · textos de permiso y reglas de los datos ──────────────
// Los usan la página /guia/ y el servidor (/api/guia). El texto exacto que vio
// la persona se guarda con su versión, como el del boletín.

export const VERSION_PERMISOS = 'v2026-12-09';
export const AVISO_GUIA = 'Al continuar confirmas que tienes 14 años o más y aceptas la Política de Privacidad.';
export const NOVEDADES_GUIA = 'Quiero recibir novedades y promociones de AJL Nutrición por WhatsApp y correo.';

// Las dos preguntas de un toque. Ninguna de salud.
export const PREGUNTAS = [
  { id: 'interes', texto: '¿Qué te interesa más ahora?', opciones: [
    ['solo_guia', 'Solo la guía'], ['taller', 'Un taller grupal'], ['plan', 'Un plan personalizado']] },
  { id: 'cuando', texto: '¿Cuándo te gustaría empezar?', opciones: [
    ['este_mes', 'Este mes'], ['1_3_meses', 'En 1 a 3 meses'], ['no_se', 'Todavía no lo sé']] },
];

// Mismas reglas que la reserva (validar-datos.js), sin documento ni fecha de nacimiento.
export const NOMBRE_RE = /^(?=.*\p{L})[\p{L}\p{M}' .-]{2,60}$/u;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const limpiarNombre = (s) => (typeof s === 'string' ? s.trim().replace(/\s+/g, ' ') : '');
export const nombreValido = (s) => NOMBRE_RE.test(limpiarNombre(s));
export const limpiarEmail = (s) => (typeof s === 'string' ? s.trim().toLowerCase() : '');
export const emailValido = (s) => { const e = limpiarEmail(s); return e.length <= 254 && EMAIL_RE.test(e); };

// WhatsApp ya armado con +código (telefonoCompleto). Perú: 9 dígitos que empiezan en 9.
export function whatsappValido(numero) {
  if (typeof numero !== 'string') return false;
  if (numero.startsWith('+51')) return /^\+519\d{8}$/.test(numero);
  return /^\+\d{9,15}$/.test(numero);
}
