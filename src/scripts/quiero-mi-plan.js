// ─── /quiero-mi-plan/ · navegador (prototipo) ───────────────────────────────
// Una pregunta por pantalla; al marcar una opción se guarda y pasa sola a la siguiente (todo es
// para marcar). Con la última respuesta muestra el camino. La pestaña guarda la
// pasada en sessionStorage para seguir donde iba si recarga.
import { avanceDe, preguntasPara, siguientePregunta, vistaDe } from '../data/precalificacion.js';
import { mejorarPais } from './desplegable-pais.js';
import { vigilarSugerencia } from './sugerencia-correo.js';

const API = '/api/quiero-mi-plan';
const GUARDA = 'ajl_precal';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const SIN_ENLACE = '/plan-2-dias/?aviso=sin-enlace';
const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;

const q = new URLSearchParams(location.search);
const enlace = q.get('e') || '';
const desde = q.get('desde') || (enlace ? 'mis-2-dias' : '');
let estado = { clave: '', r: {}, camino: '', nombre: '' };
let edad = null;

const leer = () => { try { return JSON.parse(sessionStorage.getItem(GUARDA) || '{}'); } catch { return {}; } };
const guardar = () => { try { sessionStorage.setItem(GUARDA, JSON.stringify({ ...estado, enlace })); } catch {} };

async function api(cuerpo) {
  const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(cuerpo) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.ok) throw Object.assign(new Error(d.error || 'No pudimos guardar. Inténtalo de nuevo.'), d);
  return d;
}

// Una bolita por pregunta, siempre las cuatro y en su sitio; si una respuesta salta una pregunta, la línea va de una
// bolita a otra en un solo movimiento. La lógica vive en avanceDe (precalificacion.js).
function avance() {
  const visible = $('[data-pregunta]:not([hidden])')?.dataset.pregunta;
  const a = avanceDe(estado.r, visible, Boolean(estado.camino));
  for (const paso of a.pasos) {
    const li = $(`.qp-pasos [data-paso-de="${paso.id}"]`);
    if (!li) continue;
    li.querySelector('span').textContent = `Pregunta ${paso.numero} de ${a.n}${paso.estado ? `, ${paso.estado}` : ''}`;
    li.classList.toggle('pd-paso--on', paso.on);
    if (paso.actual) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
  }
  $('.qp-pasos-marco').style.setProperty('--qp-hecho', a.hecho);
}


function mostrarPregunta(id, { foco = true } = {}) {
  $('[data-qp-preguntas]').hidden = false;
  $('[data-qp-cab] .pd-bajada').hidden = false;
  $$('[data-camino]').forEach((c) => { c.hidden = true; });
  $('[data-volver]').hidden = true;
  $$('[data-pregunta]').forEach((f) => { f.hidden = f.dataset.pregunta !== id; });
  const form = $(`[data-pregunta="${id}"]`);
  const valor = estado.r[id];
  $$('input', form).forEach((i) => { i.checked = i.value === valor; });
  const primera = preguntasPara(estado.r)[0]?.id;
  $('[data-atras]', form).hidden = id === primera;
  avance();
  if (foco) $('input', form)?.focus({ preventScroll: true });
}

// Destino según las respuestas (vistaDe, 27-dic-2026): clase, puente a la web o calendario.
function mostrarCamino(camino) {
  const vista = vistaDe(estado.r, camino);
  if (!vista) { estado.camino = ''; guardar(); mostrarPregunta(siguientePregunta(estado.r) || 'presupuesto'); return; }
  estado.camino = camino && camino !== 'whatsapp' ? camino : '';
  if (vista === 'calendario') { guardar(); anotarSalida('camino'); location.href = aAgenda(estado.camino || 'videollamada'); return; }
  $('[data-qp-preguntas]').hidden = true;
  // Ya respondió: la bajada de las preguntas sobra y su camino sube a la vista sin mover la página.
  $('[data-qp-cab] .pd-bajada').hidden = true;
  $$('[data-camino]').forEach((c) => { c.hidden = c.dataset.camino !== vista; });
  $('[data-volver]').hidden = false;
  avance();
  const caja = $(`[data-camino="${vista}"]`);
  // Solo se sube, nunca se baja.
  const arriba = caja.getBoundingClientRect().top;
  if (arriba < 0) scrollBy({ top: arriba - 12, behavior: quieto ? 'auto' : 'smooth' });
  const titulo = $('h2', caja);
  titulo?.setAttribute('tabindex', '-1');
  titulo?.focus({ preventScroll: true });
}

