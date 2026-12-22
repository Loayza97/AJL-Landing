// «Continuar» fijo abajo en /reservar/ (Alejandro, 21-dic-2026: después de elegir una opción «tengo que hacer todo
// un scroll down hasta darle continuar»; aprobó el mockup CONTINUAR-FIJO-2026-12-21 sin el texto «Elegiste…»).
// En celular, apenas la persona toca una opción del paso visible (plan, duración o Parejas), aparece una barra con
// «Continuar» pegada al borde inferior. Se esconde mientras el botón de la página está a la vista y al cambiar de
// paso. Tocarla es tocar el botón de la página: misma lógica, misma medición. En el horario la enciende tocar una
// hora, y se apaga si «Continuar» queda desactivado (22-dic-2026).
const SEGUIR = '.rs-paso:not([hidden]) .rs-seguir:not([hidden]), .rs-paso:not([hidden]) .lp-seguir';

export function montarContinuarFijo() {
  if (!('IntersectionObserver' in window)) return;
  const celular = matchMedia('(max-width: 719px)');
  const barra = document.createElement('div');
  barra.className = 'rs-fijo';
  barra.setAttribute('aria-hidden', 'true');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'rs-btn rs-fijo-btn';
  btn.tabIndex = -1; // quien navega con teclado usa el botón de la página
  barra.append(btn);
  document.body.append(barra);

  let real = null;
  let tocado = false;
  let realVisible = true;
  const io = new IntersectionObserver(([e]) => { realVisible = e.isIntersecting; pintar(); });

  function pintar() {
    const on = celular.matches && tocado && real && !real.disabled && !realVisible;
    if (on) btn.textContent = real.textContent; // el botón de la lista de planes cambia de texto con Parejas
    barra.classList.toggle('is-on', on);
  }
  function seguirPaso() {
    const nuevo = document.querySelector(SEGUIR);
    if (nuevo === real) { pintar(); return; }
    if (real) io.unobserve(real);
    real = nuevo;
    tocado = false;
    realVisible = true;
    if (real) { btn.textContent = real.textContent; io.observe(real); }
    pintar();
  }

  btn.addEventListener('click', () => { barra.classList.remove('is-on'); real?.click(); });
  document.addEventListener('change', (e) => {
    if (!e.target.closest?.('.rs-paso:not([hidden]) .rs-ops, .rs-paso:not([hidden]) .rs-op, .rs-paso:not([hidden]) .lp-op')) return;
    seguirPaso();
    tocado = true;
    pintar();
  });
  // En el horario, tocar una hora cuenta como elegir (22-dic-2026): enciende «Continuar» del paso 3.
  document.addEventListener('click', (e) => {
    if (!e.target.closest?.('.rs-paso:not([hidden]) .sel-hora')) return;
    seguirPaso();
    tocado = true;
    pintar();
  });
  // 'disabled': «Continuar» del horario se apaga al cambiar de día o modalidad, y la barra con él.
  new MutationObserver(seguirPaso).observe(document.querySelector('main') ?? document.body,
    { attributes: true, attributeFilter: ['hidden', 'disabled'], subtree: true });
  celular.addEventListener?.('change', pintar);
  seguirPaso();
}
