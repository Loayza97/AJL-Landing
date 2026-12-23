import { poner, mover, duracion } from './despliegue.js';
// Lista de planes (ListaPlanes.astro): la misma en la portada y en el paso 1 de /reservar/ (Alejandro, 22-dic-2026).
// Una sola barra «1 mes · 3 meses · 6 meses» cambia el precio de todas las filas; «Planes para venir de a dos» es una
// fila que se abre y muestra las opciones de Parejas de esa duración. Un solo «Continuar» para lo marcado.
//   - Parejas existe en 1 y 3 meses: al abrirlo con 6 meses la barra pasa sola a 3; con 6 meses y el grupo abierto
//     se avisa y la elección vuelve al plan recomendado.
//   - En la portada «Continuar» es un enlace a /reservar/ con el plan y los meses; en la reserva, `alSeguir` recibe
//     la elección y la página sigue sin recargar.
import { valorEnConteo, DURACION_CONTEO_MS } from '../data/conteo.js';

const MESES_PAREJA = [1, 3];
const etiqueta = (m) => (m === 1 ? '1 mes' : `${m} meses`);

/**
 * @param {HTMLElement} root  el `[data-lp]` de ListaPlanes.astro
 * @returns {{ eleccion: () => { tipo: 'individual' | 'pareja', id: string, meses: number } | null,
 *   elegir: (e: { plan?: string, meses?: number, parejas?: boolean }) => void, alSeguir: (fn: Function) => void } | null}
 */
