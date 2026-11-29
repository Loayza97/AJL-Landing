// «Todas las semanas» de la pestaña «Disponibilidad» (spec 2026-11-27, estado A y
// «Cómo se combinan»; Éxito 2): el editor de la semana tipo de una nutri («editar
// horario») y el del consultorio («Editar»: horario por día, almuerzo y los cuatro
// topes). Ocupa el lugar de la tarjeta y usa lo mismo que el cajón del día:
//   - cada cambio pide la vista previa (simular, 300 ms; una respuesta vieja no pinta);
//   - «Guardar» espera la vista previa del borrador que se ve, va una sola vez y manda la
//     `base` de las versiones que se leyeron al abrir: si otro guardó en medio, el 409 se
//     muestra tal cual y se vuelve a leer;
//   - solo van los días y los ajustes que cambiaron, todos con el mismo «Vale desde»;
//   - con cambios sin guardar, abrir otro editor, abrir un día o cerrar pregunta antes;
//     cambiar de mes o de pestaña no los toca (disp.borrador evita la recarga sola).
// Un editor a la vez: o el cajón del día o este (así hay un solo borrador).
import { fechaLima } from '../../server/reservas/tiempo.mjs';
import { fechaConMes } from '../../server/reservas/cambios-disponibilidad.mjs';
import { DIAS_PLURAL } from '../../server/reservas/cajon-disponibilidad.mjs';
import { textoGuardar } from '../../server/reservas/cajon-disponibilidad.mjs';
import {
  ORDEN_DIAS, originalDeNutri, cambiosDeSemanaNutri, cambiosDeConsultorio, originalesConsultorio, tramoNuevo, otroTramo,
  baseDeSemana, filaNutriEditada, editarFilaNutri, rebasarNutri, mezclarUno, editarUno, rebasarConsultorio,
} from '../../server/reservas/semana-tipo-disponibilidad.mjs';
import {
  alEditarHorario, alEditarConsultorio, antesDeAbrirDia, alCargarMes, cerrarDia, recargarMes, reiniciarHistorial, disp,
} from './panel-disponibilidad.js';
import { abrirEditarPorId } from './panel-reservas.js';
import { guardar, deshacer, pasarAVideo, pasandoAVideo } from './panel-disp-api.js';
import { crearVistaPrevia, pintarVista, pintarFuera, franjaGuardado, ultimoCambio, boton, tituloFuera } from './panel-disp-borrador.js';
import { el } from './panel-disp-mes.js';
import * as partes from './panel-disp-semana-partes.js';

const $ = (s) => document.querySelector(s);
const caja = $('#dp-sem');
const tarjeta = $('#dp-cs');
const hoy = () => fechaLima(new Date());

// Regiones aria-live que se conservan entre repintados.
const vistaEl = el('div', 'dp-vista-caja');
vistaEl.setAttribute('aria-live', 'polite');
const fueraEl = el('div', 'dp-fuera');
fueraEl.setAttribute('aria-live', 'polite');

const nuevo = () => ({
  tipo: null, id: null, // 'nutri' (id) o 'consultorio'
  semana: null, // lo leído al abrir (o al recargar sin borrador): da los originales y la `base`
  valeDesde: hoy(),
  // Lo tocado, campo por campo (parches): al cambiar «Vale desde» se mezcla sobre lo que vale
  // en esa fecha, así lo no tocado nunca sale de otra versión.
  dias: new Map(), almuerzo: undefined, topes: {},
  // Avisos del último cambio de «Vale desde» (se borran en el siguiente o al recargar sin borrador):
  descartes: new Map(), // dia | 'almuerzo' -> por qué se descartó lo tocado
  sinEfecto: new Map(), // dia -> lo tocado (modalidad o «se repite») no cambia nada: ese día no viene
  guardando: false, deshaciendo: false, guardado: null, mensaje: null, salir: null, sucio: false,
  incierto: false, confirmandoVideo: null, abriendoCita: false, mensajesCita: {},
});
let st = nuevo();

