// Cuenta de un precio hacia su nuevo valor (planes de la portada, 20-dic-2026). Función pura:
// el navegador la llama en cada cuadro de la animación y aquí no hay nada de pantalla.

/**
 * Valor que se muestra cuando la animación lleva `avance` de su recorrido.
 * Arranca rápido y frena al llegar. Con avance 1 (o más) devuelve exactamente `fin`:
 * el precio final nunca queda a medio camino.
 * @param {number} inicio  precio que se ve ahora
 * @param {number} fin     precio al que debe llegar
 * @param {number} avance  de 0 (empieza) a 1 (terminó)
 * @returns {number} entero en soles
 */
export function valorEnConteo(inicio, fin, avance) {
  if (!(avance < 1)) return fin; // incluye NaN: ante la duda, el precio verdadero
  if (avance <= 0) return inicio;
  return Math.round(inicio + (fin - inicio) * (1 - Math.pow(1 - avance, 3)));
}

// Cuánto dura la cuenta, en milisegundos.
export const DURACION_CONTEO_MS = 450;
