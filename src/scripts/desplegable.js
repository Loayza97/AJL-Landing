// Desplegables propios (21-dic-2026): el tipo de documento, y el código de país, que además lleva buscador
// (src/scripts/desplegable-pais.js). La lista nace desde el punto del clic (src/scripts/pop.js), con la misma animación que el teclado de la fecha.
//
// Cada <select data-desplegable> se queda en la página, oculto, y sigue siendo el que guarda el valor: los
// scripts lo leen igual que antes y reciben su `change`. Encima va un botón con el patrón «combobox de
// solo elegir» (WAI-ARIA APG): role="combobox" + listbox con role="option", aria-activedescendant.
// Teclas: ↓ ↑ Inicio Fin Re Pág Av Pág, Enter o Espacio para elegir, Esc para cerrar, Tab elige y sigue,
// y una letra salta a la opción que empieza con ella (src/data/lista-teclas.js).
import { moverEnLista, buscarPorLetra } from '../data/lista-teclas.js';
import { mejorarPais } from './desplegable-pais.js';
import { abrirPop, cerrarPop, estaAbierto, centroDe } from './pop.js';

let cuenta = 0;
const crear = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };

export function mejorarDesplegables(raiz = document) {
  raiz.querySelectorAll('select[data-desplegable]').forEach((s) => (s.dataset.desplegable === 'pais' ? mejorarPais(s) : mejorar(s)));
}

function mejorar(select) {
  if (select.dataset.mejorado) return;
  select.dataset.mejorado = '1';
  const id = select.id || `dd-${++cuenta}`;
  const nombre = select.getAttribute('aria-label') || '';
  const textos = [...select.options].map((o) => o.textContent.trim());

  const caja = crear('div', 'rs-dd');
  const boton = crear('button', 'rs-dd-boton');
  boton.type = 'button';
  boton.id = `${id}-boton`;
  boton.setAttribute('role', 'combobox');
  boton.setAttribute('aria-haspopup', 'listbox');
  boton.setAttribute('aria-expanded', 'false');
  boton.setAttribute('aria-controls', `${id}-lista`);
  if (nombre) boton.setAttribute('aria-label', nombre);
  const texto = crear('span', 'rs-dd-texto');
  const flecha = crear('span', 'rs-dd-flecha');
  flecha.setAttribute('aria-hidden', 'true');
  flecha.textContent = '▼';
  boton.append(texto, flecha);

  const lista = crear('ul', 'rs-pop rs-dd-lista');
  lista.id = `${id}-lista`;
  lista.setAttribute('role', 'listbox');
  lista.tabIndex = -1;
  if (nombre) lista.setAttribute('aria-label', nombre);
  const ops = textos.map((t, i) => {
    const li = crear('li');
    li.id = `${id}-op-${i}`;
    li.setAttribute('role', 'option');
    li.dataset.i = String(i);
    li.textContent = t;
    return li;
  });
  lista.append(...ops);

  select.before(caja);
  caja.append(boton, lista, select);
  select.hidden = true;
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');

  let activa = 0;
  const pintarActiva = () => {
    ops.forEach((o, i) => o.classList.toggle('rs-dd-activa', i === activa));
    boton.setAttribute('aria-activedescendant', ops[activa].id);
    const o = ops[activa];
    if (o.offsetTop < lista.scrollTop) lista.scrollTop = o.offsetTop;
    else if (o.offsetTop + o.offsetHeight > lista.scrollTop + lista.clientHeight) lista.scrollTop = o.offsetTop + o.offsetHeight - lista.clientHeight;
  };
  const sincronizar = () => {
    const i = Math.max(0, select.selectedIndex);
    texto.textContent = textos[i] ?? '';
    ops.forEach((o, k) => o.setAttribute('aria-selected', String(k === i)));
  };
  const alCerrar = () => { boton.setAttribute('aria-expanded', 'false'); boton.removeAttribute('aria-activedescendant'); };
  const abrir = (punto) => {
    activa = Math.max(0, select.selectedIndex);
    boton.setAttribute('aria-expanded', 'true');
    abrirPop(lista, punto, caja, alCerrar);
    pintarActiva();
  };
  const cerrar = () => cerrarPop(lista);
  const elegir = (i) => {
    const cambio = select.selectedIndex !== i;
    select.selectedIndex = i;
    sincronizar();
    cerrar();
    if (cambio) select.dispatchEvent(new Event('change', { bubbles: true }));
  };

  // Con el mouse o el dedo: nace desde el punto tocado. Un clic de teclado (detail 0) no llega aquí:
  // Enter y Espacio se manejan en keydown.
  boton.addEventListener('click', (e) => {
    if (estaAbierto(lista)) { cerrar(); return; }
    abrir(e.detail ? { x: e.clientX, y: e.clientY } : centroDe(boton));
  });
  // Elegir en la lista no le quita el foco al botón.
  lista.addEventListener('pointerdown', (e) => e.preventDefault());
  lista.addEventListener('click', (e) => {
    const li = e.target.closest('[role="option"]');
    if (li) { boton.focus(); elegir(Number(li.dataset.i)); }
  });
  lista.addEventListener('pointermove', (e) => {
    const li = e.target.closest('[role="option"]');
    if (li && Number(li.dataset.i) !== activa) { activa = Number(li.dataset.i); ops.forEach((o, i) => o.classList.toggle('rs-dd-activa', i === activa)); boton.setAttribute('aria-activedescendant', li.id); }
  });

  boton.addEventListener('keydown', (e) => {
    const abierta = estaAbierto(lista);
    const total = ops.length;
    if (!abierta) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); abrir(centroDe(boton)); return; }
      if (e.key.length === 1 && /\p{L}|\d/u.test(e.key)) {
        e.preventDefault();
        abrir(centroDe(boton));
        const i = buscarPorLetra(textos, activa, e.key);
        if (i != null) { activa = i; pintarActiva(); }
      }
      return;
    }
    const nuevo = moverEnLista(activa, e.key, total);
    if (nuevo != null) { e.preventDefault(); activa = nuevo; pintarActiva(); return; }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); elegir(activa); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrar(); return; }
    if (e.key === 'Tab') { elegir(activa); return; }
    if (e.key.length === 1 && /\p{L}|\d/u.test(e.key)) {
      const i = buscarPorLetra(textos, activa, e.key);
      if (i != null) { activa = i; pintarActiva(); }
    }
  });
  boton.addEventListener('blur', (e) => { if (!caja.contains(e.relatedTarget)) cerrar(); });

  // El valor puede cambiar por otro lado (el navegador al volver a la página, otro script).
  select.addEventListener('change', sincronizar);
  window.addEventListener('pageshow', sincronizar);
  sincronizar();
}