const nutricionistas = () => disp.datos?.nutricionistas ?? [];
const nombre = () => nutricionistas().find((n) => n.id === st.id)?.nombre ?? st.id;
function cambiosActuales() {
  if (st.tipo === 'nutri') return cambiosDeSemanaNutri({ id: st.id, valeDesde: st.valeDesde, ediciones: st.dias, filas: st.semana.porNutri[st.id] ?? [] });
  if (st.tipo === 'consultorio') return cambiosDeConsultorio({ valeDesde: st.valeDesde, semana: st.semana, ed: { dias: st.dias, almuerzo: st.almuerzo, topes: st.topes } });
  return [];
}

const vista = crearVistaPrevia({ nutricionistas, alCambiar: () => pintarPrevia() });

function limpiarBorrador() {
  st.dias = new Map();
  st.almuerzo = undefined;
  st.topes = {};
  st.descartes = new Map();
  st.sinEfecto = new Map();
  st.salir = null;
  st.sucio = false;
  disp.borrador = false;
  vista.reiniciar();
}

// ─── Abrir y cerrar ───

function abrir(tipo, id = null) {
  if (!disp.datos) return;
  if (st.tipo === tipo && st.id === id) { enfocar(); return; } // el mismo editor: nada se pierde
  if (st.guardando || st.deshaciendo) return;
  if (st.sucio) { preguntar(() => abrir(tipo, id)); return; }
  // El cajón del día con cambios sin guardar pregunta él (y sigue aquí con «Descartar y seguir»).
  if (disp.abierto && !cerrarDia({ seguir: () => abrir(tipo, id) })) return;
  vista.reiniciar();
  st = nuevo();
  Object.assign(st, { tipo, id, semana: disp.datos.semana });
  tarjeta.hidden = true;
  caja.hidden = false;
  pintar();
  caja.scrollIntoView({ block: 'start' });
  enfocar();
}

function enfocar() { $('#dp-sem-t')?.focus({ preventScroll: true }); }

function cerrar() {
  if (st.guardando || st.deshaciendo) return false;
  if (st.sucio) { preguntar(cerrar); return false; }
  const tipo = st.tipo;
  const id = st.id;
  vista.reiniciar();
  st = nuevo();
  caja.replaceChildren();
  caja.hidden = true;
  tarjeta.hidden = false;
  (tipo === 'nutri' ? $(`#dp-nutris [data-horario="${CSS.escape(id)}"]`) : $('#dp-editar-consultorio'))?.focus();
  return true;
}

// «Tienes cambios sin guardar…» dentro del editor; `seguir` va después de «Descartar y seguir».
function preguntar(seguir) {
  st.salir = seguir;
  pintar('salir-no');
  caja.querySelector('.dp-sem-salir')?.scrollIntoView({ block: 'center' });
}

// ─── Pintar ───

const ctx = () => ({ st, act, hoy: hoy(), datos: disp.datos });

