// Panel /panel/: las pestañas («Citas y links» y «Disponibilidad») y la pestaña
// «Disponibilidad» (spec 2026-11-27, «Pantalla»): pide el mes a
// GET /api/equipo/disponibilidad y pinta la grilla (panel-disp-mes.js), la tarjeta
// «Todas las semanas» y el historial (panel-disp-semanas.js).
//
// Para el cajón del día (Tarea 12) y los editores de la semana (Tarea 13), que van
// en sus propios archivos:
//   abrirDia(fecha) / cerrarDia()       abre o cierra el cajón de ese día
//   alAbrirDia(fn)                      fn({ fecha, dia, datos, cuerpo, recarga }) llena #dp-cajon-cuerpo
//   alCerrarDia(fn)                     fn(seguir) antes de cerrar o de cambiar de día o de mes; si devuelve false, no se
//                                       cierra, y el cajón puede llamar a seguir() más tarde (p. ej., tras «Descartar y seguir»)
//   alEditarHorario(fn)                 fn(nutricionistaId), del botón «editar horario»
//   alEditarConsultorio(fn)             fn(), del botón «Editar» del consultorio
//   antesDeAbrirDia(fn)                 fn(seguir) antes de abrir el cajón de un día; si devuelve false no se abre
//                                       (el editor de la semana con cambios sin guardar pregunta y llama a seguir())
//   alCargarMes(fn)                     fn(datos) después de pintar cada mes que llegó bien
//   recargarMes()                       vuelve a pedir el mes (después de guardar, o ante un 409)
//   diaDe(fecha), disp                  el día del último GET y el estado (disp.datos es la respuesta entera)
//   disp.borrador = true                mientras haya cambios sin guardar: no se recarga solo al volver a la pestaña
//   reiniciarHistorial()                después de guardar o deshacer
// La pestaña se recuerda en location.hash (#disponibilidad); cualquier otro hash es «Citas y links».
import { mostrarLogin } from './panel-links.js';
import { fechaLima, sumarDias } from '../../server/reservas/tiempo.mjs';
import { horasTexto } from '../../server/reservas/vista-disponibilidad.mjs';
import { pintarMes, marcarAbierto, fechaLarga, tituloMes, MESES } from './panel-disp-mes.js';
import { pintarSemanas, montarHistorial, reiniciarHistorial, refrescarHistorial } from './panel-disp-semanas.js';

export { reiniciarHistorial };

const $ = (s) => document.querySelector(s);
const HASH = '#disponibilidad';
const PRIMER_MES = '2026-01'; // antes no hay disponibilidad guardada (la API responde 400)
const MAX_DIAS_ADELANTE = 400; // la API no da meses que empiezan después de hoy + 400 días
const MSJ_CARGA = 'No pudimos cargar. Revisa tu conexión y recarga la página.';
const CLAVE_OCULTAS = 'panel-disp-ocultas';

export const disp = { mes: null, datos: null, abierto: null, borrador: false, cargando: false, seq: 0 };
const ganchos = { dia: null, cerrar: null, horario: null, consultorio: null, antesDia: null, cargado: null };
export const alAbrirDia = (fn) => { ganchos.dia = fn; };
export const alCerrarDia = (fn) => { ganchos.cerrar = fn; };
export const alEditarHorario = (fn) => { ganchos.horario = fn; };
export const alEditarConsultorio = (fn) => { ganchos.consultorio = fn; };
export const antesDeAbrirDia = (fn) => { ganchos.antesDia = fn; };
export const alCargarMes = (fn) => { ganchos.cargado = fn; };
export const diaDe = (fecha) => disp.datos?.dias.find((d) => d.fecha === fecha) ?? null;

