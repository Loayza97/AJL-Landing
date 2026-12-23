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

// Lo que tapa el borde de abajo: los flotantes de WhatsApp, la barra fija de «Continuar» y el aviso de cookies.
const TAPAN = '.wa-float, .wd, .rs-fijo.is-on, .cookie-banner';
const ARRIBA = 16;   // el botón tocado nunca queda más arriba que esto
const ASOMA = 120;   // en «asoma», cuánto del contenido se deja ver
function bordeAbajo() {
  const vh = window.visualViewport?.height ?? innerHeight; // sin la barra del navegador
  let b = vh - 12;
  document.querySelectorAll(TAPAN).forEach((e) => {
    const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
    if (r.height && r.top < vh && r.bottom > vh - 220 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0.1) b = Math.min(b, r.top - 8);
  });
  return b;
}

/** Ejecuta `accion` (abrir o cerrar) y, mientras dura, mueve la página para que el botón tocado quede donde
 *  corresponde: quieto al cerrar o si algo de arriba cambia de alto; y, al abrir cerca del borde de abajo, la
 *  página sube a la par de la apertura lo necesario («justo») o un poco («asoma»), sin que el botón salga por
 *  arriba. Si la persona toca, desliza o usa el teclado, se suelta. */
export function mover(boton, panel, accion, modo = 'asoma') {
  if (!boton) { accion(); return; }
  const y0 = boton.getBoundingClientRect().top;
  accion();
  const abre = !!panel?.classList.contains('is-on');
  const altoFinal = () => (abre ? (panel.firstElementChild?.scrollHeight ?? 0) : 0);
  const rel = abre ? panel.getBoundingClientRect().top - boton.getBoundingClientRect().top : 0;
  const abajo = bordeAbajo();
  // El alto final puede crecer en los primeros cuadros (filas que se pintan después): se recalcula y nunca baja.
  let sube = 0;
  const calcular = (h) => {
    if (!abre || modo === 'nada' || !h) return;
    const quiere = modo === 'asoma' ? Math.min(h, ASOMA) : h;
    sube = Math.max(sube, Math.min(y0 + rel + quiere + 12 - abajo, y0 - ARRIBA));
  };
  const ir = (p) => {
    const d = boton.getBoundingClientRect().top - (y0 - sube * p);
    if (Math.abs(d) > 0.5) scrollBy({ top: d, behavior: 'instant' }); // la página tiene scroll suave: aquí no
  };
  if (quieto()) { requestAnimationFrame(() => { calcular(altoFinal()); ir(1); }); return; }
  const fin = performance.now() + duracion(true) + 80;
  let suelto = false;
  const soltar = () => { suelto = true; };
  const ev = ['wheel', 'touchstart', 'keydown'];
  ev.forEach((e) => addEventListener(e, soltar, { once: true, passive: true }));
  const paso = () => {
    if (suelto) return;
    const h = altoFinal(); calcular(h);
    ir(h ? Math.min(1, panel.getBoundingClientRect().height / h) : 1);
    if (performance.now() < fin) requestAnimationFrame(paso);
    else ev.forEach((e) => removeEventListener(e, soltar));
  };
  paso();
}