export function montarListaPlanes(root) {
  if (!root) return null;
  if (root._lp) return root._lp;
  const quieto = matchMedia('(prefers-reduced-motion: reduce)');
  const seg = root.querySelector('.lp-seg');
  const ind = seg.querySelector('.lp-seg-ind');
  const botones = [...seg.querySelectorAll('button[data-lp-meses]')];
  const MESES = botones.map((b) => Number(b.dataset.lpMeses));
  const radios = [...root.querySelectorAll('input[type=radio][data-tipo]')];
  const fam = root.querySelector('[data-lp-fam]');
  const panel = root.querySelector('[data-lp-famdet]');
  const nota6 = root.querySelector('[data-lp-nota6]');
  const seguir = root.querySelector('[data-lp-seguir]');
  const aviso = root.querySelector('.lp-aviso');
  let meses = Number(root.dataset.mesesInicial) || MESES[MESES.length - 1];
  let alSeguir = null;
  let listo = 0;

  const marcado = () => radios.find((r) => r.checked) ?? null;
  const recomendado = () => radios.find((r) => r.dataset.tipo === 'individual' && r.dataset.recomendado === 'si')
    ?? radios.find((r) => r.dataset.tipo === 'individual');
  const parejaDe = (m) => radios.filter((r) => r.dataset.tipo === 'pareja' && Number(r.dataset.meses) === m);
  const abierto = () => fam?.getAttribute('aria-expanded') === 'true';

  const moverInd = () => {
    const b = botones.find((x) => x.getAttribute('aria-pressed') === 'true');
    if (!b) return;
    ind.style.transform = `translateX(${b.offsetLeft}px)`;
    ind.style.width = `${b.offsetWidth}px`;
  };

  // Una animación por precio: si se toca otra duración a media cuenta, la anterior se corta.
  const enCurso = new WeakMap();
  function contarPrecios(animar) {
    const k = MESES.indexOf(meses);
    root.querySelectorAll('.lp-num[data-precios]').forEach((el) => {
      const fin = Number(el.dataset.precios.split(',')[k]);
      if (!Number.isFinite(fin)) return;
      cancelAnimationFrame(enCurso.get(el) ?? 0);
      const inicio = Number(el.textContent);
      if (!animar || quieto.matches || !Number.isFinite(inicio)) { el.textContent = String(fin); return; }
      const t0 = performance.now();
      const paso = (t) => {
        const avance = (t - t0) / DURACION_CONTEO_MS;
        el.textContent = String(valorEnConteo(inicio, fin, avance));
        if (avance < 1) enCurso.set(el, requestAnimationFrame(paso));
      };
      enCurso.set(el, requestAnimationFrame(paso));
    });
    // El ahorro en soles de la duración marcada (cifras del servidor, puestas en data-sol); en 1 mes no hay.
    root.querySelectorAll('.lp-ahs[data-sol]').forEach((el) => {
      const sol = Number(el.dataset.sol.split(',')[k]);
      el.hidden = !(sol > 0);
      if (sol > 0) el.querySelector('.lp-ah').textContent = `Ahorras S/${String(sol).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
    });
    const nota = root.querySelector('[data-lp-ah-nota]');
    if (nota) { nota.hidden = meses === 1; nota.textContent = `Ahorro por los ${meses} meses, frente a pagar mes a mes`; }
  }

  // Las filas de Parejas de la duración marcada; con 6 meses, el aviso.
  function pintarParejas() {
    if (!panel) return;
    radios.filter((r) => r.dataset.tipo === 'pareja').forEach((r) => { r.closest('label').hidden = Number(r.dataset.meses) !== meses; });
    if (nota6) nota6.hidden = MESES_PAREJA.includes(meses);
  }

  // «Qué incluye» muestra el detalle del plan para ti marcado; con una opción de Parejas se esconde (Parejas tiene
  // su «Ver cómo funciona»).
  // La zona entera se recoge (no desaparece de golpe) y, al recogerse, también se cierra su detalle.
  const det = root.querySelector('[data-lp-det]');
  const detBoton = det?.querySelector('.lp-det-b');
  const detPanel = det?.querySelector('[data-lp-det-panel]');
  detBoton?.addEventListener('click', () => mover(detBoton, detPanel, () => poner(detPanel, detBoton.getAttribute('aria-expanded') !== 'true', detBoton)));
  function pintarDetalle() {
    if (!det) return;
    const r = marcado();
    const individual = r?.dataset.tipo === 'individual';
    det.classList.toggle('is-on', individual);
    if (!individual) { poner(detPanel, false, detBoton); return; }
    det.querySelector('[data-lp-det-nom]').textContent = r.dataset.pkg;
    det.querySelectorAll('[data-lp-det-plan]').forEach((d) => { d.hidden = d.dataset.lpDetPlan !== r.value; });
  }

  // El botón dice a dónde va: en la portada es un enlace con el plan y los meses.
  function pintarSeguir() {
    pintarDetalle();
    const r = marcado();
    if (!seguir || !r) return;
    const pareja = r.dataset.tipo === 'pareja';
    seguir.href = pareja ? `/reservar/?plan=parejas&opcion=${r.value}` : `/reservar/?plan=${r.value}&meses=${meses}`;
    seguir.dataset.pkg = r.dataset.pkg;
    seguir.setAttribute('aria-label', `Quiero ${r.dataset.pkg}`);
    seguir.textContent = pareja ? 'Elegir su primera sesión ›' : 'Elegir mi primera sesión ›';
  }

  function ponerMeses(m, { animar = true } = {}) {
    if (!MESES.includes(m)) return;
    const cambio = m !== meses;
    meses = m;
    botones.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.lpMeses) === m)));
    moverInd();
    if (cambio && aviso) aviso.textContent = `Precios para ${etiqueta(m)}.`;
    contarPrecios(animar && cambio);
    pintarParejas();
    // Si lo marcado era una fila de Parejas de otra duración, pasa a la de esta; sin Parejas (6 meses), al recomendado.
    const r = marcado();
    if (r?.dataset.tipo === 'pareja' && Number(r.dataset.meses) !== m) {
      const otra = parejaDe(m);
      (otra.find((x) => x.dataset.recomendado === 'si') ?? otra[0] ?? recomendado()).checked = true;
    }
    pintarSeguir();
  }

  function abrirParejas(abrir, { marcar = true } = {}) {
    if (!fam || !panel) return;
    poner(panel, abrir, fam);
    clearTimeout(listo);
    panel.classList.remove('is-listo');
    if (abrir) {
      listo = setTimeout(() => panel.classList.add('is-listo'), duracion(true));
      if (!MESES_PAREJA.includes(meses)) ponerMeses(3);
      const filas = parejaDe(meses);
      if (marcar && filas.length) (filas.find((x) => x.dataset.recomendado === 'si') ?? filas[0]).checked = true;
    } else if (marcado()?.dataset.tipo === 'pareja') {
      recomendado().checked = true; // cerrado no puede quedar marcada una fila que no se ve
    }
    pintarSeguir();
  }

  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-lp-meses]');
    if (b) ponerMeses(Number(b.dataset.lpMeses));
  });
  // Al tocarlo, «Qué incluye» (arriba) se recoge o vuelve: el botón tocado se queda donde estaba.
  fam?.addEventListener('click', () => mover(fam, panel, () => abrirParejas(!abierto())));
  root.addEventListener('change', (e) => { if (e.target.matches?.('input[type=radio][data-tipo]')) pintarSeguir(); });
  seguir?.addEventListener('click', (e) => {
    if (!alSeguir) return; // portada: el enlace navega
    e.preventDefault();
    const el = api.eleccion();
    if (el) alSeguir(el);
  });

  const api = {
    eleccion() {
      const r = marcado();
      return r ? { tipo: r.dataset.tipo, id: r.value, meses: r.dataset.tipo === 'pareja' ? Number(r.dataset.meses) : meses } : null;
    },
    // Deja marcado lo que pide un link: un plan (con sus meses, si los trae) o el grupo de Parejas abierto.
    elegir({ plan, meses: m, parejas = false } = {}) {
      const r = plan ? radios.find((x) => x.value === plan) : null;
      if (r?.dataset.tipo === 'pareja') {
        abrirParejas(true, { marcar: false });
        ponerMeses(Number(r.dataset.meses), { animar: false });
        r.checked = true;
      } else {
        if (m) ponerMeses(Number(m), { animar: false });
        if (r) r.checked = true;
        if (parejas) abrirParejas(true);
      }
      pintarSeguir();
    },
    alSeguir(fn) { alSeguir = fn; },
  };

  seg.classList.add('lp-seg--lista'); // desde aquí el resaltado es el que se mueve
  window.addEventListener('resize', moverInd);
  document.fonts?.ready.then(moverInd); // la letra propia cambia el ancho de los botones
  // La barra puede montarse dentro de un paso oculto (/reservar/): al mostrarse se vuelve a medir.
  if ('ResizeObserver' in window) new ResizeObserver(moverInd).observe(seg);
  ponerMeses(meses, { animar: false });
  root._lp = api;
  return api;
}
