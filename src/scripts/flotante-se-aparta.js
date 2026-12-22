// El botón flotante de WhatsApp se aparta (21-dic-2026) cuando en la franja baja de la pantalla hay
// un botón principal, un botón de enviar o el pie: así no los tapa. En celular esos botones van de
// borde a borde y siempre quedarían debajo; en pantallas más anchas solo se aparta ante lo que llega
// hasta su esquina (22-dic-2026: el botón de la lista de planes en la columna derecha, y el pie, cuyo
// aviso legal tapaba al final de la página). Lo usan FloatingWhatsApp.astro (portada) y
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

  // ¿Quedaría debajo del flotante? En celular, siempre. En pantallas más anchas se compara de lado a
  // lado: solo cuenta lo que llega hasta la esquina donde está el flotante.
  const loTaparia = (el) => {
    if (celular.matches) return true;
    const f = flotante.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.right > f.left && r.left < f.right;
  };

  const aplicar = () => {
    let tapa = false;
    for (const el of enFranja) if (loTaparia(el)) { tapa = true; break; }
    flotante.classList.toggle('flotante--apartado', tapa);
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
  // Al cambiar el ancho de la ventana cambia qué queda debajo.
  let midiendo = false;
  addEventListener('resize', () => {
    if (midiendo) return;
    midiendo = true;
    requestAnimationFrame(() => { midiendo = false; aplicar(); });
  }, { passive: true });
}
