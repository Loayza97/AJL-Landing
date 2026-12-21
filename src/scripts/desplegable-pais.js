// Lista de países con buscador para el WhatsApp (mockup aprobado por Alejandro el 21-dic-2026). Como los otros
// desplegables propios, el <select> se queda oculto y guarda el valor (el ISO del país), y la ventanita nace desde
// el punto del clic (src/scripts/pop.js). Dentro: el buscador y la lista, con los más usados primero.
//
// Accesibilidad: el botón abre un diálogo con un combobox (el buscador) y su listbox; el foco se queda en el
// buscador y aria-activedescendant dice en qué país se está. Teclas: ↓ ↑ Re Pág Av Pág, Enter elige, Esc cierra.
// Con el dedo el foco no va al buscador, para que el teclado del celular no se abra solo.
import { PAISES, PAISES_FRECUENTES, buscarPaises } from '../data/paises.js';
import { abrirPop, cerrarPop, estaAbierto, centroDe } from './pop.js';

const crear = (tag, cls, atributos = {}) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const [k, v] of Object.entries(atributos)) e.setAttribute(k, v);
  return e;
};
const PAGINA = 6;

export function mejorarPais(select) {
  if (select.dataset.mejorado) return;
  select.dataset.mejorado = '1';
  const id = select.id;
  const nombre = select.getAttribute('aria-label') || 'Código de país';

  const caja = crear('div', 'rs-dd');
  const boton = crear('button', 'rs-dd-boton', { type: 'button', id: `${id}-boton`, 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': `${id}-pop` });
  const texto = crear('span', 'rs-dd-texto');
  const flecha = crear('span', 'rs-dd-flecha', { 'aria-hidden': 'true' });
  flecha.textContent = '▼';
  boton.append(texto, flecha);

  const pop = crear('div', 'rs-pop rs-pais', { id: `${id}-pop`, role: 'dialog', 'aria-label': nombre, tabindex: '-1' });
  const buscador = crear('input', 'rs-pais-buscar', {
    type: 'text', id: `${id}-buscar`, placeholder: 'Buscar país o código', 'aria-label': 'Buscar país o código', autocomplete: 'off',
    autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'done', role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'true', 'aria-controls': `${id}-lista`,
  });
  const lista = crear('div', 'rs-pais-lista', { id: `${id}-lista`, role: 'listbox', 'aria-label': 'Países' });
  const aviso = crear('p', 'rs-pais-aviso', { role: 'status' });
  pop.append(buscador, lista, aviso);

  select.before(caja);
  caja.append(boton, pop, select);
  select.hidden = true;
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');

  let ops = [];
  let activa = -1;
  const activar = (i, mover = true) => {
    ops[activa]?.classList.remove('rs-dd-activa');
    activa = i;
    const o = ops[i];
    if (!o) { buscador.removeAttribute('aria-activedescendant'); return; }
    o.classList.add('rs-dd-activa');
    buscador.setAttribute('aria-activedescendant', o.id);
    if (!mover) return;
    const alto = lista.clientHeight;
    if (o.offsetTop < lista.scrollTop) lista.scrollTop = o.offsetTop;
    else if (o.offsetTop + o.offsetHeight > lista.scrollTop + alto) lista.scrollTop = o.offsetTop + o.offsetHeight - alto;
  };
  const fila = ([bandera, pais, codigo, iso]) => {
    const o = crear('div', 'rs-pais-op', { role: 'option', id: `${id}-op-${ops.length}`, 'data-iso': iso });
    // Un país puede salir en los dos grupos: elegido se marca una sola vez.
    o.setAttribute('aria-selected', String(iso === select.value && !ops.some((x) => x.dataset.iso === iso)));
    const n = crear('span');
    n.textContent = `${bandera} ${pais}`;
    const c = crear('span', 'rs-pais-codigo');
    c.textContent = `+${codigo}`;
    o.append(n, c);
    ops.push(o);
    return o;
  };
  const grupo = (titulo, paises) => {
    const g = crear('div', '', { role: 'group', 'aria-label': titulo });
    const t = crear('div', 'rs-pais-titulo', { 'aria-hidden': 'true' });
    t.textContent = titulo;
    g.append(t, ...paises.map(fila));
    return g;
  };
  const pintar = () => {
    const escrito = buscador.value.trim();
    const hallados = buscarPaises(escrito);
    ops = [];
    activa = -1;
    lista.replaceChildren(...(escrito ? hallados.map(fila) : [grupo('Más usados', PAISES_FRECUENTES), grupo('Todos los países', PAISES)]));
    lista.scrollTop = 0;
    lista.hidden = !hallados.length;
    aviso.classList.toggle('rs-solo-lector', hallados.length > 0);
    aviso.textContent = !hallados.length ? 'No encontramos ese país. Prueba con el código, por ejemplo 507.'
      : escrito ? `${hallados.length} ${hallados.length === 1 ? 'país' : 'países'}` : '';
    activar(escrito ? 0 : Math.max(0, ops.findIndex((o) => o.dataset.iso === select.value)));
  };
  const sincronizar = () => {
    texto.textContent = select.options[Math.max(0, select.selectedIndex)]?.textContent.trim() ?? '';
    boton.setAttribute('aria-label', `${nombre}: ${texto.textContent}`);
  };

  const abrir = (punto, conTeclado) => {
    buscador.value = '';
    boton.setAttribute('aria-expanded', 'true');
    abrirPop(pop, punto, caja, () => boton.setAttribute('aria-expanded', 'false'));
    pintar();
    (conTeclado ? buscador : pop).focus({ preventScroll: true });
  };
  const elegir = (o) => {
    if (!o) return;
    const cambio = select.value !== o.dataset.iso;
    select.value = o.dataset.iso;
    sincronizar();
    boton.focus({ preventScroll: true });
    cerrarPop(pop);
    if (cambio) select.dispatchEvent(new Event('change', { bubbles: true }));
  };

  let conDedo = false;
  boton.addEventListener('pointerdown', (e) => { conDedo = e.pointerType === 'touch'; });
  boton.addEventListener('click', (e) => {
    if (estaAbierto(pop)) { cerrarPop(pop); return; }
    abrir(e.detail ? { x: e.clientX, y: e.clientY } : centroDe(boton), !(e.detail && conDedo));
  });
  boton.addEventListener('keydown', (e) => {
    if (estaAbierto(pop) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); abrir(centroDe(boton), true); }
    // Una letra o un número abre la lista y cae ya en el buscador.
    else if (e.key.length === 1 && /[\p{L}\d+]/u.test(e.key)) abrir(centroDe(boton), true);
  });

  // Lo que se escribe en el buscador no es un dato del formulario: no lo ven el ✓ verde ni la medición.
  buscador.addEventListener('input', (e) => { e.stopPropagation(); pintar(); });
  buscador.addEventListener('change', (e) => e.stopPropagation());
  pop.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const paso = { ArrowDown: 1, ArrowUp: -1, PageDown: PAGINA, PageUp: -PAGINA }[e.key];
    if (paso) { e.preventDefault(); if (ops.length) activar(Math.min(ops.length - 1, Math.max(0, activa + paso))); return; }
    if (e.key === 'Enter') { e.preventDefault(); elegir(ops[activa]); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); boton.focus({ preventScroll: true }); cerrarPop(pop); }
  });
  // Elegir con el mouse no le quita el foco al buscador.
  lista.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') e.preventDefault(); });
  lista.addEventListener('mousedown', (e) => e.preventDefault());
  lista.addEventListener('click', (e) => elegir(e.target.closest('[role="option"]')));
  lista.addEventListener('pointermove', (e) => {
    const i = e.pointerType === 'mouse' ? ops.indexOf(e.target.closest('[role="option"]')) : -1;
    if (i >= 0 && i !== activa) activar(i, false);
  });
  caja.addEventListener('focusout', (e) => { if (e.relatedTarget && !caja.contains(e.relatedTarget)) cerrarPop(pop); });

  // El valor puede cambiar por otro lado (el navegador al volver a la página, otro script).
  select.addEventListener('change', sincronizar);
  window.addEventListener('pageshow', sincronizar);
  sincronizar();
}
