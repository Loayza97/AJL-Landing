// El ✓ verde de los campos (componente Campo.astro). Mira cada campo cuando la persona escribe, cuando
// cambia la lista de al lado (tipo de documento, país) y al volver a la página, por si el navegador
// rellenó solo. Qué cuenta como válido lo decide campoValido (src/data/campo-valido.js).
import { campoValido } from '../data/campo-valido.js';

function revisar(campo) {
  const entrada = campo.querySelector('.rs-in-caja input'); // no el buscador de la lista de países
  if (!entrada) return;
  campo.classList.toggle('rs-campo--ok', campoValido(campo.dataset.regla, entrada.value, campo.querySelector('select')?.value));
}

/** @param {Document | HTMLElement} raiz */
export function vigilarCampos(raiz = document) {
  const todos = () => raiz.querySelectorAll('.rs-campo[data-regla]').forEach(revisar);
  const alCambiar = (e) => { const campo = e.target.closest?.('.rs-campo[data-regla]'); if (campo) revisar(campo); };
  raiz.addEventListener('input', alCambiar);
  raiz.addEventListener('change', alCambiar);
  window.addEventListener('pageshow', todos);
  todos();
  return todos; // para quien rellena campos por código
}
