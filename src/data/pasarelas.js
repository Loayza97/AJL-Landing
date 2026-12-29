// Lo que la página, el panel y el servidor necesitan saber de las dos pasarelas (29-dic-2026).
export const esCulqi = (r) => r?.pasarela === 'culqi';
export const nombrePasarela = (r) => (esCulqi(r) ? 'Culqi' : 'Mercado Pago');
// Yape en Culqi llega hasta S/2000 por pago (su guía).
const TOPE_YAPE_CULQI = 200000;
export const culqiConYape = (montoCentimos) => montoCentimos <= TOPE_YAPE_CULQI;
