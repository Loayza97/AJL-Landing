// ─── Origen de una visita · de qué video o enlace llegó ─────────────────────
// Forma: canal-tipo-palabra-fecha (`ig-reel-paneton-261207`, fecha aammdd).
// Lo usan el navegador (Layout, /guia/, /reservar/) y el servidor. Un origen
// inválido se ignora: nunca deja a nadie sin su guía ni rompe una reserva.
// Convención completa en docs/utms.md.

export const ORIGEN_RE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const MIN = 2;
const MAX = 64;

export function origenValido(o) {
  if (typeof o !== 'string' || o.length < MIN || o.length > MAX) return null;
  return ORIGEN_RE.test(o) ? o : null;
}

// Visita con UTM y sin origen: se traduce uniendo las tres partes presentes.
const limpiar = (s) => (typeof s === 'string' ? s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') : '');
export function origenDeUtm({ source, medium, campaign } = {}) {
  const partes = [source, medium, campaign].map(limpiar).filter(Boolean);
  return origenValido(partes.join('-'));
}