function pintar(foco) {
  if (!st.tipo) return;
  const activo = caja.contains(document.activeElement) ? document.activeElement?.dataset?.foco : null;
  const c = ctx();
  const hijos = [];
  const punto = el('i', 'dp-dot');
  const titulo = el('h4', 'dp-sem-h', ...(st.tipo === 'nutri' ? [punto, `Semana tipo de ${nombre()}`] : ['El consultorio, todas las semanas']));
  if (st.tipo === 'nutri') punto.style.background = nutricionistas().find((n) => n.id === st.id)?.color ?? '#6B6B6B';
  titulo.id = 'dp-sem-t';
  titulo.tabIndex = -1;
  hijos.push(el('div', 'dp-sem-top', titulo, boton('Cerrar', 'dp-b2', () => cerrar(), { foco: 'cerrar-sem', 'aria-label': 'Cerrar el editor y volver a «Todas las semanas»' })));
  // Otra nutri sin cerrar: con cambios sin guardar, pregunta antes.
  if (st.tipo === 'nutri') {
    const otras = el('div', 'dp-grupo dp-sem-otras', ...nutricionistas().map((n) => boton(n.nombre, '', () => abrir('nutri', n.id),
      { 'aria-pressed': String(n.id === st.id), foco: `otra-${n.id}` })));
    otras.setAttribute('role', 'group');
    otras.setAttribute('aria-label', 'Semana tipo de');
    hijos.push(otras);
  }
  if (st.salir) {
    const g = el('div', 'dp-conf dp-sem-salir', el('p', 't', st.tipo === 'nutri' ? `Tienes cambios sin guardar en la semana de ${nombre()}.` : 'Tienes cambios sin guardar en el consultorio.'),
      el('div', 'dp-conf-acc',
        boton('Descartar y seguir', 'dp-bpel', () => { const seguir = st.salir; limpiarBorrador(); seguir(); }, { foco: 'salir-si' }),
        boton('Seguir editando', 'dp-b2', () => { st.salir = null; pintar(); }, { foco: 'salir-no' })));
    g.setAttribute('role', 'alertdialog');
    g.setAttribute('aria-label', 'Cambios sin guardar');
    hijos.push(g);
  }
  if (st.mensaje) {
    const m = el('div', st.mensaje.tipo === 'error' ? 'dp-alerta' : 'dp-ok', el('span', '', st.mensaje.texto));
    m.setAttribute('role', st.mensaje.tipo === 'error' ? 'alert' : 'status');
    hijos.push(m);
  }
  if (st.guardado && !st.sucio) hijos.push(franjaGuardado({ alDeshacer: deshacerGuardado, deshaciendo: st.deshaciendo }));

  const programadoEn = new Set();
  if (st.tipo === 'nutri') {
    hijos.push(el('p', 'dp-ayuda', `Vale para todas las semanas desde «Vale desde». Un cambio de un día (en el cajón del día) manda sobre esto. Los tramos se recortan al horario del consultorio.`));
    const tabla = el('div', 'dp-sem-tabla', partes.cabecera(['Día', 'Tramos', 'Modalidad', 'Se repite']), ...ORDEN_DIAS.map((d) => partes.filaNutri(c, d)));
    hijos.push(tabla);
    for (const v of st.semana.porNutri[st.id] ?? []) if (v.valeDesde > c.hoy) programadoEn.add(v.valeDesde);
  } else {
    hijos.push(el('p', 'dp-ayuda', 'Vale para todas las semanas desde «Vale desde». Un cambio de un día (en el cajón del día) manda sobre esto.'));
    hijos.push(el('div', 'dp-sem-tabla', partes.cabecera(['Día', 'Horario']), ...ORDEN_DIAS.map((d) => partes.filaConsultorio(c, d)), partes.almuerzo(c)));
    hijos.push(el('h5', 'dp-sec', 'Topes'), partes.topes(c), el('p', 'dp-ayuda', 'Fijo: una sola cita presencial a la vez (consultorio único). Eso no se cambia aquí.'));
    for (const v of [...st.semana.consultorio, ...st.semana.ajustes.filter((a) => a.clave !== 'palabras_clave')]) if (v.valeDesde > c.hoy) programadoEn.add(v.valeDesde);
  }
  hijos.push(partes.valeDesde(c, programadoEn));
  for (const t of [...st.descartes.values(), ...st.sinEfecto.values()]) { const p = el('p', 'dp-aviso', t); p.setAttribute('role', 'status'); hijos.push(p); }
  hijos.push(vistaEl, fueraEl);
  const ultimo = ultimoCambio(disp.datos);
  if (ultimo) hijos.push(ultimo);
  hijos.push(pie());
  caja.replaceChildren(...hijos);
  caja.inert = st.guardando;
  pintarPrevia();
  const objetivo = foco ?? activo;
  if (objetivo) caja.querySelector(`[data-foco="${CSS.escape(objetivo)}"]`)?.focus({ preventScroll: true });
}

