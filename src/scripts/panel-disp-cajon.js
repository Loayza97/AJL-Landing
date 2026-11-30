// Cajón del día de la pestaña «Disponibilidad» (spec 2026-11-27, «Cajón del día»,
// estados B, C y D; Éxito 1). Se engancha al marco de panel-disponibilidad.js con
// alAbrirDia / alCerrarDia y guarda aquí el borrador de ese día:
//   - cada cambio pide la vista previa (simular, 300 ms) y nada se guarda hasta «Guardar»;
//   - «Guardar» espera la vista previa del borrador que se ve y manda la `base` que se
//     leyó al empezar a editar: si otro guardó en medio, el 409 se muestra tal cual y el
//     cajón se recarga;
//   - con cambios sin guardar, cambiar de día o de mes pregunta en el cajón; cambiar de
//     pestaña los conserva (disp.borrador evita la recarga del mes).
// Bajo 900 px el cajón tapa la pantalla: Escape lo cierra y el foco no sale de él.
import { fechaCorta } from '../../server/reservas/cambios-disponibilidad.mjs';
import {
  editorDeNutri, cambiosDelCajon, baseDelLote, versionDelDia, textoGuardar, rangoIncompleto, fechasDelRangoConMotivo,
} from '../../server/reservas/cajon-disponibilidad.mjs';
import { celdaMes } from '../../server/reservas/vista-disponibilidad.mjs';
import { alAbrirDia, alCerrarDia, cerrarDia, recargarMes, reiniciarHistorial, disp } from './panel-disponibilidad.js';
import { abrirEditarPorId } from './panel-reservas.js';
import { guardar, deshacer, simular, pasarAVideo, pasandoAVideo } from './panel-disp-api.js';
import { crearVistaPrevia, pintarVista, pintarFuera, franjaGuardado, ultimoCambio, boton, tituloFuera } from './panel-disp-borrador.js';
import { el } from './panel-disp-mes.js';
import * as partes from './panel-disp-cajon-partes.js';

const $ = (s) => document.querySelector(s);
const ESTRECHO = window.matchMedia('(max-width: 899px)');
const cuerpo = $('#dp-cajon-cuerpo');
const cajon = $('#dp-cajon');

// Nodos que se conservan entre repintados: las regiones aria-live anuncian sus cambios.
const vistaEl = el('div', 'dp-vista-caja');
vistaEl.setAttribute('aria-live', 'polite');
const fueraEl = el('div', 'dp-fuera');
fueraEl.setAttribute('aria-live', 'polite');
const pendientesEl = el('div', 'dp-fuera');
const cierreFueraEl = el('div', 'dp-fuera');

const nuevo = () => ({
  fecha: null, dia: null,
  basePorFecha: {}, porNutri: {}, // lo leído al empezar a editar: va en la `base` de guardar
  clinicaSemana: null, almuerzoSemana: null, topeSemana: null,
  ediciones: new Map(), abiertas: new Set(), equipo: {}, editandoEquipo: null, agregando: false,
  cierre: null, guardando: false, deshaciendo: false, sucio: false,
  mensaje: null, guardado: null, salir: null,
  confirmandoVideo: null, abriendoCita: false, mensajesCita: {},
  incierto: false, // el último guardado se cortó sin respuesta: puede haberse guardado
});
let st = nuevo();

const nutricionistas = () => disp.datos?.nutricionistas ?? [];
const cambiosActuales = () => cambiosDelCajon({ fecha: st.fecha, equipo: st.equipo, ediciones: st.ediciones, nutricionistas: nutricionistas() });

const vista = crearVistaPrevia({ nutricionistas, alCambiar: () => actualizar() });

// Lo leído del mes para este borrador. Se toma al abrir y al recargar sin cambios
// pendientes; con un borrador se conserva (si otro guardó en medio, guardar da 409).
function leerBase() {
  const datos = disp.datos;
  st.basePorFecha = Object.fromEntries(datos.dias.filter((d) => !d.sinDatos).map((d) => [d.fecha, d.base]));
  st.porNutri = datos.semana.porNutri;
  st.clinicaSemana = versionDelDia(datos.semana.consultorio, st.fecha)?.tramos?.[0] ?? null;
  const ajuste = (clave) => datos.semana.ajustes.filter((a) => a.clave === clave && a.valeDesde <= st.fecha)
    .reduce((m, a) => (!m || a.valeDesde > m.valeDesde ? a : m), null)?.valor ?? null;
  st.almuerzoSemana = ajuste('almuerzo');
  st.topeSemana = ajuste(new Date(`${st.fecha}T12:00:00Z`).getUTCDay() === 6 ? 'tope_equipo_sabado' : 'tope_equipo_semana');
}

