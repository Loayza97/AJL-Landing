// ─── /videollamada/ · navegador (prototipo, 25-dic-2026) ────────────────────
// Antes de la llamada (video y qué es) → formulario corto (solo quien llega directo) → horario →
// agendada (ver, cambiar, cancelar). Si no hay horario, WhatsApp con sus respuestas. Nunca usa
// confirm() ni alert(): la confirmación de cancelar va en la misma página.
// Mide por paso (vio, video; formulario, agendó y canceló los anota el servidor) con el código de
// visita de la pestaña (src/scripts/visita.js).
import { WA_NUMBER } from '../config.js';
import { mensajeWhatsapp, yaLoIntento, soloViendo, PREGUNTAS, PLANES_EN_CALENDARIO } from '../data/precalificacion.js';
import { mejorarPais } from './desplegable-pais.js';
import { vigilarSugerencia } from './sugerencia-correo.js';
import { codigoDeVisita } from './visita.js';
import { anotarBoton } from './anotar.js';

const API = '/api/videollamada';
const PRECAL = 'ajl_precal';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const q = new URLSearchParams(location.search);
let enlace = q.get('e') || '';
let desde = ['planes', 'videollamada'].includes(q.get('desde')) ? q.get('desde') : 'videollamada';
let datos = {};
let cambiando = false;

const precal = () => { try { return JSON.parse(sessionStorage.getItem(PRECAL) || '{}'); } catch { return {}; } };
// Medir nunca frena la página: sendBeacon, y si no, fetch sin esperar.
function paso(nombre) {
  const cuerpo = JSON.stringify({ accion: 'paso', paso: nombre, visita: codigoDeVisita(), desde: enlace && !datos.directo ? 'recurso' : 'directo' });
  if (!navigator.sendBeacon?.(API, new Blob([cuerpo], { type: 'text/plain' }))) {
    fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: cuerpo, keepalive: true }).catch(() => {});
  }
}

function mostrar(estado) {
  cerrarHoja({ foco: false });
  $$('[data-estado]').forEach((s) => { s.hidden = s.dataset.estado !== estado; });
  // La primera h1 visible (el calendario tiene dos: la de agendar y la de cambiar).
  const h = $$(`[data-estado="${estado}"] h1`).find((x) => x.getClientRects().length > 0);
  h?.focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
}

function whatsapp(camino) {
  const p = precal();
  const texto = mensajeWhatsapp(p.enlace === enlace ? p.r || {} : {}, { nombre: datos.nombre || '', edad: datos.edad ?? null, camino });
  const url = `https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(texto)}`;
  $$('[data-wa]').forEach((a) => { a.href = url; });
}

async function api(cuerpo) {
  const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ e: enlace, visita: codigoDeVisita(), ...cuerpo }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.ok) throw Object.assign(new Error(d.error || 'No pudimos guardar. Inténtalo de nuevo.'), d);
  return d;
}

async function cargar() {
  return fetch(`${API}?${new URLSearchParams({ e: enlace })}`).then((r) => r.json()).catch(() => ({}));
}