let pieEl = null;
function pie() {
  const g = boton('Guardar', 'dp-b1', guardarBorrador, { foco: 'guardar' });
  const d = boton('Descartar', 'dp-b2', descartar, { foco: 'descartar' });
  const resumen = el('div', 'dp-pie-resumen');
  pieEl = el('div', 'dp-sem-pie', resumen, el('div', 'dp-pie-acc', g, d));
  Object.assign(pieEl, { guardar: g, descartar: d, resumen });
  return pieEl;
}

// La vista previa, la caja roja y el pie, sin repintar el editor (no se pierde el foco).
// El pie fijo dice en una línea cómo queda, junto a «Guardar»; «Ver» lleva a la vista previa.
function pintarPrevia() {
  if (!st.tipo || !pieEl) return;
  const { v } = vista;
  pintarVista(vistaEl, vista);
  pintarFuera(fueraEl, v.estado === 'listo' ? v.fuera : [], {
    titulo: tituloFuera(v.fuera.length), ayuda: 'Son citas ya agendadas que dejan de caber. Guardar no las mueve ni le avisa a nadie.', ...opcionesFuera() });
  const cambios = cambiosActuales();
  let texto = null;
  let clase = 'dp-pie-t';
  if (!cambios.length) texto = null;
  else if (v.estado === 'cargando') texto = 'Calculando cómo queda…';
  else if (v.estado === 'invalido' || v.estado === 'error') { texto = v.error; clase += ' dp-pie-t--rojo'; }
  else if (v.estado === 'listo') {
    texto = v.fuera.length ? `${tituloFuera(v.fuera.length)}.` : 'Ninguna cita agendada queda fuera.';
    if (v.fuera.length) clase += ' dp-pie-t--rojo';
  }
  const nodo = pieEl.resumen;
  if (!texto) { nodo.replaceChildren(); nodo.hidden = true; } else {
    nodo.hidden = false;
    nodo.replaceChildren(el('span', clase, texto), boton('Ver', 'dp-txt', () => (fueraEl.hidden ? vistaEl : fueraEl).scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
      { foco: 'ver-vista', 'aria-label': 'Ver la vista previa' }));
  }
  const lista = vista.lista(cambios);
  pieEl.guardar.disabled = !cambios.length || st.guardando || !lista;
  pieEl.guardar.textContent = st.guardando ? 'Guardando…' : textoGuardar(lista ? v.fuera.length : 0);
  pieEl.descartar.disabled = !cambios.length && !st.dias.size && st.almuerzo === undefined && !Object.keys(st.topes).length;
}

// Después de cada cambio del borrador: vista previa, marca de borrador y repintar.
function cambio(foco) {
  const cambios = cambiosActuales();
  st.sucio = cambios.length > 0;
  disp.borrador = st.sucio;
  st.mensaje = null;
  vista.pedir(cambios);
  pintar(foco);
}

// ─── Acciones (las usan las piezas de panel-disp-semana-partes.js) ───

// Lo que vale ese día en «Vale desde» y la fila que se ve (el parche encima).
const origNutri = (dia) => originalDeNutri(st.semana.porNutri[st.id] ?? [], dia, st.valeDesde);
const filaNutri = (dia) => filaNutriEditada(st.dias.get(dia), origNutri(dia)).fila;
const origCons = () => originalesConsultorio(st.semana, st.valeDesde);
function fijar(mapa, clave, p) { if (p) mapa.set(clave, p); else mapa.delete(clave); }
// `como`: { tocado: [i, j] } al cambiar una hora; { estructura: true } al quitar o agregar un tramo.
function editarNutri(dia, campos, foco, como) {
  fijar(st.dias, dia, editarFilaNutri(st.dias.get(dia), origNutri(dia), campos, como));
  st.descartes.delete(dia);
  st.sinEfecto.delete(dia);
  cambio(foco);
}