function limpiarBorrador() {
  st.ediciones = new Map();
  st.abiertas = new Set();
  st.equipo = {};
  st.editandoEquipo = null;
  st.agregando = false;
  st.cierre = null;
  st.salir = null;
  st.sucio = false;
  disp.borrador = false;
  vista.reiniciar();
}

// ─── Qué estado del cajón toca ───

const soloLectura = () => st.dia.pasado || bloqueadoPorGoogle();
function bloqueadoPorGoogle() {
  if (st.dia.pasado || st.dia.cerrado) return false;
  const c = celdaMes(st.dia, { nutricionistas: nutricionistas() });
  return c.clase === 'bq' && Boolean(c.nota?.startsWith('Google Calendar'));
}

// ─── Pintar ───

const ctx = () => ({ st, datos: disp.datos, act });

// Repinta el cuerpo entero y devuelve el foco a lo que se tocó (data-foco).
function pintar(foco) {
  if (!st.dia || !disp.datos) return;
  const activo = cuerpo.contains(document.activeElement) ? document.activeElement?.dataset?.foco : null;
  const c = ctx();
  const hijos = [];
  if (st.mensaje) {
    const m = el('div', st.mensaje.tipo === 'error' ? 'dp-alerta' : 'dp-ok', el('span', '', st.mensaje.texto));
    m.setAttribute('role', st.mensaje.tipo === 'error' ? 'alert' : 'status');
    hijos.push(m);
  }
  if (st.guardado && !st.sucio) {
    hijos.push(franjaGuardado({ alDeshacer: deshacerGuardado, deshaciendo: st.deshaciendo }));
  }
  if (st.salir) {
    const g = el('div', 'dp-conf', el('p', 't', `Tienes cambios sin guardar del ${fechaCorta(st.fecha)}.`),
      el('div', 'dp-conf-acc',
        boton('Descartar y seguir', 'dp-bpel', () => { const seguir = st.salir; limpiarBorrador(); st.salir = null; seguir(); }, { foco: 'salir-si' }),
        boton('Seguir editando', 'dp-b2', () => { st.salir = null; pintar(); }, { foco: 'salir-no' })));
    g.setAttribute('role', 'alertdialog');
    g.setAttribute('aria-label', 'Cambios sin guardar');
    hijos.push(g);
  }

  if (st.dia.pasado) {
    hijos.push(...partes.estadoPasado(c));
  } else if (bloqueadoPorGoogle()) {
    hijos.push(partes.estadoBloqueado(c), partes.porReprogramar(c, pendientesEl));
  } else if (st.cierre) {
    hijos.push(partes.confirmarCierre(c, cierreFueraEl));
  } else {
    if (st.dia.fuera.length) hijos.push(partes.porReprogramar(c, pendientesEl));
    const google = partes.eventosDeGoogle(st.dia);
    if (google) hijos.push(google);
    hijos.push(...(st.dia.cerrado ? partes.consultorioCerrado(c) : partes.consultorio(c)));
    hijos.push(...partes.nutris(c));
    hijos.push(vistaEl, fueraEl);
  }
  const ultimo = ultimoCambio(disp.datos);
  if (ultimo) hijos.push(ultimo);
  if (!soloLectura() && !st.cierre) hijos.unshift(pie()); // arriba: se ve sin bajar
  cuerpo.replaceChildren(...hijos);
  cuerpo.inert = st.guardando;
  pintarPrevia();
  const objetivo = foco ?? activo;
  if (objetivo) cuerpo.querySelector(`[data-foco="${CSS.escape(objetivo)}"]`)?.focus();
  if (st.salir) cuerpo.querySelector('[role="alertdialog"]')?.scrollIntoView({ block: 'nearest' }); // entero, bajo la barra
}

let pieEl = null;
function pie() {
  const g = boton('Guardar', 'dp-b1', guardarBorrador, { foco: 'guardar' });
  const d = boton('Descartar', 'dp-b2', descartar, { foco: 'descartar' });
  const resumen = el('div', 'dp-pie-resumen');
  pieEl = el('div', 'dp-pie', el('div', 'dp-pie-acc', g, d), resumen);
  pieEl.guardar = g;
  pieEl.descartar = d;
  pieEl.resumen = resumen;
  return pieEl;
}

