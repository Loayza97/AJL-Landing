// ─── /plan-2-dias/ · navegador ──────────────────────────────────────────────
// Una pantalla a la vez: nombre → correo → WhatsApp → reto → calculadora → /mis-2-dias/<enlace>.
// Cada paso se guarda al tocar el botón (/api/plan-2-dias). La pestaña guarda la `clave` de la
// persona para seguir aunque recargue; lo que escribió lo recuerda este navegador 30 días (memoria-plan.js). El origen lo guarda el <head> del Layout en 'ajl_origen'.
// Movimiento: catálogo de UX (curva .2,.8,.2,1; entradas de 12 px en .36 s); con «menos movimiento»
// no se anima nada y todo pasa igual.
import { telefonoCompleto } from '../data/telefono.js';
import { mejorarPais } from './desplegable-pais.js';
import { mejorarFechas, fechaDe } from './fecha-nacimiento.js';
import { vigilarCampos } from './campos.js';
import { vigilarSugerencia } from './sugerencia-correo.js';
import { codigoDeVisita } from './visita.js';
import { anotarBoton } from './anotar.js';
import { memoriaDeLaPestana, olvidar } from './memoria-plan.js';
import { calcular, primerNombre, nombreValido, emailValido, whatsappValido, AVISO_YA_PIDIO, EN_ESTE_CELULAR, TUS_DATOS } from '../data/plan-dos-dias.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const quieto = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const API = '/api/plan-2-dias';
const ORDEN = ['nombre', 'email', 'whatsapp', 'reto'];
const AVANCE = { nombre: 17, email: 26, whatsapp: 35, reto: 43 };
const GUARDA = 'ajl_plan2';

// window.localStorage puede lanzar con solo nombrarlo (cookies bloqueadas).
const almacen = () => { try { return localStorage; } catch { return null; } };
const leer = () => { try { return JSON.parse(sessionStorage.getItem(GUARDA) || '{}'); } catch { return {}; } };
const guardar = (d) => { try { sessionStorage.setItem(GUARDA, JSON.stringify({ ...leer(), ...d })); } catch {} };
// La memoria de este navegador, cerrada si la pestaña muestra un pedido abierto con el enlace personal del correo.
const memoria = () => memoriaDeLaPestana(almacen(), leer());
// Vacía la pestaña. Si sus datos llegaron por enlace, sigue marcada: esos campos pueden seguir en pantalla.
function vaciarPestana() {
  const { porEnlace } = leer();
  try { sessionStorage.removeItem(GUARDA); } catch {}
  if (porEnlace) guardar({ porEnlace });
}
function origen() {
  try { const d = JSON.parse(sessionStorage.getItem('ajl_origen') || 'null'); return d?.o ? { o: d.o, oe: d.en } : {}; } catch { return {}; }
}
function manychat() {
  try {
    const mc = sessionStorage.getItem('ajl_mc'), k = sessionStorage.getItem('ajl_mck');
    return { ...(mc ? { mc } : {}), ...(k ? { k } : {}) };
  } catch { return {}; }
}
async function enviar(cuerpo) {
  const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(cuerpo) });
  let d = {};
  try { d = await r.json(); } catch {}
  if (!r.ok || !d.ok) throw Object.assign(new Error(d.error || 'No pudimos guardar. Inténtalo de nuevo.'), d);
  return d;
}

function nombres(n) { $$('[data-nombre]').forEach((e) => { e.textContent = n; }); }

// Entrada de lo nuevo: sube 12 px con fundido, como «aparecer al bajar».
function entrar(el) {
  if (quieto() || !el.animate) return;
  el.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }],
    { duration: 360, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
}

