// Ventanitas que nacen desde el punto del clic: el teclado de la fecha de nacimiento y la lista de los
// desplegables propios (21-dic-2026). Crecen en 140 ms desde ese punto (escala .85 → 1 y opacidad, en
// src/styles/campos-propios.css); si se abren con el teclado, desde el centro del campo. Se cierran con
// un clic afuera de su dueño o con Esc. La animación se apaga con «menos movimiento» (solo CSS).
const abiertos = new Map(); // pop → { dueno, alCerrar }

export const estaAbierto = (pop) => abiertos.has(pop);

export function centroDe(el) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

let escuchando = false;
function escuchar() {
  if (escuchando) return;
  escuchando = true;
  document.addEventListener('pointerdown', (e) => {
    for (const [pop, { dueno }] of abiertos) if (!dueno.contains(e.target)) cerrarPop(pop);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarPops(); });
}

// `punto` en coordenadas de la pantalla; `dueno` es lo que no cuenta como «afuera» (el campo y la ventanita).
// El pop va con position: absolute dentro de su dueño; su caja sin transformar (offsetLeft/Top) da el origen.
export function abrirPop(pop, punto, dueno, alCerrar) {
  escuchar();
  cerrarPops(pop);
  const padre = pop.offsetParent;
  if (padre && punto) {
    const r = padre.getBoundingClientRect();
    pop.style.transformOrigin = `${Math.round(punto.x - r.left - pop.offsetLeft)}px ${Math.round(punto.y - r.top - pop.offsetTop)}px`;
  }
  pop.classList.add('rs-pop--abierto');
  abiertos.set(pop, { dueno, alCerrar });
}

export function cerrarPop(pop) {
  const a = abiertos.get(pop);
  if (!a) return;
  abiertos.delete(pop);
  pop.classList.remove('rs-pop--abierto');
  a.alCerrar?.();
}

export function cerrarPops(excepto) {
  for (const pop of [...abiertos.keys()]) if (pop !== excepto) cerrarPop(pop);
}