async function descartar() {
  const incierto = st.incierto;
  limpiarBorrador();
  st.mensaje = null;
  st.incierto = false;
  pintar('descartar');
  // Tras un guardado sin respuesta, lo leído puede estar viejo: se vuelve a leer para que el
  // próximo guardado no dé un 409 falso.
  if (incierto) await recargarMes();
}

// En la barra fija, lo que dice la vista previa en una línea (sin mover el cajón): quien va a
// tocar «Guardar» ve que falta guardar y si quedan citas fuera; «Ver» lleva a la vista previa o a la caja roja.
function pintarResumen(falta, cambios) {
  const { v } = vista;
  const nodo = pieEl.resumen;
  let texto = null;
  let clase = 'dp-pie-t';
  if (falta) { texto = falta; clase += ' dp-pie-t--rojo'; }
  else if (!cambios.length) texto = null;
  else if (v.estado === 'cargando') texto = 'Calculando cómo queda…';
  else if (v.estado === 'invalido' || v.estado === 'error') { texto = v.error; clase += ' dp-pie-t--rojo'; }
  else if (v.estado === 'listo') {
    texto = `Sin guardar. ${v.fuera.length ? tituloFuera(v.fuera.length) : 'Ninguna cita queda fuera'}.`;
    if (v.fuera.length) clase += ' dp-pie-t--rojo';
  }
  if (!texto) { nodo.replaceChildren(); nodo.hidden = true; return; }
  nodo.hidden = false;
  const ver = boton('Ver', 'dp-txt', () => (fueraEl.hidden ? vistaEl : fueraEl).scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
    { foco: 'ver-vista', 'aria-label': 'Ver la vista previa' });
  // replaceChildren nativo: un null se pintaría como texto «null».
  nodo.replaceChildren(el('span', clase, texto), ...(falta ? [] : [ver]));
}

// Lo que cambia con cada tecla o respuesta, sin repintar el editor (no se pierde el foco).
function pintarPrevia() {
  if (!st.dia || soloLectura() || st.cierre) return;
  const falta = rangoIncompleto(st.ediciones, nutricionistas());
  const { v } = vista;
  if (falta) {
    const p = el('p', 'dp-alerta', falta);
    vistaEl.replaceChildren(p);
  } else pintarVista(vistaEl, vista);
  pintarFuera(fueraEl, !falta && v.estado === 'listo' ? v.fuera : [], { titulo: tituloFuera(v.fuera.length), ...act.fuera() });
  // El cajón no se mueve solo: la barra fija dice en una línea cómo queda (pintarResumen), con «Ver».
  if (!pieEl) return;
  const cambios = cambiosActuales();
  pintarResumen(falta, cambios);
  const lista = !falta && vista.lista(cambios);
  pieEl.guardar.disabled = !cambios.length || st.guardando || !lista;
  pieEl.guardar.textContent = st.guardando ? 'Guardando…' : textoGuardar(lista ? v.fuera.length : 0);
  pieEl.descartar.disabled = !cambios.length && !st.ediciones.size && !Object.keys(st.equipo).length;
}
const actualizar = () => pintarPrevia();

// Después de cada cambio del borrador: vista previa, marca de borrador y repintar.
function cambio(foco) {
  const cambios = cambiosActuales();
  st.sucio = cambios.length > 0;
  disp.borrador = st.sucio;
  st.mensaje = null; // un mensaje viejo (guardado, 409, error) no acompaña al borrador nuevo
  // Un rango sin último día no se simula: la vista previa diría «solo ese día».
  if (rangoIncompleto(st.ediciones, nutricionistas())) vista.reiniciar(); else vista.pedir(cambios);
  pintar(foco);
}

// ─── Acciones (las usan las piezas de panel-disp-cajon-partes.js) ───