function mostrarPaso(p, { foco = true } = {}) {
  $$('.pd-p').forEach((f) => { f.hidden = f.dataset.paso !== p; });
  $('[data-ya]').hidden = true;
  $$('[data-solo]').forEach((s) => { s.hidden = s.dataset.solo !== p; });
  const av = $('.pd-avance');
  av.setAttribute('aria-valuenow', AVANCE[p]);
  av.firstElementChild.style.width = `${AVANCE[p]}%`;
  const f = $(`.pd-p[data-paso="${p}"]`);
  entrar(f);
  // Solo se sube, nunca se baja:
  // si la persona había bajado y el formulario quedó arriba, fuera de la vista, se vuelve a él.
  const arriba = $('.pd-form').getBoundingClientRect().top;
  if (p !== 'nombre' && arriba < 0) scrollBy({ top: arriba - 12, behavior: quieto() ? 'auto' : 'smooth' });
  if (foco) setTimeout(() => f.querySelector('input:not(.pd-trampa)')?.focus({ preventScroll: true }), 30);
  guardar({ paso: p });
}

function mostrarPantalla(nombre) {
  $('.pd-form').hidden = true;
  $$('[data-solo]').forEach((s) => { s.hidden = true; });
  $$('[data-pantalla]').forEach((s) => { s.hidden = s.dataset.pantalla !== nombre; });
  const s = $(`[data-pantalla="${nombre}"]`);
  entrar(s);
  scrollTo({ top: 0, behavior: 'auto' });
  guardar({ paso: nombre });
}

// «Ya pediste tu plan»: se muestra en lugar del paso siguiente, que queda guardado para seguir. «No es mi correo» y
// «Armar un plan nuevo» solo siguen: no llaman al servidor. El mismo correo tapado no se pregunta dos veces por pestaña.
let pasoTrasAviso = 'whatsapp';
function mostrarAviso(correo, siguiente) {
  pasoTrasAviso = siguiente;
  guardar({ paso: siguiente, avisado: correo });
  $$('.pd-p').forEach((f) => { f.hidden = true; });
  const caja = $('[data-ya]');
  error(caja, '');
  $('[data-ya-texto]').textContent = AVISO_YA_PIDIO.cuerpo(correo);
  $('[data-ya-texto]').hidden = false;
  $('[data-ya-resultado]').hidden = true;
  $('[data-ya-si]').hidden = false;
  $('[data-ya-no]').hidden = false;
  $('[data-ya-seguir]').hidden = true;
  caja.hidden = false;
  entrar(caja);
  setTimeout(() => caja.querySelector('h2').focus({ preventScroll: true }), 30);
}

async function confirmarReenvio() {
  const caja = $('[data-ya]');
  const boton = $('[data-ya-si]');
  error(caja, '');
  boton.disabled = true;
  try {
    const d = await enviar({ accion: 'confirmarReenvio', clave: leer().clave });
    $('[data-ya-resultado]').textContent = AVISO_YA_PIDIO.resultado(d.enviado === true, leer().avisado);
    $('[data-ya-resultado]').hidden = false;
    $('[data-ya-texto]').hidden = true;
    boton.hidden = true;
    $('[data-ya-no]').hidden = true;
    $('[data-ya-seguir]').hidden = false;
  } catch (e) {
    if (e.reiniciar) empezarDeNuevo();
    else error(caja, e.message);
  } finally {
    boton.disabled = false;
  }
}

function empezarDeNuevo() {
  vaciarPestana();
  mostrarPaso('nombre');
  error($('.pd-p[data-paso="nombre"]'), 'Se perdió tu avance. Empecemos de nuevo.');
}

function error(form, texto) {
  const e = form.querySelector('.rs-error');
  e.textContent = texto || '';
}

