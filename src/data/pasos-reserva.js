// La barra de bolitas de /reservar/ (web remasterizada, 20-dic-2026): Plan · Horario · Datos · Pago.
// Aquí se decide qué bolita toca en cada pantalla; el componente Bolitas.astro solo la dibuja.

/** Pantallas de /reservar/ que llevan barra (el `data-paso` de cada sección). */
/** @typedef {'p1' | 'pp' | 'p2' | 'p3' | 'p4' | 'pt'} PasoReserva */
/** @typedef {'hecho' | 'actual' | 'pendiente'} EstadoBolita */

export const BOLITAS = Object.freeze(['Plan', 'Horario', 'Datos', 'Pago']);

// Elegir el plan y los meses (p1) es la bolita «Plan». Hasta el 22-dic-2026 también lo eran la pantalla del Plan
// Parejas (pp) y la de duración (p2), que ya no existen; siguen en el mapa por si una página en caché las pide.
// «Pago» (4) ocurre en Mercado Pago, salvo con transferencia (21-dic-2026): su pantalla «Transfiere…» (pt) es la 4.
const BOLITA_POR_PASO = new Map([['p1', 1], ['pp', 1], ['p2', 1], ['p3', 2], ['p4', 3], ['pt', 4]]);

/**
 * Número de bolita (1 a 4) de una pantalla, o `null` si la pantalla no existe.
 * @param {PasoReserva | string | null | undefined} paso
 * @returns {1 | 2 | 3 | 4 | null}
 */
export function bolitaDe(paso) {
  return BOLITA_POR_PASO.get(paso) ?? null;
}

/**
 * Las cuatro bolitas con su estado para una pantalla. Con una pantalla desconocida todas quedan
 * pendientes: es preferible una barra vacía a una que diga que vas más adelante de lo cierto.
 * @param {PasoReserva | string | null | undefined} paso
 * @returns {{ n: number, nombre: string, estado: EstadoBolita }[]}
 */
export function estadoBolitas(paso) {
  const actual = bolitaDe(paso);
  return BOLITAS.map((nombre, i) => {
    const n = i + 1;
    /** @type {EstadoBolita} */
    const estado = actual === null || n > actual ? 'pendiente' : n === actual ? 'actual' : 'hecho';
    return { n, nombre, estado };
  });
}