// Al cambiar «Vale desde»: lo tocado se mezcla sobre lo que vale en la fecha nueva; lo que no
// se puede mezclar (p. ej., se agregó un tramo y esa fecha tiene otro horario) se descarta y se dice.
// Los avisos de la fecha anterior se borran: hablan de otra fecha.
function rebasar(fecha) {
  st.descartes = new Map();
  st.sinEfecto = new Map();
  const desde = `desde el ${fechaConMes(fecha)}`;
  if (st.tipo === 'nutri') {
    const r = rebasarNutri(st.dias, st.semana.porNutri[st.id] ?? [], fecha);
    st.dias = r.ediciones;
    for (const dia of r.descartados) {
      st.descartes.set(dia, `Los ${DIAS_PLURAL[dia]}: el horario que pusiste no encaja con el que vale ${desde}, así que se descartó. Vuelve a ponerlo si hace falta.`);
    }
    for (const dia of r.sinEfecto) {
      st.sinEfecto.set(dia, `Los ${DIAS_PLURAL[dia]}: ${desde} ${nombre()} no viene, así que lo que cambiaste (modalidad o «se repite») no cambia nada. Para que venga, agrega un tramo.`);
    }
  } else {
    const r = rebasarConsultorio({ dias: st.dias, almuerzo: st.almuerzo }, st.semana, fecha);
    st.dias = r.dias;
    st.almuerzo = r.almuerzo;
    for (const d of r.descartados) {
      st.descartes.set(d, d === 'almuerzo'
        ? `Almuerzo: lo que pusiste no encaja con el que vale ${desde}, así que se descartó. Vuelve a ponerlo si hace falta.`
        : `El consultorio los ${DIAS_PLURAL[d]}: lo que pusiste no encaja con lo que vale ${desde}, así que se descartó. Vuelve a ponerlo si hace falta.`);
    }
  }
  return st.descartes.size + st.sinEfecto.size > 0;
}

const act = {
  tramo(dia, i, j, valor) {
    const tramos = filaNutri(dia).tramos.map((t) => [...t]);
    tramos[i][j] = valor;
    editarNutri(dia, { tramos }, `t-${dia}-${i}-${j}`, { tocado: [i, j] });
  },
  quitarTramo(dia, i) {
    const tramos = filaNutri(dia).tramos.filter((_, k) => k !== i).map((t) => [...t]);
    editarNutri(dia, { tramos }, tramos.length ? `q-${dia}-${Math.min(i, tramos.length - 1)}` : `mas-${dia}`, { estructura: true });
  },
  agregarTramo(dia) {
    const tramos = filaNutri(dia).tramos.map((t) => [...t]);
    const nuevo = tramos.length ? otroTramo(tramos) : tramoNuevo(st.semana.consultorio, dia, st.valeDesde);
    if (!nuevo) return;
    tramos.push(nuevo);
    editarNutri(dia, { tramos }, `t-${dia}-${tramos.length - 1}-0`, { estructura: true });
  },
  modalidad(dia, v) { editarNutri(dia, { modalidad: v }, `m-${dia}`); },
  repite(dia, v) { editarNutri(dia, { cadaDosSemanas: v === 'cada' ? null : v }, `r-${dia}`); },
  // La fila del consultorio que se ve ese día (el parche encima de lo que vale).
  consultorioDe(dia) { return mezclarUno(st.dias.get(dia), origCons().dias[dia]).valor; },
  almuerzoDe() { return mezclarUno(st.almuerzo, origCons().almuerzo).valor; },
  // `tocado`: la hora que se cambió (0 abre, 1 cierra), para no perderla al cambiar «Vale desde».
  consultorio(dia, tramo, tocado = null) {
    fijar(st.dias, dia, editarUno(origCons().dias[dia], tramo, { antes: st.dias.get(dia), tocado }));
    st.descartes.delete(dia);
    cambio(tramo ? `c-${dia}-0` : `cc-${dia}`);
  },
  // Al abrir un día cerrado: el horario que tenía, o el de otro día abierto, o 9 a 19.
  tramoParaAbrir(dia) {
    return origCons().dias[dia] ?? ORDEN_DIAS.map((d) => act.consultorioDe(d)).find(Boolean) ?? [540, 1140];
  },
  almuerzo(v, tocado = null) {
    st.almuerzo = editarUno(origCons().almuerzo, v, { antes: st.almuerzo, tocado }) ?? undefined;
    st.descartes.delete('almuerzo');
    cambio(v ? 'alm-0' : 'alm-x');
  },
  // Un tope es un valor elegido: vale tal cual en cualquier fecha. Igual al que vale, deja de estar tocado.
  tope(clave, v) {
    const t = { ...st.topes };
    if (v === origCons().topes[clave]) delete t[clave]; else t[clave] = v;
    st.topes = t;
    cambio(`tope-${clave}`);
  },
  valeDesde(v) {
    st.valeDesde = v;
    const descarto = rebasar(v);
    cambio('vale');
    // La línea de lo descartado va justo debajo de «Vale desde»: se trae a la vista sin sacar de ella la lista.
    if (descarto) caja.querySelector('.dp-sem-vale ~ .dp-aviso:last-of-type')?.scrollIntoView({ block: 'nearest' });
  },
};