async function alEnviarPaso(ev) {
  ev.preventDefault();
  const form = ev.currentTarget;
  const p = form.dataset.paso;
  const boton = form.querySelector('.pd-btn');
  const base = { accion: 'paso', visita: codigoDeVisita(), clave: leer().clave, paso: p, ...origen(), ...manychat() };
  let cuerpo;
  if (p === 'nombre') {
    // El nombre no sale de la pestaña hasta que marque la casilla en la pantalla del correo (26-dic-2026).
    const v = $('#pd-nombre').value;
    if (!nombreValido(v)) return error(form, 'Escribe tu nombre (solo letras).');
    error(form, '');
    guardar({ nombre: primerNombre(v), nombreCompleto: v });
    nombres(leer().nombre);
    anotarBoton('empezar');
    mostrarPaso('email');
    return;
  } else if (p === 'email') {
    const v = $('#pd-email').value;
    if (!emailValido(v)) return error(form, 'Escribe un correo válido.');
    if (!$('#pd-consentimiento').checked) return error(form, 'Marca la casilla para continuar.');
    cuerpo = { ...base, valor: v, nombre: leer().nombreCompleto || $('#pd-nombre').value, consentimiento: true, novedades: $('#pd-novedades').checked, trampa: $('.pd-trampa').value };
  } else if (p === 'whatsapp') {
    const pais = $('#pd-pais').value, v = $('#pd-wsp').value;
    if (!whatsappValido(telefonoCompleto(pais, v))) return error(form, 'Escribe tu número de WhatsApp completo.');
    cuerpo = { ...base, valor: v, codigo: pais };
  } else {
    const r = form.querySelector('input[name="reto"]:checked');
    if (!r) return error(form, 'Elige una opción.');
    cuerpo = { ...base, valor: r.value };
  }
  error(form, '');
  boton.disabled = true;
  try {
    const d = await enviar(cuerpo);
    if (p === 'email') guardar({ clave: d.clave });
    // Recién aceptado por el servidor: se recuerda en este navegador.
    if (p === 'email') memoria().recordar({ nombre: cuerpo.nombre, email: cuerpo.valor });
    else if (p === 'whatsapp') memoria().recordar({ pais: cuerpo.codigo, wsp: cuerpo.valor });
    else memoria().recordar({ reto: cuerpo.valor });
    if (p === 'reto') mostrarPantalla('calculadora');
    else if (d.aviso && d.aviso.correo !== leer().avisado) mostrarAviso(d.aviso.correo, ORDEN[ORDEN.indexOf(p) + 1]);
    else mostrarPaso(ORDEN[ORDEN.indexOf(p) + 1]);
  } catch (e) {
    if (e.volverNombre) { mostrarPaso('nombre'); error($('.pd-p[data-paso="nombre"]'), e.message); }
    else if (e.reiniciar) empezarDeNuevo();
    else error(form, e.sinCupo ? 'Hoy tenemos muchos pedidos. Inténtalo de nuevo mañana.' : e.message);
  } finally {
    boton.disabled = false;
  }
}

// «Preparando»: las tres líneas se marcan una tras otra (ficha 9 del catálogo) mientras responde el servidor.
function preparando(on) {
  const v = $('#pd-velo');
  v.hidden = !on;
  v.classList.toggle('pd-velo--on', on);
}
const espera = (ms) => new Promise((r) => setTimeout(r, quieto() ? 0 : ms));

async function alCalcular(ev) {
  ev.preventDefault();
  const form = ev.currentTarget;
  const datos = {
    sexo: form.querySelector('input[name="sexo"]:checked')?.value,
    actividad: form.querySelector('input[name="actividad"]:checked')?.value,
    peso: $('#pd-peso').value, talla: $('#pd-talla').value, nacimiento: fechaDe('pd-nac'),
  };
  const local = calcular(datos);
  if (!local.ok) return error(form, local.error);
  error(form, '');
  const boton = form.querySelector('.pd-btn');
  boton.disabled = true;
  preparando(true);
  try {
    const [d] = await Promise.all([enviar({ accion: 'calcular', clave: leer().clave, ...origen(), ...manychat(), ...datos }), espera(1700)]);
    if (d.menor) { memoria().olvidar(); preparando(false); mostrarPantalla('menor'); return; }
    guardar({ enlace: d.enlace });
    memoria().recordar({ ...datos, enlace: d.enlace });
    location.assign(`/mis-2-dias/${d.enlace}`);
  } catch (e) {
    preparando(false);
    if (e.reiniciar) { vaciarPestana(); location.reload(); return; }
    error(form, e.message);
  } finally {
    boton.disabled = false;
  }
}


