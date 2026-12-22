// Animación al bajar (Alejandro, 21-dic-2026: «Y incluye la animación del scroll down» y que esté en todos los pasos, no
// solo en la portada). Lo que todavía está debajo de la pantalla entra con un fundido y sube 18 px al llegar; lo que ya
// se ve o quedó arriba no se toca. En /reservar/ los pasos se muestran y ocultan con `hidden`: al cambiar de paso, se
// vuelve a mirar lo nuevo. Con «menos movimiento» no hace nada.
// Todo lo que se lee o se toca, en todas las páginas (Alejandro, 21-dic-2026: «tenemos que poner animación scroll
// down a todo»). Si un bloque y algo de adentro califican, entra el bloque entero (ver «el de más afuera»).
const SEL = ':is(main, section) :is(h2, h3, h4, p, li, img, figure, video, table, details, article, blockquote, '
  + '.pbtn, .btn-primary, .btn-outline, .ap-card, .vt-card, .rs-op, .rs-ops > .rs-k, .rs-consultas, .rs-seguir, .rs-campo, .rs-check)';
// Nunca: la primera pantalla, la cabecera, el pie, los avisos y ventanas, ni lo que está dentro de un botón o una fila.
// Las ideas de la franja tampoco: ahí lo que se anima es el check (IncluyenFranja.astro).
const FUERA = '.hero, header, footer, dialog, .cookie-banner, [aria-hidden="true"], .rs-pop, .if-ideas, .il-lista';

const vistos = new WeakSet();
const pendientes = new Set();
let obs = null;

function revisar() {
  const alto = innerHeight;
  const nuevos = [...document.querySelectorAll(SEL)].filter((e) => !vistos.has(e) && !e.closest(FUERA)
    && e.offsetHeight && e.getBoundingClientRect().top > alto);
  // Solo el de más afuera: si una tarjeta entra, su título entra con ella.
  for (const e of nuevos.filter((x) => !nuevos.some((y) => y !== x && y.contains(x)))) {
    vistos.add(e);
    e.style.opacity = '0';
    pendientes.add(e);
    obs.observe(e);
  }
}

function alEntrar(lista) {
  let n = 0;
  for (const q of lista) {
    // Lo que quedó arriba sin pasar por la pantalla (un salto, «volver arriba») se muestra sin animación.
    if (!q.isIntersecting && q.boundingClientRect.top > 0) continue;
    obs.unobserve(q.target);
    pendientes.delete(q.target);
    q.target.style.opacity = '';
    if (q.isIntersecting) {
      q.target.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }],
        { duration: 360, delay: Math.min(n++, 3) * 45, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
    }
  }
}

// Red de seguridad: algo que nunca «entra» (una pestaña que se cambió, el final de la página) no puede quedar
// invisible. Al bajar, lo que ya está por encima del borde inferior o dejó de verse se muestra sin animación.
function soltarLoPasado() {
  for (const e of pendientes) {
    const r = e.getBoundingClientRect();
    if (!e.offsetHeight || r.top < innerHeight) { obs.unobserve(e); pendientes.delete(e); e.style.opacity = ''; }
  }
}

if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  obs = new IntersectionObserver(alEntrar, { rootMargin: '0px 0px 4% 0px' });
  let cola = 0;
  const pronto = () => { cancelAnimationFrame(cola); cola = requestAnimationFrame(() => requestAnimationFrame(revisar)); };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', pronto); else pronto();
  let quieto = 0;
  addEventListener('scroll', () => { clearTimeout(quieto); quieto = setTimeout(soltarLoPasado, 150); }, { passive: true });
  // La portada no tiene <main>: se mira todo el body.
  new MutationObserver(pronto).observe(document.body, { attributes: true, attributeFilter: ['hidden'], subtree: true, childList: true });
}