async function descartar() {
  const incierto = st.incierto;
  limpiarBorrador();
  st.mensaje = null;
  st.incierto = false;
  pintar('descartar');
  // Tras un guardado sin respuesta, lo leído puede estar viejo: se vuelve a leer.
  if (incierto) await recargarMes();
}

// ─── Citas fuera: abrir, WhatsApp y pasar a video (como en el cajón) ───

function opcionesFuera() {
  return {
    confirmando: st.confirmandoVideo,
    pasando: pasandoAVideo,
    mensajes: st.mensajesCita,
    alAbrir: abrirCita,
    alPedirVideo: (f) => { st.confirmandoVideo = f.reservaId; st.mensajesCita = {}; pintar(`video-si-${f.reservaId}`); },
    alCancelarVideo: () => { if (pasandoAVideo(st.confirmandoVideo)) return; const id = st.confirmandoVideo; st.confirmandoVideo = null; pintar(`video-${id}`); },
    alConfirmarVideo: confirmarVideo,
  };
}

async function refrescarTrasCita() {
  if (st.sucio) vista.reintentar();
  await recargarMes();
}

async function abrirCita(f) {
  if (st.abriendoCita) return;
  st.abriendoCita = true;
  st.mensajesCita = {};
  const r = await abrirEditarPorId(f.reservaId, { alGuardar: refrescarTrasCita }).finally(() => { st.abriendoCita = false; });
  if (!r.ok && r.error) { st.mensajesCita = { [f.reservaId]: r.error }; pintar(`abrir-${f.reservaId}`); }
}

// Va contra la disponibilidad guardada; una sola vez por cita (panel-disp-api.js).
async function confirmarVideo(f) {
  if (pasandoAVideo(f.reservaId)) return;
  const mio = st;
  const envio = pasarAVideo(f);
  pintar(`video-si-${f.reservaId}`);
  const r = await envio;
  if (r.enVuelo) return;
  if (st === mio) {
    st.confirmandoVideo = null;
    st.mensajesCita = r.ok ? {} : { [f.reservaId]: r.status === 401 ? 'Vuelve a entrar e inténtalo otra vez.'
      : r.status === 0 ? 'No sabemos si se pasó a video (se cortó la conexión). Revisa la cita antes de volver a intentarlo.' : r.error };
    if (r.ok) st.mensaje = { tipo: 'ok', texto: r.calendario === 'pendiente'
      ? `La cita de las ${f.hora} pasó a video. El evento de Google Calendar no se pudo actualizar: revísalo a mano.`
      : `La cita de las ${f.hora} pasó a video. Al paciente le llegó el aviso.` };
    pintar();
  }
  await refrescarTrasCita();
}

// ─── Guardar y deshacer ───