// Datos llenos y aviso con lo que este navegador recuerda. No marca casillas ni envía nada.
function rellenar(m) {
  const poner = (sel, v) => { if (v && !$(sel).value) $(sel).value = v; };
  const marcar = (name, v) => { const r = $$(`input[name="${name}"]`).find((i) => i.value === v); if (r) r.checked = true; };
  poner('#pd-nombre', m.nombre);
  poner('#pd-email', m.email);
  if (m.pais) $('#pd-pais').value = m.pais; // antes de mejorarPais: el botón nace con ese país
  poner('#pd-wsp', m.wsp);
  poner('#pd-peso', m.peso);
  poner('#pd-talla', m.talla);
  const f = /^(\d{4})-(\d{2})-(\d{2})$/.exec(m.nacimiento || '');
  if (f) { poner('#pd-nac-dia', f[3]); poner('#pd-nac-mes', f[2]); poner('#pd-nac-anio', f[1]); }
  marcar('reto', m.reto);
  marcar('sexo', m.sexo);
  marcar('actividad', m.actividad);
  $('[data-memoria-texto]').textContent = m.enlace ? EN_ESTE_CELULAR.conPlan : EN_ESTE_CELULAR.sinPlan;
  if (m.enlace) { $('[data-memoria-ver]').href = `/mis-2-dias/${m.enlace}`; $('[data-memoria-ver]').hidden = false; $('.pd-ya-pedi').hidden = true; } // la caja ya trae «Ver mi plan»
  $('[data-memoria]').hidden = false;
}

// Lo que devolvió el enlace personal del correo. No se mezcla con lo que recuerde este navegador, que puede ser de otra
// persona (memoriaDeLaPestana): lo que no vino queda vacío. El correo y el WhatsApp llegan tapados y no se pueden enviar de vuelta.
function llenarConPedido({ datos, correo, whatsapp, enlace }) {
  const f = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datos.nacimiento || '') || [];
  const campos = { '#pd-nombre': datos.nombre, '#pd-email': '', '#pd-wsp': '', '#pd-peso': datos.peso, '#pd-talla': datos.talla,
    '#pd-nac-dia': f[3], '#pd-nac-mes': f[2], '#pd-nac-anio': f[1] };
  for (const [sel, v] of Object.entries(campos)) {
    $(sel).value = v ?? '';
    $(sel).dispatchEvent(new Event('input', { bubbles: true }));
  }
  for (const name of ['reto', 'sexo', 'actividad']) $$(`input[name="${name}"]`).forEach((i) => { i.checked = i.value === datos[name]; });
  $('[data-memoria]').hidden = true;
  $('[data-tus-datos-texto]').textContent = TUS_DATOS.texto(correo, whatsapp);
  $('[data-tus-datos-ver]').href = `/mis-2-dias/${enlace}`;
  $('[data-tus-datos]').hidden = false;
}

// «No soy yo»: borra lo recordado y la pestaña, y vuelve a empezar en blanco.
function noSoyYo() {
  olvidar(almacen());
  try { sessionStorage.removeItem(GUARDA); sessionStorage.setItem('ajl-ver-reenvio', '1'); } catch {} // el enlace de reenvío vuelve en esta pestaña
  location.replace(location.pathname);
}

