// «¿Quisiste decir ana@gmail.com?» debajo de un campo de correo (25-dic-2026). No bloquea: se toca
// para corregir, o se sigue igual. Reglas en src/data/sugerir-correo.js.
import { sugerirCorreo } from '../data/sugerir-correo.js';

export function vigilarSugerencia(input) {
  if (!input) return;
  const aviso = document.createElement('p');
  aviso.className = 'pd-sugerencia';
  aviso.setAttribute('aria-live', 'polite');
  aviso.hidden = true;
  input.closest('.rs-campo, label, div')?.after(aviso);
  let espera;
  let actual = null;
  const revisar = () => {
    const s = sugerirCorreo(input.value);
    if (s === actual) return; // misma sugerencia: no se redibuja (un toque en curso no se pierde)
    actual = s;
    aviso.replaceChildren();
    aviso.hidden = !s;
    if (!s) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = s;
    b.addEventListener('mousedown', (e) => e.preventDefault()); // el campo no pierde el foco al tocarla
    b.addEventListener('click', () => {
      input.value = s;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      aviso.hidden = true;
      actual = null;
      input.focus();
    });
    aviso.append('¿Quisiste decir ', b, '?');
  };
  input.addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(revisar, 700); });
  input.addEventListener('blur', revisar);
}