async function asegurarPasada() {
  if (estado.clave) return;
  let o = '';
  try { o = JSON.parse(sessionStorage.getItem('ajl_origen') || '{}').o || ''; } catch {}
  const d = await api({ accion: 'empezar', e: enlace, desde, o });
  estado.clave = d.clave;
  guardar();
}

async function alMarcar(ev) {
  ev.preventDefault();
  const form = ev.currentTarget;
  const input = $('input:checked', form);
  const pregunta = form.dataset.pregunta;
  const err = $('.rs-error', form);
  err.textContent = '';
  if (!input) { err.textContent = 'Elige una opción.'; return; }
  const boton = $('.pd-btn', form);
  boton.disabled = true;
  try {
    await asegurarPasada();
    const d = await api({ accion: 'responder', clave: estado.clave, pregunta, valor: input.value });
    estado.r[pregunta] = input.value;
    if (pregunta === 'intento' && input.value === 'no') delete estado.r.como_le_fue;
    guardar();
    if (d.camino && pregunta === 'presupuesto') {
      // Camino con calendario: directo a él (mostrarCamino lo lleva); los demás, a su pantalla.
      mostrarCamino(d.camino); guardar();
    } else {
      // F36 (28-dic-2026): al volver con «← Anterior» las demás ya están respondidas; siguientePregunta() daba null y la
      // pantalla quedaba en blanco (solo el título y las bolitas). Siempre sigue a la pregunta que viene después de esta,
      // con su respuesta marcada; la última muestra su camino.
      const lista = preguntasPara(estado.r).map((p) => p.id);
      const despues = lista[lista.indexOf(pregunta) + 1];
      if (despues) mostrarPregunta(despues);
      else if (d.camino) { mostrarCamino(d.camino); guardar(); }
      else mostrarPregunta(siguientePregunta(estado.r) || 'presupuesto');
    }
  } catch (e) {
    if (e.reiniciar) { sessionStorage.removeItem(GUARDA); estado = { clave: '', r: {}, camino: '', nombre: estado.nombre }; mostrarPregunta('intento'); }
    err.textContent = e.sinCupo ? 'Hoy tenemos muchos pedidos. Escríbenos por WhatsApp.' : e.message;
  } finally {
    boton.disabled = false;
  }
}

const aAgenda = (desde) => `/videollamada/?${new URLSearchParams({ e: enlace, desde })}`;

function anterior(form) {
  const lista = preguntasPara(estado.r).map((p) => p.id);
  const i = lista.indexOf(form.dataset.pregunta);
  mostrarPregunta(lista[Math.max(0, i - 1)]);
}

// Lo que tocó al final. sendBeacon no espera: el enlace se abre igual aunque falle.
function anotarSalida(por) {
  if (!estado.clave) return;
  const cuerpo = JSON.stringify({ accion: 'salir', clave: estado.clave, por });
  if (!navigator.sendBeacon?.(API, new Blob([cuerpo], { type: 'text/plain' }))) {
    fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: cuerpo, keepalive: true }).catch(() => {});
  }
}

// Carga dentro del botón (F17, 27-dic-2026): el texto se vuelve transparente, así el botón no cambia de tamaño.
function cargando(b, si) {
  if (si) { b.setAttribute('aria-busy', 'true'); b.setAttribute('aria-label', 'Guardando…'); }
  else { b.removeAttribute('aria-busy'); b.removeAttribute('aria-label'); }
}