// ─── Horarios ───
// Calendario de mes como el de la agenda de la clínica (/reservar/, mismas clases de reservar.css): se tocan
// los días con horas (las próximas 72 h). Al tocar un día salen sus horas en mañana y tarde, y la barra de
// «Confirmar mi llamada» queda pegada abajo de la pantalla: nunca hay que bajar a buscarla (prueba 2).
const nodo = (tag, clase, texto) => { const n = document.createElement(tag); if (clase) n.className = clase; if (texto != null) n.textContent = texto; return n; };
const conMayuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const fechaUTC = (f) => new Date(`${f}T12:00:00Z`);
const diaCorto = (f) => new Intl.DateTimeFormat('es-PE', { weekday: 'short', timeZone: 'UTC' }).format(fechaUTC(f)).replace('.', '');
const nombreMes = (mes) => conMayuscula(new Intl.DateTimeFormat('es-PE', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(fechaUTC(`${mes}-15`)).replace(' de ', ' '));
const sumarDia = (f, n) => { const d = fechaUTC(f); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const agenda = { dias: new Map(), mes: '', fecha: '', inicio: '' };

function barra(texto) {
  $('[data-elegido]').textContent = texto;
  $('[data-error-horario]').textContent = '';
  $('[data-ya-agendada]').hidden = true;
}

function celdasDelMes(mes) {
  const primero = `${mes}-01`;
  const celdas = Array((fechaUTC(primero).getUTCDay() + 6) % 7).fill(null);
  for (let f = primero; f.slice(0, 7) === mes; f = sumarDia(f, 1)) celdas.push(f);
  return celdas;
}

function pintarMes() {
  const meses = [...new Set([...agenda.dias.keys()].map((f) => f.slice(0, 7)))].sort();
  $('.sel-mes').textContent = nombreMes(agenda.mes);
  $('.sel-prev').hidden = $('.sel-next').hidden = meses.length < 2;
  $('.sel-prev').disabled = agenda.mes === meses[0];
  $('.sel-next').disabled = agenda.mes === meses.at(-1);
  const grilla = $('.sel-grilla');
  grilla.replaceChildren(...['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d) => nodo('span', 'sel-sem', d)));
  // El mes completo, todas las semanas; los días sin horario, atenuados.
  for (const f of celdasDelMes(agenda.mes)) {
    if (!f) { grilla.append(nodo('span')); continue; }
    const n = String(Number(f.slice(8)));
    if (!agenda.dias.has(f)) { grilla.append(nodo('span', 'sel-d sel-d--off', n)); continue; }
    const b = nodo('button', 'sel-d', n);
    b.type = 'button';
    b.dataset.fecha = f;
    b.setAttribute('aria-pressed', String(f === agenda.fecha));
    b.setAttribute('aria-label', conMayuscula(agenda.dias.get(f).nombre));
    b.addEventListener('click', () => marcarDia(f, { abrir: true }));
    grilla.append(b);
  }
}

// ─── Hoja de horas (celular) ───
// Tras tocar el día, las horas se ven sin desplazarse y con el mes completo. En el
// celular las horas salen en una hoja que sube desde abajo, con «Confirmar mi llamada» al pie; en la
// computadora siguen debajo del calendario.
const enHoja = () => matchMedia('(max-width: 559px)').matches;
function armarHoja() {
  const form = $('[data-form-horario]');
  let hoja = $('.vl-hoja', form);
  if (!hoja) {
    hoja = nodo('div', 'vl-hoja');
    hoja.setAttribute('role', 'dialog');
    hoja.setAttribute('aria-modal', 'true');
    hoja.setAttribute('aria-labelledby', 'vl-hoja-t');
    const cab = nodo('div', 'vl-hoja-cab');
    const t = nodo('b', 'vl-hoja-t');
    t.id = 'vl-hoja-t';
    const x = nodo('button', 'vl-hoja-x', '×');
    x.type = 'button';
    x.setAttribute('aria-label', 'Cerrar');
    x.addEventListener('click', () => cerrarHoja());
    cab.append(t, x);
    const fondo = nodo('div', 'vl-hoja-fondo');
    fondo.addEventListener('click', () => cerrarHoja());
    hoja.append(cab, nodo('div', 'vl-hoja-horas'), $('.vl-zona', form), $('[data-barra]', form));
    form.prepend(fondo);
    form.insertBefore(hoja, $('[data-no-cambiar]', form));
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && hoja.classList.contains('vl-hoja--abierta')) cerrarHoja(); });
  }
  $('.vl-hoja-horas', hoja).replaceChildren($('[data-dias] [data-horas-dia]'));
}
function abrirHoja() {
  const hoja = $('.vl-hoja');
  if (!hoja) return;
  $('.vl-hoja-t', hoja).textContent = conMayuscula(agenda.dias.get(agenda.fecha).nombre);
  hoja.classList.add('vl-hoja--abierta');
  document.documentElement.classList.add('vl-hoja-on');
  setTimeout(() => $('.sel-hora', hoja)?.focus({ preventScroll: true }), 60);
}
function cerrarHoja({ foco = true } = {}) {
  const hoja = $('.vl-hoja');
  if (!hoja?.classList.contains('vl-hoja--abierta')) return;
  hoja.classList.remove('vl-hoja--abierta');
  document.documentElement.classList.remove('vl-hoja-on');
  if (foco) $(`.sel-grilla .sel-d[data-fecha="${agenda.fecha}"]`)?.focus({ preventScroll: true });
}

function marcarDia(f, { abrir = false } = {}) {
  const d = agenda.dias.get(f);
  if (!d) return;
  agenda.fecha = f;
  agenda.inicio = '';
  $$('.sel-grilla .sel-d[data-fecha]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.fecha === f)));
  const caja = $('[data-horas-dia]');
  caja.replaceChildren(nodo('b', 'sel-dia-t', conMayuscula(d.nombre)));
  for (const [titulo, horas] of [['Mañana', d.horas.filter((h) => h.hora < '12:00')], ['Tarde', d.horas.filter((h) => h.hora >= '12:00')]]) {
    if (!horas.length) continue;
    const grilla = nodo('div', 'sel-horas');
    horas.forEach((h) => {
      const b = nodo('button', 'sel-hora', h.hora);
      b.type = 'button';
      b.dataset.inicio = h.inicio;
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => {
        agenda.inicio = h.inicio;
        if (!cambiando) anotarBoton('elegir-hora');
        $$('.sel-hora', caja).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        $('[data-confirmar]').disabled = false;
        barra(`${conMayuscula(diaCorto(f))} ${Number(f.slice(8))}\n${h.hora}`);
      });
      grilla.append(b);
    });
    caja.append(nodo('p', 'sel-etq', titulo), grilla);
  }
  $('[data-confirmar]').disabled = true;
  barra('Elige una hora');
  if (abrir && enHoja()) abrirHoja();
}

function pintarHorarios(dias) {
  agenda.dias = new Map(dias.map((d) => [d.dia, d]));
  agenda.fecha = dias[0].dia;
  agenda.mes = agenda.fecha.slice(0, 7);
  const hoja = enHoja();
  const caja = $('[data-dias]');
  caja.innerHTML = `<div class="sel-cal vl-cal">
      <div class="sel-cal-cab"><button type="button" class="sel-prev" aria-label="Mes anterior">‹</button><b class="sel-mes"></b><button type="button" class="sel-next" aria-label="Mes siguiente">›</button></div>
      <div class="sel-grilla" role="group" aria-label="Días"></div>
    </div>
    <div class="sel-dia vl-dia-horas" data-horas-dia aria-live="polite"></div>`;
  const mover = (n) => {
    const meses = [...new Set([...agenda.dias.keys()].map((f) => f.slice(0, 7)))].sort();
    agenda.mes = meses[Math.min(meses.length - 1, Math.max(0, meses.indexOf(agenda.mes) + n))];
    pintarMes();
  };
  $('.sel-prev', caja).addEventListener('click', () => mover(-1));
  $('.sel-next', caja).addEventListener('click', () => mover(1));
  // En el celular no se marca ningún día de entrada: al tocar uno, sube la hoja con sus horas.
  if (hoja) { agenda.fecha = ''; armarHoja(); }
  pintarMes();
  if (!hoja) marcarDia(agenda.fecha);
  else { $('[data-confirmar]').disabled = true; barra('Elige una hora'); }
}

function sinCupo(motivo) {
  whatsapp('sin_horario');
  $('[data-sin-cupo-titulo]').textContent = motivo === 'tope' ? 'Esta semana ya no quedan horarios' : 'Por ahora no quedan horarios';
  mostrar('sin-cupo');
}

function elegir(d, { cambio = false } = {}) {
  cambiando = cambio;
  if (!d.dias?.length) return sinCupo(d.motivo);
  pintarHorarios(d.dias);
  $('[data-confirmar]').textContent = cambio ? 'Cambiar mi llamada' : 'Confirmar mi llamada';
  $('[data-no-cambiar]').hidden = !cambio;
  $('[data-ver-planes]').hidden = cambio || !PLANES_EN_CALENDARIO.includes(desde);
  // F32 (28-dic-2026): al cambiar, «Cambia tu videollamada» con la cita actual y sin la presentación de la llamada.
  $('[data-cambio-cab]').hidden = !cambio;
  $$('[data-presenta]').forEach((n) => { n.hidden = cambio; });
  if (cambio) $('[data-cuando-actual]').textContent = datos.videollamada?.cuando || '';
  // F14 (28-dic-2026): «← Volver» a la pregunta 4, solo si llegó desde las preguntas en esta pestaña.
  const p = precal();
  const volver = $('[data-volver-preguntas]');
  volver.hidden = cambio || p.enlace !== enlace || !p.r?.presupuesto;
  volver.href = `/quiero-mi-plan/?${new URLSearchParams({ e: enlace })}`;
  mostrar('elegir');
}

function agendada(v) {
  datos.videollamada = v;
  $('[data-cuando]').textContent = v.cuando;
  const sello = (iso) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  $('[data-calendario]').href = `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: 'TEMPLATE', text: 'Videollamada con AJL Nutrición', dates: `${sello(v.inicio)}/${sello(v.fin)}`,
    details: `Para cambiarla o cancelarla: ${location.origin}/videollamada/?e=${enlace}`,
  })}`;
  $('[data-acciones]').hidden = false;
  $('[data-seguro]').hidden = true;
  $('[data-estado="agendada"]').classList.remove('vl-cancelando');
  $('[data-error-agendada]').textContent = '';
  mostrar('agendada');
}

async function confirmar(ev) {
  ev.preventDefault();
  const elegido = agenda.inicio ? { value: agenda.inicio } : null;
  const err = $('[data-error-horario]');
  if (!elegido) { err.textContent = 'Elige un horario.'; return; }
  const b = $('[data-confirmar]');
  b.disabled = true;
  err.textContent = '';
  try {
    const d = cambiando
      ? await api({ accion: 'cambiar', inicio: elegido.value })
      : await api({ accion: 'agendar', inicio: elegido.value, clave: precal().enlace === enlace ? precal().clave || '' : '', camino: desde });
    agendada(d.videollamada);
  } catch (e) {
    if (e.ocupado) {
      if (!e.dias?.length) return sinCupo(e.motivo);
      const antes = agenda.fecha;
      pintarHorarios(e.dias);
      if (enHoja() && agenda.dias.has(antes)) marcarDia(antes, { abrir: true });
      err.textContent = e.message;
    } else if (e.videollamada) {
      agendada(e.videollamada);
    } else if (e.yaAgendada) {
      // Otra ficha con su correo o WhatsApp ya tiene una: se ofrece cambiarla o cancelarla (prueba 2).
      err.textContent = e.message;
      whatsapp('videollamada');
      $('[data-ya-agendada]').hidden = false;
    } else {
      b.disabled = false;
      err.textContent = e.message;
    }
  }
}

// F33 (28-dic-2026): «¿Cancelar tu videollamada?» y su fecha arriba de todo; lo demás de la pantalla se oculta mientras.
function pedirCancelar() {
  const caja = $('[data-estado="agendada"]');
  caja.classList.add('vl-cancelando');
  $('[data-cuando-cancelar]').textContent = datos.videollamada?.cuando || '';
  $('[data-acciones]').hidden = true;
  $('[data-seguro]').hidden = false;
  window.scrollTo({ top: 0 });
  $('[data-seguro] h2').focus({ preventScroll: true });
}
function noCancelar() {
  $('[data-estado="agendada"]').classList.remove('vl-cancelando');
  $('[data-seguro]').hidden = true;
  $('[data-acciones]').hidden = false;
  $('[data-cancelar]').focus();
}

async function cancelar() {
  const err = $('[data-error-agendada]');
  try {
    const d = await api({ accion: 'cancelar' });
    datos.dias = d.dias; datos.motivo = d.motivo;
    mostrar('cancelada');
  } catch (e) {
    err.textContent = e.message;
  }
}

// ─── Formulario de quien llega directo ───
function respuestas() {
  const r = {};
  for (const p of PREGUNTAS) {
    const v = $(`input[name="vf-${p.id}"]:checked`)?.value;
    if (v) r[p.id] = v;
  }
  if (!yaLoIntento(r)) delete r.como_le_fue;
  return r;
}

function montarFormulario() {
  const form = $('[data-form-datos]');
  mejorarPais($('#vf-pais'));
  vigilarSugerencia($('#vf-email'));
  // «¿Cómo te fue?» solo si ya lo intentó.
  $$('input[name="vf-intento"]').forEach((i) => i.addEventListener('change', () => {
    $('[data-vf-pregunta="como_le_fue"]').hidden = !yaLoIntento(respuestas());
  }));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const err = $('[data-error-datos]');
    const b = $('button[type="submit"]', form);
    err.textContent = '';
    b.disabled = true;
    let o = '';
    try { o = JSON.parse(sessionStorage.getItem('ajl_origen') || '{}').o || ''; } catch {}
    try {
      const r = respuestas();
      const d = await api({ accion: 'registrar', nombre: $('#vf-nombre').value, email: $('#vf-email').value,
        whatsapp: $('#vf-wsp').value, codigo: $('#vf-pais').value, edad: $('#vf-edad').value, r, o,
        trampa: $('.pd-trampa', form).value });
      if (d.menor) { fuera('menor'); return; }
      if (!d.enlace) { fuera('enlace'); return; }
      enlace = d.enlace;
      try { sessionStorage.setItem(PRECAL, JSON.stringify({ clave: d.clave, r: d.r, camino: d.camino, nombre: d.nombre, enlace })); } catch {}
      if ((d.camino === 'planes' || d.camino === 'videollamada') && !soloViendo(d.r, d.camino)) {
        desde = d.camino;
        history.replaceState(null, '', `/videollamada/?${new URLSearchParams({ e: enlace, desde })}`);
        datos = await cargar();
        elegir(datos);
      } else {
        // Si no le toca agenda: su camino en «Quiero mi plan», sin repetir nada.
        location.href = `/quiero-mi-plan/?${new URLSearchParams({ e: enlace, desde: 'llamada' })}`;
      }
    } catch (e) {
      b.disabled = false;
      err.textContent = e.falta ? 'Responde todas las preguntas.' : e.message;
    }
  });
}

