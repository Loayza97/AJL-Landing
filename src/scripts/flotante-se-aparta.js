// El botón flotante de WhatsApp se aparta (21-dic-2026) cuando en la franja baja de la pantalla hay
// un botón principal, un botón de enviar o el pie: así no los tapa. Solo en celular; en computadora
// el flotante queda al costado y no tapa nada. Lo usan FloatingWhatsApp.astro (portada) y
// WhatsAppDudas.astro (/reservar/). El estilo del estado apartado (clase `flotante--apartado`) lo
// pone cada componente, con su respeto a «menos movimiento».

export const SELECTORES_QUE_NO_SE_TAPAN = [
  '.rs-btn',
  'button[type="submit"]',
  '.btn-primary',
  '.lp-seguir', // el botón de la lista de planes de la portada (22-dic-2026: el flotante lo tapaba)
  '.cta-final__btn',
  'footer',
].join(', ');

// Franja baja: el 18 % inferior de la pantalla (≈ 150 px en un teléfono de 844 px de alto), algo
// más que lo que ocupa el flotante con su margen.
const FRANJA = '-82% 0px 0px 0px';

export function apartarFlotante(flotante, selectores = SELECTORES_QUE_NO_SE_TAPAN) {
  if (!flotante || !('IntersectionObserver' in window)) return;
  const celular = matchMedia('(max-width: 640px)');
  const enFranja = new Set();
  const observados = new WeakSet();

  const aplicar = () => {
    flotante.classList.toggle('flotante--apartado', celular.matches && enFranja.size > 0);
  };

  const io = new IntersectionObserver((entradas) => {
    for (const e of entradas) {
      if (e.isIntersecting) enFranja.add(e.target);
      else enFranja.delete(e.target);
    }
    aplicar();
  }, { rootMargin: FRANJA });

  const observarNuevos = () => {
    for (const el of document.querySelectorAll(selectores)) {
      // El aviso de cookies también va fijo abajo: sus botones no cuentan (si no, el flotante
      // desaparecería hasta que la persona elija).
      if (observados.has(el) || flotante.contains(el) || el.closest('.cookie-banner')) continue;
      observados.add(el);
      io.observe(el);
    }
    // Lo que salió de la página ya no cuenta.
    for (const el of enFranja) if (!el.isConnected) enFranja.delete(el);
  };

  observarNuevos();
  // La reserva dibuja botones al cambiar de paso: se suman sin volver a recorrer en cada cambio.
  let pendiente = false;
  new MutationObserver(() => {
    if (pendiente) return;
    pendiente = true;
    requestAnimationFrame(() => { pendiente = false; observarNuevos(); aplicar(); });
  }).observe(document.body, { childList: true, subtree: true });
  celular.addEventListener?.('change', aplicar);
}