const act = {
  ed(id, campos, foco) {
    const e = st.ediciones.get(id);
    e.ed = { ...e.ed, ...campos };
    if (campos.viene === true && !e.ed.tramos.length) e.ed.tramos = [st.dia.clinica ?? [540, 1080]];
    elegidas(id);
    // Se repinta siempre (las marcas «sin guardar»); pintar() devuelve el foco a la lista o al botón.
    cambio(foco);
  },
  // «Qué días» de un rango con «Viene»: marcar o desmarcar uno.
  marcar(id, fecha, valor) {
    const e = st.ediciones.get(id);
    e.ed = { ...e.ed, marcas: { ...(e.ed.marcas ?? {}), [fecha]: valor } };
    elegidas(id);
    cambio(`marca-${id}-${fecha}`);
  },
  abrirNutri(id) {
    st.mensaje = null;
    if (!st.ediciones.has(id)) st.ediciones.set(id, editorDeNutri(st.dia, id, st.porNutri[id]));
    st.abiertas.add(id);
    pintar(`viene-${id}-${st.ediciones.get(id).ed.viene}`);
  },
  cerrarNutri(id) { st.abiertas.delete(id); pintar(`editar-${id}`); },
  soltarNutri(id) { st.ediciones.delete(id); st.abiertas.delete(id); cambio(`editar-${id}`); },
  agregar(abrir) { st.mensaje = null; st.agregando = abrir; pintar(abrir ? null : 'agregar'); if (abrir) cuerpo.querySelector('.dp-agregar button')?.focus(); },
  agregarNutri(id) {
    st.ediciones.set(id, editorDeNutri(st.dia, id, st.porNutri[id], { agregar: true }));
    st.abiertas.add(id);
    st.agregando = false;
    cambio(`viene-${id}-true`);
  },
  editarEquipo(que, foco) { st.mensaje = null; st.editandoEquipo = que; pintar(foco); },
  equipo(campos, foco) {
    for (const [k, v] of Object.entries(campos)) { if (v === undefined) delete st.equipo[k]; else st.equipo[k] = v; }
    cambio(foco);
  },
  equipoHorario(tramo) {
    if (st.dia.clinica && tramo.join() === st.dia.clinica.join()) delete st.equipo.consultorio;
    else st.equipo.consultorio = tramo;
    cambio();
  },
  equipoTope(valor) {
    delete st.equipo.sinTope;
    delete st.equipo.topeEquipoMin;
    if (valor === 'sin') { if (!st.dia.sinTope) st.equipo.sinTope = true; } else {
      const min = Number(valor);
      if (st.dia.sinTope) st.equipo.sinTope = false;
      if (st.dia.sinTope || min !== st.dia.topeEquipoMin) st.equipo.topeEquipoMin = min === st.topeSemana ? null : min;
    }
    cambio();
  },
  pedirCierre,
  cancelarCierre() { st.cierre = null; pintar('cerrar'); },
  confirmarCierre,
  // Opciones de la caja roja (citas fuera): abrir, WhatsApp y pasar a video.
  fuera: () => ({
    confirmando: st.confirmandoVideo,
    pasando: pasandoAVideo,
    mensajes: st.mensajesCita,
    alAbrir: abrirCita,
    alPedirVideo: (f) => { st.confirmandoVideo = f.reservaId; st.mensajesCita = {}; pintar(`video-si-${f.reservaId}`); },
    alCancelarVideo: () => { if (pasandoAVideo(st.confirmandoVideo)) return; const id = st.confirmandoVideo; st.confirmandoVideo = null; pintar(`video-${id}`); },
    alConfirmarVideo: confirmarVideo,
  }),
};

// Los días que manda un rango con «Viene»: los marcados de entrada (le toca y el consultorio
// abre) más lo que se marcó o desmarcó a mano.
function elegidas(id) {
  const { ed } = st.ediciones.get(id);
  if (ed.para !== 'rango' || !ed.viene || !ed.hasta) return;
  ed.elegidas = fechasDelRangoConMotivo({ fecha: st.fecha, hasta: ed.hasta, dias: disp.datos.dias, porNutri: st.porNutri[id] })
    .filter((x) => ed.marcas?.[x.fecha] ?? x.porDefecto).map((x) => x.fecha);
}

// ─── Citas fuera: abrir, pasar a video ───

async function abrirCita(f) {
  if (st.abriendoCita) return; // un doble clic no abre el diálogo dos veces
  st.abriendoCita = true;
  st.mensajesCita = {};
  const r = await abrirEditarPorId(f.reservaId, { alGuardar: refrescarTrasCita }).finally(() => { st.abriendoCita = false; });
  if (!r.ok && r.error) { st.mensajesCita = { [f.reservaId]: r.error }; pintar(`abrir-${f.reservaId}`); }
}

// Después de mover una cita: el mes (citas fuera, horas) y la vista previa, sin tocar el borrador.
async function refrescarTrasCita() {
  if (st.sucio) vista.reintentar();
  await recargarMes();
}

