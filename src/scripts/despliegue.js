// Desplegables de la lista de planes (22-dic-2026). El estilo vive una sola vez en global.css (`.desp`).
const quieto = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const ms = (v) => (v.trim().endsWith('ms') ? parseFloat(v) : parseFloat(v) * 1000) || 0;
export const duracion = (abrir) => (quieto() ? 0
  : ms(getComputedStyle(document.documentElement).getPropertyValue(abrir ? '--desp-abrir' : '--desp-cerrar')));

/** Abre o cierra un panel `.desp` y deja `aria-expanded` del botón que lo controla al día. */
export function poner(panel, abrir, boton) {
  if (!panel) return;
  panel.classList.toggle('is-on', abrir);
  boton?.setAttribute('aria-expanded', String(abrir));
}

/** Mientras algo de arriba crece o se encoge, el elemento tocado se queda en el mismo punto de la pantalla.
 *  Si la persona mueve la página, se suelta. */
export function sostener(el, tiempo = duracion(true) + 60) {
  if (!el) return;
  const y0 = el.getBoundingClientRect().top;
  const fin = performance.now() + tiempo;
  let suelto = false;
  const soltar = () => { suelto = true; };
  const ev = ['wheel', 'touchstart', 'keydown'];
  ev.forEach((e) => addEventListener(e, soltar, { once: true, passive: true }));
  const paso = () => {
    if (suelto) return;
    const d = el.getBoundingClientRect().top - y0;
    if (Math.abs(d) > 0.5) scrollBy({ top: d, behavior: 'instant' }); // la página tiene scroll suave: aquí no
    if (performance.now() < fin) requestAnimationFrame(paso);
    else ev.forEach((e) => removeEventListener(e, soltar));
  };
  paso();
}
