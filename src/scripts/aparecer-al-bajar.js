// Animación al bajar (Alejandro, 21-dic-2026: «Y incluye la animación del scroll down» y que esté en todos los pasos, no
// solo en la portada). Lo que todavía está debajo de la pantalla entra con un fundido y sube 18 px al llegar; lo que ya
// se ve o quedó arriba no se toca. En /reservar/ los pasos se muestran y ocultan con `hidden`: al cambiar de paso, se
// vuelve a mirar lo nuevo. Con «menos movimiento» no hace nada.
const SEL = [
  'main section:not(.hero) :is(h2, h3, article, figure, details, video, .pbtn, .btn-primary, .btn-outline, .ap-card, .vt-card)',
  'main section:not(.hero) h2 + p',
  '.rs-op', '.rs-ops > .rs-k', '.rs-consultas', '.rs-forma > h2', '.rs-seguir', '.rs-paso > .rs-nota',
].join(', ');

const vistos = new WeakSet();
let obs = null;

function revisar() {
  const alto = innerHeight;
  const nuevos = [...document.querySelectorAll(SEL)].filter((e) => !vistos.has(e) && !e.closest('dialog')
    && e.offsetHeight && e.getBoundingClientRect().top > alto);
  // Solo el de más afuera: si una tarjeta entra, su título entra con ella.
  for (const e of nuevos.filter((x) => !nuevos.some((y) => y !== x && y.contains(x)))) {
    vistos.add(e);
    e.style.opacity = '0';
    obs.observe(e);
  }
}

function alEntrar(lista) {
  let n = 0;
  for (const q of lista) {
    // Lo que quedó arriba sin pasar por la pantalla (un salto, «volver arriba») se muestra sin animación.
    if (!q.isIntersecting && q.boundingClientRect.top > 0) continue;
    obs.unobserve(q.target);
    q.target.style.opacity = '';
    if (q.isIntersecting) {
      q.target.animate([{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }],
        { duration: 420, delay: Math.min(n++, 3) * 70, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
    }
  }
}

if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  obs = new IntersectionObserver(alEntrar, { rootMargin: '0px 0px -8% 0px' });
  let cola = 0;
  const pronto = () => { cancelAnimationFrame(cola); cola = requestAnimationFrame(() => requestAnimationFrame(revisar)); };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', pronto); else pronto();
  const main = document.querySelector('main');
  if (main) new MutationObserver(pronto).observe(main, { attributes: true, attributeFilter: ['hidden'], subtree: true, childList: true });
}