// «Pasar a video» va contra la disponibilidad guardada (el borrador todavía no está en la web).
async function confirmarVideo(f) {
  // Un solo envío aunque se toque dos veces: cada envío le manda correo y aviso al paciente.
  if (pasandoAVideo(f.reservaId)) return;
  const mio = st;
  const envio = pasarAVideo(f); // marca la cita en vuelo antes de esperar (panel-disp-api.js)
  pintar(`video-si-${f.reservaId}`);
  const r = await envio;
  if (r.enVuelo) return;
  // El cajón pudo rehacerse mientras tanto (otro día y volver): el mensaje va al cajón que se ve
  // si es el mismo día, y siempre se relee el mes y se vuelve a simular, para que una caja roja
  // vieja no ofrezca otra vez «Pasar a video».
  const mismoDia = st.fecha === mio.fecha;
  if (!r.ok) {
    const texto = r.status === 401 ? 'Vuelve a entrar e inténtalo otra vez.'
      : r.status === 0 ? 'No sabemos si se pasó a video (se cortó la conexión). Revisa la cita antes de volver a intentarlo.' : r.error;
    if (st === mio) {
      st.confirmandoVideo = null;
      st.mensajesCita = { [f.reservaId]: texto };
      pintar(`video-${f.reservaId}`);
    } else if (mismoDia) {
      // El cajón se rehízo en el mismo día: la cita puede no estar en la caja roja nueva, así que
      // el error va arriba, como el de éxito.
      st.confirmandoVideo = null;
      st.mensaje = { tipo: 'error', texto: `La cita de las ${f.hora} no pasó a video: ${texto}` };
      pintar();
    }
    if (r.status === 0 || st !== mio) await refrescarTrasCita();
    return;
  }
  if (mismoDia) {
    st.confirmandoVideo = null;
    st.mensajesCita = {};
    st.mensaje = { tipo: 'ok', texto: r.calendario === 'pendiente'
      ? `La cita de las ${f.hora} pasó a video. El evento de Google Calendar no se pudo actualizar: revísalo a mano.`
      : `La cita de las ${f.hora} pasó a video. Al paciente le llegó el aviso.` };
    pintar();
  }
  await refrescarTrasCita();
}

// ─── C · Cerrar el día ───

async function pedirCierre({ conservarMensaje = false } = {}) {
  if (!conservarMensaje) st.mensaje = null;
  const mio = { estado: 'cargando', fuera: [], frases: [], error: null };
  st.cierre = mio;
  pintar('cierre-no');
  const r = await simular([{ tipo: 'dia-equipo', fecha: st.fecha, cerrado: true }]);
  // Otro día, «Cancelar» u otra simulación más nueva: esta respuesta ya no vale.
  if (st.cierre !== mio) return;
  st.cierre = r.ok ? { estado: 'listo', fuera: r.fuera ?? [], frases: r.frases ?? [], error: null }
    : { estado: 'error', fuera: [], frases: [], error: r.status === 401 ? 'Vuelve a entrar e inténtalo otra vez.' : r.error };
  pintar('cierre-si');
}

async function confirmarCierre() {
  const cambios = [{ tipo: 'dia-equipo', fecha: st.fecha, cerrado: true }];
  // El cierre se guarda solo: lo que había en el cajón sin guardar se descarta (la confirmación lo dice).
  await enviar(cambios, { foco: 'deshacer' });
}

// ─── Guardar y deshacer ───

async function guardarBorrador() {
  const cambios = cambiosActuales();
  if (!cambios.length || !vista.lista(cambios) || st.guardando) return;
  await enviar(cambios, { foco: 'deshacer' });
}