// Lista de espera de la clase. Con enlace: un toque (ya tenemos sus datos). Sin enlace: nombre,
// correo y WhatsApp. En los dos casos el aviso («Te escribiremos por correo o WhatsApp…») se lee antes.
function montarClase(d) {
  const anotado = () => {
    $('[data-clase-anotar]').hidden = true;
    $('[data-clase-datos]').hidden = true;
    const listo = $('[data-clase-listo]');
    listo.hidden = false;
    return listo;
  };
  if (d.enListaClase) { anotado(); return; }
  if (!enlace || !d.nombre) {
    const form = $('[data-clase-datos]');
    form.hidden = false;
    mejorarPais($('#qc-pais'));
    vigilarSugerencia($('#qc-email'));
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const err = $('[data-clase-error-datos]');
      const b = $('button[type="submit"]', form);
      err.textContent = '';
      b.disabled = true; cargando(b, true);
      try {
        await api({ accion: 'anotar_clase', clave: estado.clave, nombre: $('#qc-nombre').value, email: $('#qc-email').value,
          whatsapp: $('#qc-wsp').value, codigo: $('#qc-pais').value, trampa: $('.pd-trampa', form).value });
        anotarSalida('camino');
        anotado().focus({ preventScroll: true });
      } catch (e) {
        b.disabled = false; cargando(b, false);
        err.textContent = e.sinCupo ? 'Hoy tenemos muchos pedidos. Inténtalo mañana.' : e.message;
      }
    });
    return;
  }
  $('[data-clase-anotar]').hidden = false;
  $('[data-anotar-clase]').addEventListener('click', async (ev) => {
    const b = ev.currentTarget;
    const err = $('[data-clase-error]');
    err.textContent = '';
    b.disabled = true; cargando(b, true);
    try {
      await api({ accion: 'anotar_clase', e: enlace, clave: estado.clave });
      anotarSalida('camino');
      anotado().focus({ preventScroll: true });
    } catch (e) {
      b.disabled = false; cargando(b, false);
      err.textContent = 'No pudimos anotarte. Inténtalo de nuevo.';
    }
  });
}

async function iniciar() {
  const g = leer();
  if (g.clave && g.enlace === enlace) estado = { clave: g.clave, r: g.r || {}, camino: g.camino || '', nombre: g.nombre || '' };
  const d = await fetch(`${API}?${new URLSearchParams({ e: enlace })}`).then((r) => r.json()).catch(() => ({}));
  // Sin su enlace personal: a la portada, a pedir su plan.
  if (d.ok && !d.conEnlace) { location.replace(SIN_ENLACE); return; }
  if (d.prueba && !document.documentElement.classList.contains('como-lead')) $('#qp-prueba').hidden = false;
  if (d.prueba && !document.documentElement.classList.contains('como-lead')) document.documentElement.classList.add('ver-revision'); // muestra las marcas (IA) solo en modo prueba
  if (d.nombre) { estado.nombre = d.nombre; $('[data-saludo]').textContent = `${d.nombre}, armemos`; }
  if (Number.isInteger(d.edad)) edad = d.edad;
  montarClase(d);
  // F16 (28-dic-2026): «Ver más» muestra las tarjetas de pacientes que faltan y lleva el foco a la primera nueva.
  $('[data-ver-mas]')?.addEventListener('click', (ev) => {
    const nuevas = $$('.qp-tarjetas .qp-mas');
    nuevas.forEach((li) => { li.hidden = false; });
    ev.currentTarget.hidden = true;
    $('a', nuevas[0])?.focus();
  });

  $$('[data-pregunta]').forEach((f) => f.addEventListener('submit', alMarcar));
  $$('[data-pregunta] input').forEach((i) => i.addEventListener('change', () => { $('.rs-error', i.closest('form')).textContent = ''; }));
  $$('[data-atras]').forEach((b) => b.addEventListener('click', () => anterior(b.closest('[data-pregunta]'))));
  $('[data-volver]').addEventListener('click', () => { estado.camino = ''; guardar(); mostrarPregunta('presupuesto'); });
  $$('[data-camino] [data-salir]').forEach((a) => a.addEventListener('click', () => anotarSalida(a.dataset.salir)));

  // Vuelve del calendario con «atrás» (27-dic-2026, revisión final): a la pregunta 4 con su respuesta marcada, para
  // poder cambiarla. Antes saltaba otra vez al calendario y no había forma de volver a las preguntas.
  const vista = vistaDe(estado.r, estado.camino);
  if (vista === 'calendario') { estado.camino = ''; guardar(); mostrarPregunta('presupuesto', { foco: false }); }
  else if (vista) mostrarCamino(estado.camino);
  else mostrarPregunta(siguientePregunta(estado.r) || 'intento', { foco: false });
}

iniciar();
