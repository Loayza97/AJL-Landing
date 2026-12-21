// La caja «DD / MM / AAAA» de la fecha de nacimiento (FechaNacimiento.astro) con su teclado de números
// propio (21-dic-2026). Cada parte salta sola a la siguiente al completarse y Backspace vuelve atrás.
// En pantallas táctiles los campos llevan inputmode="none" (no sale el teclado del teléfono: se usa el
// propio); en computadora, inputmode="numeric" y funciona el teclado físico. El teclado nace desde el punto
// del clic (src/scripts/pop.js) y se cierra con «Listo», un clic afuera o Esc.
// Lo que se manda al servidor sale de armarFecha (src/data/fecha-nacimiento.js): AAAA-MM-DD, como antes.
import { LARGOS, armarFecha, estadoFecha, fechaLegible, teclear } from '../data/fecha-nacimiento.js';
import { abrirPop, cerrarPop, estaAbierto, centroDe } from './pop.js';

const tactil = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const PARTES = ['dia', 'mes', 'anio'];

/** Las tres partes de la caja `id` (sin #), como las lee armarFecha. */
export const partesDe = (id) => PARTES.map((s) => document.getElementById(`${id}-${s}`)?.value ?? '');
export const fechaDe = (id) => armarFecha(...partesDe(id));

/** Activa o desactiva (gris, sin foco) la caja: «¿Para quién es la sesión?» la deja apagada hasta elegir. */
export function ponerFechaActiva(caja, activa) {
  caja.classList.toggle('rs-fn--off', !activa);
  caja.querySelectorAll('input').forEach((i) => { i.disabled = !activa; });
  if (!activa) { const tec = caja.querySelector('.rs-fn-tec'); if (tec) cerrarPop(tec); }
}

export function mejorarFechas(raiz = document) {
  raiz.querySelectorAll('[data-fecha]').forEach(montar);
}

function montar(caja) {
  if (caja.dataset.montada) return;
  caja.dataset.montada = '1';
  const cs = PARTES.map((s) => caja.querySelector(`#${caja.id}-${s}`));
  const tec = caja.querySelector('.rs-fn-tec');
  const estado = caja.querySelector('.rs-fn-estado');
  let act = 0;
  const modo = tactil() ? 'none' : 'numeric';
  cs.forEach((i) => { i.inputMode = modo; });

  const pintar = () => {
    const e = estadoFecha(...cs.map((i) => i.value));
    caja.dataset.estado = e;
    estado.textContent = e === 'valida' ? `✓ ${fechaLegible(armarFecha(...cs.map((i) => i.value)))}` : e === 'invalida' ? 'Esa fecha no existe' : '';
  };
  // Avisa a quien escucha (✓, conteos, casilla del tutor) como si la persona hubiera escrito.
  const avisar = (i) => i.dispatchEvent(new Event('input', { bubbles: true }));
  const alFinal = (i) => { try { i.setSelectionRange(i.value.length, i.value.length); } catch {} };
  const ir = (k) => { act = k; cs[k].focus(); alFinal(cs[k]); };
  const abrir = (punto) => { if (!estaAbierto(tec)) abrirPop(tec, punto, caja); };

  cs.forEach((inp, k) => {
    inp.addEventListener('pointerdown', (e) => { act = k; abrir({ x: e.clientX, y: e.clientY }); });
    inp.addEventListener('focus', () => { act = k; abrir(centroDe(inp)); });
    inp.addEventListener('input', (e) => {
      const limpio = inp.value.replace(/\D/g, '').slice(0, LARGOS[k]);
      if (limpio !== inp.value) inp.value = limpio;
      // Teclado físico: al completar la parte, salta a la siguiente (el propio lo hace en teclear).
      if (e.isTrusted && limpio.length === LARGOS[k] && cs[k + 1]) ir(k + 1);
      pintar();
    });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !inp.value && k > 0) {
        e.preventDefault();
        cs[k - 1].value = cs[k - 1].value.slice(0, -1);
        ir(k - 1);
        avisar(cs[k - 1]);
      } else if (['/', '-', '.', ' '].includes(e.key)) {
        // «5/3/1990» escrito de corrido: la barra pasa a la parte siguiente.
        e.preventDefault();
        if (inp.value && cs[k + 1]) ir(k + 1);
      } else if (e.key === 'ArrowLeft' && k > 0 && inp.selectionStart === 0) {
        e.preventDefault(); ir(k - 1);
      } else if (e.key === 'ArrowRight' && cs[k + 1] && inp.selectionStart === inp.value.length) {
        e.preventDefault(); ir(k + 1);
      }
    });
  });

  // Fuera de la caja: cierra el teclado y completa con 0 un día o un mes de una cifra («5» → «05»).
  caja.addEventListener('focusout', (e) => {
    if (caja.contains(e.relatedTarget)) return;
    cerrarPop(tec);
    for (const i of cs.slice(0, 2)) if (/^[1-9]$/.test(i.value)) { i.value = `0${i.value}`; avisar(i); }
  });

  // Tocar el teclado no le quita el foco al campo (así no parpadea el cursor ni se cierra).
  tec.addEventListener('pointerdown', (e) => e.preventDefault());
  tec.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tecla]');
    if (!b) return;
    if (b.dataset.tecla === 'listo') { cerrarPop(tec); cs[act].blur(); return; }
    const antes = cs.map((i) => i.value);
    const r = teclear(antes, act, b.dataset.tecla);
    cs.forEach((i, k) => { i.value = r.partes[k]; });
    ir(r.actual);
    cs.forEach((i, k) => { if (i.value !== antes[k]) avisar(i); });
    pintar();
  });

  pintar();
}