async function enviar(cambios, { foco }) {
  if (st.guardando) return; // un doble clic en «Guardar» o «Cerrar el día» no manda dos lotes
  let base;
  try {
    base = baseDelLote(cambios, st.basePorFecha, st.porNutri);
  } catch {
    st.mensaje = { tipo: 'error', texto: 'Ese rango sale del mes que se ve. Elige un día de este mes.' };
    pintar();
    return;
  }
  const fecha = st.fecha;
  st.guardando = true;
  pintar();
  const r = await guardar(cambios, base);
  st.guardando = false;
  if (st.fecha !== fecha) return;
  if (r.ok) {
    limpiarBorrador();
    st.incierto = false;
    st.guardado = r.lote ? { lote: r.lote } : null;
    st.mensaje = r.lote ? null : { tipo: 'ok', texto: 'No había nada que cambiar.' };
    await recargarMes();
    reiniciarHistorial();
    pintar(foco);
    return;
  }
  if (r.status === 409) {
    // Otro guardó sobre este día: el texto exacto del servidor y el cajón se vuelve a leer.
    limpiarBorrador();
    st.guardado = null;
    // Si el guardado anterior se cortó, el «otro» puede ser ese mismo guardado.
    st.mensaje = { tipo: 'error', texto: st.incierto ? `${r.error} Puede ser tu guardado de recién, el que se cortó: míralo en el historial.` : r.error };
    st.incierto = false;
    await recargarMes();
    reiniciarHistorial();
    pintar();
    return;
  }
  if (r.status === 0) {
    // Sin respuesta: pudo guardarse o no. El borrador se queda; el mes y el historial se vuelven a leer.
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
  st.deshaciendo = true;
  pintar('deshacer');
  const r = await deshacer(st.guardado.lote);
  st.deshaciendo = false;
  if (r.ok) {
    st.guardado = null;
    st.mensaje = { tipo: 'ok', texto: 'Listo: se deshizo el cambio. La web vuelve a lo de antes.' };
    await recargarMes();
    reiniciarHistorial();
  } else {
    if (r.status === 404) st.guardado = null; // ya se deshizo o no existe: el botón no sirve más
    st.mensaje = { tipo: 'error', texto: r.status === 401 ? 'Vuelve a entrar e inténtalo otra vez.'
      : r.status === 0 ? 'No sabemos si se deshizo (se cortó la conexión). Revisa el historial antes de volver a intentarlo.' : r.error };
    if (r.status === 0) { await recargarMes(); reiniciarHistorial(); }
  }
  pintar();
}

// ─── Enganche con el marco ───

alAbrirDia(({ fecha, dia, recarga }) => {
  if (!recarga || st.fecha !== fecha) {
    vista.reiniciar();
    st = nuevo();
    st.fecha = fecha;
  }
  st.dia = dia;
  if (!st.sucio) {
    leerBase();
    // Editores abiertos pero sin tocar: se rehacen con el día recién leído.
    for (const id of st.ediciones.keys()) st.ediciones.set(id, editorDeNutri(dia, id, st.porNutri[id]));
  }
  pintar();
  // Con la confirmación de cierre abierta (p. ej., tras pasar una cita a video), se vuelve a simular.
  if (st.cierre && recarga) pedirCierre({ conservarMensaje: true });
});

alCerrarDia((seguir) => {
  if (st.guardando) return false; // mientras guarda, el día no cambia (la respuesta tiene que llegar a este cajón)
  if (!st.sucio) { st = nuevo(); vista.reiniciar(); return true; }
  st.salir = seguir;
  pintar('salir-no');
  return false;
});

window.addEventListener('beforeunload', (e) => { if (disp.borrador) { e.preventDefault(); e.returnValue = ''; } });

// Bajo 900 px el cajón es una capa encima de todo: Escape lo cierra y Tab no sale de él.
function capa() {
  const sobre = ESTRECHO.matches && !cajon.hidden;
  if (sobre) { cajon.setAttribute('role', 'dialog'); cajon.setAttribute('aria-modal', 'true'); } else { cajon.removeAttribute('role'); cajon.removeAttribute('aria-modal'); }
  return sobre;
}
new MutationObserver(capa).observe(cajon, { attributes: true, attributeFilter: ['hidden'] });
ESTRECHO.addEventListener('change', capa);
document.addEventListener('keydown', (e) => {
  // «Editar cita» (abierta desde el cajón) es un diálogo modal: Escape y Tab son suyos.
  if (!capa() || document.querySelector('dialog[open]')) return;
  if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); cerrarDia(); return; }
  if (e.key !== 'Tab') return;
  const enfocables = [...cajon.querySelectorAll('button:not([disabled]), a[href], select:not([disabled]), input:not([disabled]), [tabindex="0"]')]
    .filter((x) => x.offsetParent !== null || x === document.activeElement);
  const titulo = $('#dp-cajon-t');
  const primero = enfocables[0] ?? titulo;
  const ultimo = enfocables.at(-1) ?? titulo;
  if (!cajon.contains(document.activeElement)) { e.preventDefault(); primero.focus(); return; }
  if (e.shiftKey && (document.activeElement === primero || document.activeElement === titulo)) { e.preventDefault(); ultimo.focus(); }
  else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primero.focus(); }
});