async function iniciar() {
  // La llegada se anota una vez por visita, no en cada recarga; un origen nuevo abre otra visita.
  const visita = codigoDeVisita();
  const yaAnotada = leer().anotada === visita;
  // Los formularios se conectan ANTES de esperar al servidor (27-dic-2026): si alguien tocaba «Empezar» mientras
  // respondía esta consulta (internet lento), el formulario se enviaba solo, recargaba la página y se perdía el nombre.
  const llegada = fetch(`${API}?${new URLSearchParams(yaAnotada ? {} : { v: visita, ...origen(), ...manychat() })}`).then((r) => r.json()).catch(() => ({}));
  // Con el enlace personal (?datos=…) no se pinta lo que este navegador recuerde: puede ser de otra persona.
  const { r, datos } = window.ajlLlave || {};
  const recordado = memoria().leer();
  if (recordado && !datos) rellenar(recordado);
  $('[data-no-soy-yo]').addEventListener('click', noSoyYo);
  mejorarPais($('#pd-pais'));
  mejorarFechas($('#pd'), { tecladoPropio: false });
  flechasEntreCampos(['#pd-peso', '#pd-talla', '#pd-nac-dia'].map((sel) => $(sel)));
  vigilarCampos($('#pd'));
  vigilarSugerencia($('#pd-email'));
  $$('.pd-p').forEach((f) => f.addEventListener('submit', alEnviarPaso));
  $$('[data-atras]').forEach((b) => b.addEventListener('click', () => mostrarPaso(ORDEN[Math.max(0, ORDEN.indexOf(b.closest('.pd-p').dataset.paso) - 1)])));
  $('#pd-calcular').addEventListener('submit', alCalcular);
  $('[data-ya-si]').addEventListener('click', confirmarReenvio);
  $$('[data-ya-no], [data-ya-seguir]').forEach((b) => b.addEventListener('click', () => mostrarPaso(pasoTrasAviso)));
  $$('.pd-filas').forEach((f) => f.addEventListener('change', () => error(f.closest('form'), '')));

  const prueba = await llegada;
  if (!yaAnotada) guardar({ anotada: visita });
  if (prueba.prueba && !document.documentElement.classList.contains('como-lead')) $('#pd-prueba').hidden = false;
  if (prueba.prueba && !document.documentElement.classList.contains('como-lead')) document.documentElement.classList.add('ver-revision'); // muestra las marcas (IA) solo en modo prueba

  // Desde un correo: para terminar (?r=…) o para ver sus datos llenos (?datos=…). El <head> del Layout ya sacó la llave
  // de la dirección.
  if (datos) {
    const d = await enviar({ accion: 'misDatos', r: datos }).catch(() => null);
    if (d) {
      vaciarPestana();
      guardar({ porEnlace: true, clave: d.clave, nombre: primerNombre(d.datos.nombre), nombreCompleto: d.datos.nombre, paso: d.paso });
      llenarConPedido(d);
    } else if (recordado) { // el enlace no sirvió: la página queda como si se hubiera abierto sin él
      rellenar(recordado);
      $('#pd-pais').dispatchEvent(new Event('change', { bubbles: true }));
    }
  } else if (r) {
    try {
      const d = await enviar({ accion: 'retomar', r });
      sessionStorage.removeItem(GUARDA);
      if (d.menor) { nombres(d.nombre); mostrarPantalla('menor'); return; }
      if (d.enlace) { location.replace(`/mis-2-dias/${d.enlace}`); return; }
      guardar({ clave: d.clave, nombre: d.nombre, nombreCompleto: d.nombre, paso: d.paso });
    } catch {}
  }

  // Volver con la pestaña abierta: sigue donde iba. Si ya tiene su plan, a su página.
  const g = leer();
  if (g.enlace) { location.replace(`/mis-2-dias/${g.enlace}`); return; }
  if (g.nombre) nombres(g.nombre);
  if (g.clave && g.paso === 'calculadora') mostrarPantalla('calculadora');
  else if (g.clave && ORDEN.includes(g.paso)) mostrarPaso(g.paso, { foco: false });
  else if (g.paso === 'email' && g.nombreCompleto) { $('#pd-nombre').value = g.nombreCompleto; mostrarPaso('email', { foco: false }); }
}

iniciar();

// F7 y F44: las flechas del teclado pasan entre peso y talla. La flecha solo salta de campo cuando el cursor ya está en el
// borde del número: dentro del número sigue
// moviendo el cursor. De la talla, → pasa al día de la fecha; dentro de la fecha manda fecha-nacimiento.js.
function flechasEntreCampos(campos) {
  campos.forEach((inp, k) => {
    inp?.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || inp.selectionStart !== inp.selectionEnd) return;
      const destino = e.key === 'ArrowRight' && k < campos.length - 1 && inp.selectionEnd === inp.value.length ? campos[k + 1]
        : e.key === 'ArrowLeft' && k > 0 && inp.selectionStart === 0 ? campos[k - 1] : null;
      if (!destino) return;
      // La fecha ya lleva su propio ← entre día, mes y año; del día al campo de la talla lo hace este.
      e.preventDefault();
      destino.focus();
      const fin = e.key === 'ArrowRight' ? 0 : destino.value.length;
      try { destino.setSelectionRange(fin, fin); } catch {}
    });
  });
}