const hoy = () => fechaLima(new Date());
const mesDe = (fecha) => fecha.slice(0, 7);
function otroMes(mes, n) {
  const [y, m] = mes.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

// Nutris ocultas: comodidad de quien mira, en este navegador (puede no haber almacenamiento).
function leerOcultas() {
  try { return new Set(JSON.parse(localStorage.getItem(CLAVE_OCULTAS) || '[]')); } catch { return new Set(); }
}
let ocultas = leerOcultas();
function guardarOcultas() {
  try { localStorage.setItem(CLAVE_OCULTAS, JSON.stringify([...ocultas])); } catch { /* sin almacenamiento */ }
}

// ─── Pestañas ───

const PESTANAS = [{ tab: '#tab-citas', panel: '#panel-citas' }, { tab: '#tab-disp', panel: '#disp' }];
const enDisponibilidad = () => $('#tab-disp').getAttribute('aria-selected') === 'true';

function elegir(cual, { foco = false } = {}) {
  const yaEstaba = enDisponibilidad();
  PESTANAS.forEach((p, i) => {
    const activa = i === cual;
    $(p.tab).setAttribute('aria-selected', String(activa));
    $(p.tab).tabIndex = activa ? 0 : -1;
    $(p.panel).hidden = !activa;
  });
  if (foco) $(PESTANAS[cual].tab).focus();
  // Al pasar a «Disponibilidad» el mes se vuelve a pedir (otra persona pudo cambiarlo), salvo con un borrador.
  if (cual === 1 && !yaEstaba && !$('#app').hidden && !disp.cargando && !disp.borrador) cargarMes();
}

function alCambiarHash() { elegir(location.hash === HASH ? 1 : 0); }

function irAPestana(cual, foco) {
  const url = `${location.pathname}${location.search}${cual === 1 ? HASH : ''}`;
  if (`${location.pathname}${location.search}${location.hash}` !== url) history.pushState(null, '', url);
  elegir(cual, { foco });
}

$('#tab-citas').addEventListener('click', () => irAPestana(0));
$('#tab-disp').addEventListener('click', () => irAPestana(1));
$('.lk-pestanas').addEventListener('keydown', (e) => {
  const i = PESTANAS.findIndex((p) => $(p.tab) === document.activeElement);
  if (i < 0) return;
  const ir = { ArrowRight: (i + 1) % 2, ArrowLeft: (i + 1) % 2, Home: 0, End: 1 }[e.key];
  if (ir === undefined) return;
  e.preventDefault();
  irAPestana(ir, true);
});
window.addEventListener('popstate', alCambiarHash);
window.addEventListener('hashchange', alCambiarHash);
alCambiarHash();

// ─── El mes ───

function avisar(texto = '') {
  $('#dp-msg-texto').textContent = texto;
  $('#dp-msg').hidden = !texto;
}

function pintarNavegacion() {
  $('#dp-titulo').textContent = tituloMes(disp.mes);
  const ant = otroMes(disp.mes, -1);
  const sig = otroMes(disp.mes, 1);
  $('#dp-ant').setAttribute('aria-label', `Ir a ${MESES[Number(ant.slice(5)) - 1]}`);
  $('#dp-sig').setAttribute('aria-label', `Ir a ${MESES[Number(sig.slice(5)) - 1]}`);
  $('#dp-ant').disabled = ant < PRIMER_MES;
  $('#dp-sig').disabled = `${sig}-01` > sumarDias(hoy(), MAX_DIAS_ADELANTE);
}

function pintar() {
  const { datos } = disp;
  // Mientras carga otro mes (o si falló) la grilla queda vacía: nunca el mes viejo bajo el título nuevo.
  if (datos.mes !== disp.mes) return;
  pintarMes($('#dp-mes'), datos, { mes: datos.mes, hoy: hoy(), abierto: disp.abierto, ocultas: [...ocultas] });
  pintarSemanas(datos, { horario: (id) => ganchos.horario?.(id), consultorio: () => ganchos.consultorio?.() });
}

// Pide el mes (por defecto el que se ve). Devuelve false sin sesión.
export async function cargarMes(mes = disp.mes ?? mesDe(hoy())) {
  const seq = ++disp.seq;
  const cambiaMes = mes !== disp.mes;
  disp.mes = mes;
  disp.cargando = true;
  pintarNavegacion();
  const grilla = $('#dp-mes');
  // Al cambiar de mes la grilla vieja se va: no se mezcla un mes con el título de otro.
  if (cambiaMes && disp.datos?.mes !== mes) grilla.replaceChildren();
  grilla.setAttribute('aria-busy', 'true');
  $('#dp-cargando').hidden = Boolean(grilla.childElementCount);
  const r = await fetch(`/api/equipo/disponibilidad?mes=${encodeURIComponent(mes)}`, { cache: 'no-store' }).catch(() => null);
  if (seq !== disp.seq) return undefined; // llegó otra respuesta más nueva
  disp.cargando = false;
  grilla.removeAttribute('aria-busy');
  $('#dp-cargando').hidden = true;
  if (r?.status === 401) { mostrarLogin(); return false; }
  const d = r ? await r.json().catch(() => null) : null;
  if (seq !== disp.seq) return undefined;
  // 503 (no se pudo leer D1 o Google) o 400: el texto del servidor; sin red, el del resto del panel.
  if (!r?.ok || !d?.ok) { avisar(d?.error || MSJ_CARGA); return true; }
  avisar();
  disp.datos = d;
  // Fuera de producción (versión de prueba, local) el panel no escribe avisos en Google: se dice.
  $('#dp-prueba').hidden = d.avisosCalendario !== false;
  pintar();
  ganchos.cargado?.(d);
  if (disp.abierto && diaDe(disp.abierto) && !diaDe(disp.abierto).sinDatos) abrirDia(disp.abierto, { recarga: true });
  else if (disp.abierto) cerrarDia({ forzar: true });
  return true;
}
export const recargarMes = () => cargarMes(disp.mes);

// panel.js la llama tras confirmar la sesión (al entrar y al volver a la pestaña del navegador).
export function refrescarDisponibilidad() {
  if (!enDisponibilidad()) return;
  refrescarHistorial();
  if (!disp.borrador) cargarMes();
}

function irAMes(mes) {
  if (disp.abierto && !cerrarDia({ seguir: () => irAMes(mes) })) return;
  cargarMes(mes);
}

$('#dp-hoy').addEventListener('click', () => irAMes(mesDe(hoy())));
$('#dp-ant').addEventListener('click', () => irAMes(otroMes(disp.mes, -1)));
$('#dp-sig').addEventListener('click', () => irAMes(otroMes(disp.mes, 1)));
$('#dp-reintentar').addEventListener('click', () => cargarMes());
$('#dp-mes').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-fecha]');
  if (b) abrirDia(b.dataset.fecha);
});
for (const caja of document.querySelectorAll('#dp-filtro input[data-nutri]')) {
  caja.checked = !ocultas.has(caja.dataset.nutri);
  caja.addEventListener('change', () => {
    if (caja.checked) ocultas.delete(caja.dataset.nutri); else ocultas.add(caja.dataset.nutri);
    guardarOcultas();
    if (disp.datos) pintar();
  });
}
$('#dp-editar-consultorio').addEventListener('click', () => ganchos.consultorio?.());
montarHistorial({ salir: mostrarLogin });

