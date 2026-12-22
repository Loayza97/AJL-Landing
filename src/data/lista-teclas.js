// Teclas de los desplegables propios (tipo de documento y código de país, 21-dic-2026). Sin DOM: lo usa
// src/scripts/desplegable.js. Pruebas: server/reservas/lista-teclas.test.mjs.

// Índice nuevo con una flecha, Inicio/Fin o Re Pág/Av Pág; null si la tecla no mueve. No da la vuelta.
export function moverEnLista(actual, tecla, total) {
  const ultimo = total - 1;
  switch (tecla) {
    case 'ArrowDown': return Math.min(actual + 1, ultimo);
    case 'ArrowUp': return Math.max(actual - 1, 0);
    case 'Home': case 'PageUp': return 0;
    case 'End': case 'PageDown': return ultimo;
    default: return null;
  }
}

// Texto comparable: sin bandera ni símbolos al inicio, sin tildes y en minúsculas.
const base = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^[^\p{L}\p{N}]+/u, '').toLowerCase();

// Siguiente opción (después de `desde`, dando la vuelta) que empieza con `letra`; null si ninguna.
export function buscarPorLetra(textos, desde, letra) {
  const l = base(letra);
  if (!l) return null;
  for (let k = 1; k <= textos.length; k += 1) {
    const i = (desde + k) % textos.length;
    if (base(textos[i]).startsWith(l)) return i;
  }
  return null;
}