function fuera(por) {
  whatsapp('videollamada');
  if (por === 'enlace') {
    $('[data-fuera-titulo]').textContent = 'Agenda tu videollamada por WhatsApp';
    $('[data-fuera-texto]').textContent = 'No pudimos guardar tus datos. Escríbenos y te damos un horario.';
  }
  mostrar('fuera');
}

// Sin su enlace personal, o con uno que no existe: a la portada,
// a pedir su plan. Quien agendó con su enlace propio (personas.enlace_gestion) entra igual desde sus correos.
const SIN_ENLACE = '/plan-2-dias/?aviso=sin-enlace';

async function iniciar() {
  if (!enlace) { location.replace(SIN_ENLACE); return; }
  datos = await cargar();
  if (!datos.ok || datos.sinEnlace) { location.replace(SIN_ENLACE); return; }
  if (datos.prueba && !document.documentElement.classList.contains('como-lead')) $('#vl-prueba').hidden = false;
  if (datos.prueba && !document.documentElement.classList.contains('como-lead')) document.documentElement.classList.add('ver-revision'); // muestra las marcas (IA) solo en modo prueba
  if (datos.menor) { fuera('menor'); return; }

  $('[data-form-horario]').addEventListener('submit', confirmar);
  // Cuántos tocan «Prefiero ver los planes…» (28-dic-2026): se anota en su pasada de las preguntas, si vino de ellas en esta
  // pestaña. Cuántos agendan ya se cuenta aparte (llamada_pasos, paso 'agendo'). sendBeacon no frena el enlace.
  $('[data-ver-planes]').addEventListener('click', () => {
    const p = precal();
    if (p.enlace !== enlace || !p.clave) return;
    const cuerpo = JSON.stringify({ accion: 'salir', clave: p.clave, por: 'planes_calendario' });
    if (!navigator.sendBeacon?.('/api/quiero-mi-plan', new Blob([cuerpo], { type: 'text/plain' }))) {
      fetch('/api/quiero-mi-plan', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: cuerpo, keepalive: true }).catch(() => {});
    }
  });
  $('[data-cambiar]').addEventListener('click', () => elegir(datos, { cambio: true }));
  $('[data-no-cambiar]').addEventListener('click', () => agendada(datos.videollamada));
  $('[data-cancelar]').addEventListener('click', pedirCancelar);
  $('[data-no-cancelar]').addEventListener('click', noCancelar);
  $('[data-si-cancelar]').addEventListener('click', cancelar);
  $('[data-otra]').addEventListener('click', () => elegir(datos));
  $('[data-reenviar-llamada]').addEventListener('click', async (ev) => {
    const b = ev.currentTarget;
    b.disabled = true;
    try { const d = await api({ accion: 'reenviar_llamada' }); $('[data-error-horario]').textContent = d.mensaje; } catch (e) { $('[data-error-horario]').textContent = e.message; b.disabled = false; }
  });
  montarFormulario();

  // Ya agendada: directo a su videollamada. Desde los botones del correo (26-dic-2026): «Cambiar horario» abre el
  // calendario y «Cancelar» la pantalla que pide confirmar; abrir el enlace nunca cancela por sí solo.
  if (datos.videollamada) {
    agendada(datos.videollamada);
    const accion = q.get('accion');
    if (accion) { q.delete('accion'); history.replaceState(null, '', `/videollamada/?${q}`); }
    if (accion === 'cambiar') elegir(datos, { cambio: true });
    if (accion === 'cancelar') pedirCancelar();
    return;
  }

  // Antes de la llamada. Con enlace (ya respondió): del video al horario. Sin enlace: al formulario.
  if (datos.nombre) $('[data-saludo-previa]').textContent = `${datos.nombre}, conversemos`;
  $('[data-ir-horario]').textContent = enlace ? 'Elegir mi horario' : 'Quiero agendar';
  $('[data-ir-horario]').addEventListener('click', () => (enlace ? elegir(datos) : mostrar('formulario')));
  const video = $('[data-video-llamada]');
  video?.addEventListener('play', () => paso('video'), { once: true });
  // Con enlace (ya respondió «Quiero mi plan»): directo al calendario, sin la página previa (prueba 2).
  // Sin enlace (llega de un anuncio): la página previa sigue siendo su presentación.
  if (enlace) elegir(datos); else mostrar('previa');
  paso('vio');
}

iniciar();