// ─── El cajón del día (el marco; el contenido es de la Tarea 12) ───

// «quedan 1 h para vender · 7 de 8 h agendadas».
function subtitulo(dia) {
  const partes = [];
  if (dia.quedanMin != null) partes.push(`quedan ${horasTexto(dia.quedanMin)} h para vender`);
  partes.push(dia.sinTope || dia.topeEquipoMin == null
    ? `${horasTexto(dia.agendadoMin ?? 0)} h agendadas · sin tope`
    : `${horasTexto(dia.agendadoMin ?? 0)} de ${horasTexto(dia.topeEquipoMin)} h agendadas`);
  return partes.join(' · ');
}

export function abrirDia(fecha, { recarga = false } = {}) {
  const dia = diaDe(fecha);
  if (!dia || dia.sinDatos) return false;
  // Volver a tocar el día que ya está abierto no lo rehace: el borrador, un guardado o un
  // «Pasar a video» en curso siguen tal cual. Solo se lleva el foco al cajón.
  if (!recarga && disp.abierto === fecha && !$('#dp-cajon').hidden) { $('#dp-cajon-t').focus(); return true; }
  if (!recarga && ganchos.antesDia?.(() => abrirDia(fecha)) === false) return false;
  if (!recarga && disp.abierto && disp.abierto !== fecha && ganchos.cerrar?.(() => abrirDia(fecha)) === false) return false;
  const nuevo = disp.abierto !== fecha;
  disp.abierto = fecha;
  marcarAbierto($('#dp-mes'), fecha);
  $('#dp-cuerpo').classList.add('dp-cuerpo--cajon');
  $('#dp-cajon').hidden = false;
  $('#dp-cajon-t').textContent = fechaLarga(fecha);
  $('#dp-cajon-sub').textContent = subtitulo(dia);
  const cuerpo = $('#dp-cajon-cuerpo');
  cuerpo.replaceChildren();
  ganchos.dia?.({ fecha, dia, datos: disp.datos, cuerpo, recarga });
  if (nuevo && !recarga) $('#dp-cajon-t').focus();
  return true;
}

export function cerrarDia({ forzar = false, seguir = () => cerrarDia() } = {}) {
  if (!disp.abierto) return true;
  if (!forzar && ganchos.cerrar?.(seguir) === false) return false;
  const fecha = disp.abierto;
  disp.abierto = null;
  disp.borrador = false;
  marcarAbierto($('#dp-mes'), null);
  $('#dp-cajon').hidden = true;
  $('#dp-cuerpo').classList.remove('dp-cuerpo--cajon');
  $('#dp-cajon-cuerpo').replaceChildren();
  if (!forzar) $(`#dp-mes [data-fecha="${fecha}"]`)?.focus();
  return true;
}

$('#dp-cajon-cerrar').addEventListener('click', () => cerrarDia());
