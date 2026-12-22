// Dibuja la caja de resumen de las pantallas de datos (/reservar/, /agenda/, /suscribirse/):
// a la izquierda qué es y cuándo, a la derecha el precio. Qué va en cada parte lo decide quien llama
// (resumenReserva en src/data/resumen-reserva.js); aquí solo se arma el marcado.

/**
 * @param {{ titulo: string, detalle?: string, precio?: string, sufijo?: string }} r
 * @returns {HTMLDivElement}
 */
export function nodoResumen({ titulo, detalle = '', precio = '', sufijo = '' }) {
  const caja = document.createElement('div');
  caja.className = 'rs-resu';
  const texto = document.createElement('div');
  const b = document.createElement('b');
  b.textContent = titulo;
  texto.append(b);
  if (detalle) { const s = document.createElement('span'); s.textContent = detalle; texto.append(s); }
  caja.append(texto);
  if (precio) {
    const fuerte = document.createElement('strong');
    fuerte.textContent = precio;
    if (sufijo) { const chico = document.createElement('small'); chico.textContent = sufijo; fuerte.append(chico); }
    caja.append(fuerte);
  }
  return caja;
}