async function guardarBorrador() {
  const cambios = cambiosActuales();
  if (!cambios.length || !vista.lista(cambios) || st.guardando) return; // un doble clic no manda dos lotes
  const mio = st;
  st.guardando = true;
  pintar();
  const r = await guardar(cambios, baseDeSemana(cambios, st.semana));
  mio.guardando = false;
  if (st !== mio) return;
  if (r.ok) {
    limpiarBorrador();
    st.incierto = false;
    st.guardado = r.lote ? { lote: r.lote } : null;
    st.mensaje = r.lote ? null : { tipo: 'ok', texto: 'No había nada que cambiar.' };
    await recargarMes(); // alCargarMes toma la semana recién guardada
    reiniciarHistorial();
    pintar('deshacer');
    return;
  }
  if (r.status === 409) {
    limpiarBorrador();
    st.guardado = null;
    st.mensaje = { tipo: 'error', texto: st.incierto ? `${r.error} Puede ser tu guardado de recién, el que se cortó: míralo en el historial.` : r.error };
    st.incierto = false;
    await recargarMes();
    reiniciarHistorial();
    pintar();
    return;
  }
  if (r.status === 0) {
    // Sin respuesta: pudo guardarse o no. El borrador se queda (y lo leído también: si se guardó, el próximo guardado da 409).
    st.incierto = true;
    st.mensaje = { tipo: 'error', texto: 'No sabemos si se guardó (se cortó la conexión). Revisa el historial antes de volver a guardar.' };
    await recargarMes();
    reiniciarHistorial();
    pintar();
    return;
  }
  st.mensaje = { tipo: 'error', texto: r.status === 401 ? 'Vuelve a entrar y toca «Guardar» otra vez: tus cambios siguen aquí.' : r.error };
  pintar();
}

async function deshacerGuardado() {
  if (!st.guardado || st.deshaciendo) return;
  const mio = st;
  st.deshaciendo = true;
  pintar('deshacer');
  const r = await deshacer(st.guardado.lote);
  mio.deshaciendo = false;
  if (st !== mio) return;
  if (r.ok) {
    st.guardado = null;
    st.mensaje = { tipo: 'ok', texto: 'Listo: se deshizo el cambio. La web vuelve a lo de antes.' };
    await recargarMes();
    reiniciarHistorial();
  } else {
    if (r.status === 404) st.guardado = null;
    st.mensaje = { tipo: 'error', texto: r.status === 401 ? 'Vuelve a entrar e inténtalo otra vez.'
      : r.status === 0 ? 'No sabemos si se deshizo (se cortó la conexión). Revisa el historial antes de volver a intentarlo.' : r.error };
    if (r.status === 0) { await recargarMes(); reiniciarHistorial(); }
  }
  pintar('cerrar-sem');
}

// ─── Enganche con el marco ───

alEditarHorario((id) => abrir('nutri', id));
alEditarConsultorio(() => abrir('consultorio'));

// Abrir un día cierra este editor (un borrador a la vez); con cambios sin guardar, pregunta.
antesDeAbrirDia((seguir) => {
  if (!st.tipo) return true;
  if (st.guardando || st.deshaciendo) return false;
  if (st.sucio) { preguntar(seguir); return false; }
  cerrar();
  return true;
});

// Un mes nuevo trae la semana de nuevo: sin borrador se toma (los originales y la `base`);
// con borrador se queda lo leído al empezar (si otro guardó en medio, guardar da 409).
alCargarMes((datos) => {
  if (!st.tipo || st.sucio || st.guardando) return;
  st.semana = datos.semana;
  // Sin borrador, lo tocado que quedó (igual a lo que valía) no se arrastra a la semana nueva.
  st.dias = new Map();
  st.almuerzo = undefined;
  st.topes = {};
  // Y los avisos de un «Vale desde» anterior ya no dicen nada de lo que se ve.
  st.descartes = new Map();
  st.sinEfecto = new Map();
  pintar();
});
