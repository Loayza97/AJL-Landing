// Pestaña «Disponibilidad»: la tarjeta «Todas las semanas» (el consultorio y el
// horario de cada nutri, solo lectura) y el «Historial de cambios» plegable, que
// pide la API al abrirse. Los botones «Editar» / «editar horario» llaman a los
// ganchos que registra la Tarea 13. Todo lo del servidor va con textContent.
import { semanaTexto, horasTexto } from '../../server/reservas/vista-disponibilidad.mjs';
import { horaTexto, fechaConMes } from '../../server/reservas/cambios-disponibilidad.mjs';
import { el, DIAS } from './panel-disp-mes.js';

const ORDEN = [1, 2, 3, 4, 5, 6, 0];
const ABREV = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const mayuscula = (t) => `${t[0].toUpperCase()}${t.slice(1)}`;
const minuscula = (t) => `${t[0].toLowerCase()}${t.slice(1)}`;
const tramosLargos = (tramos) => (tramos.length ? tramos.map(([d, h]) => `${horaTexto(d)}–${horaTexto(h)}`).join(' y ') : 'cerrado');
const tope = (min) => (min == null ? 'sin tope' : `${horasTexto(min)} h`);
const fila = (etiqueta, valor) => el('div', 'dp-cs-r', el('span', '', etiqueta), valor == null ? null : el('b', '', valor));

// «Lun, mar, jue, vie» · «10:00–20:00»: los días con el mismo horario juntos, en orden de lunes a domingo.
function horarioConsultorio(filas) {
  const porDia = new Map(filas.filter((f) => f.vigente).map((f) => [f.dia, f.tramos]));
  const grupos = [];
  for (const dia of ORDEN) {
    const texto = tramosLargos(porDia.get(dia) ?? []);
    const g = grupos.find((x) => x.texto === texto);
    if (g) g.dias.push(dia); else grupos.push({ texto, dias: [dia] });
  }
  return grupos.map((g) => fila(g.dias.length === 1 ? mayuscula(DIAS[g.dias[0]]) : mayuscula(g.dias.map((d) => ABREV[d]).join(', ')), g.texto));
}

const AJUSTE = {
  almuerzo: (v) => `almuerzo ${v ? tramosLargos([v]) : 'sin bloquear'}`,
  tope_equipo_semana: (v) => `tope del equipo L–V ${tope(v)}`,
  tope_equipo_sabado: (v) => `tope del equipo sáb ${tope(v)}`,
  tope_nutri_semana: (v) => `tope de cada nutri L–V ${tope(v)}`,
  tope_nutri_sabado: (v) => `tope de cada nutri sáb ${tope(v)}`,
};

// Versiones ya guardadas que empiezan a valer más adelante («Desde el vie 11-dic: …»).
function programados(semana) {
  const lineas = [
    ...semana.consultorio.filter((f) => !f.vigente).map((f) => [f.valeDesde, `los ${DIAS[f.dia]}${f.dia === 6 || f.dia === 0 ? 's' : ''} ${tramosLargos(f.tramos)}`]),
    ...semana.ajustes.filter((a) => !a.vigente && AJUSTE[a.clave]).map((a) => [a.valeDesde, AJUSTE[a.clave](a.valor)]),
  ].sort((a, b) => a[0].localeCompare(b[0]));
  return lineas.map(([desde, texto]) => el('p', 'dp-cs-prog', `Desde el ${fechaConMes(desde)}: ${texto}.`));
}
function programadosNutri(filas) {
  return filas.filter((f) => !f.vigente).sort((a, b) => a.valeDesde.localeCompare(b.valeDesde)).map((f) => {
    const texto = f.tramos.length ? minuscula(semanaTexto([{ ...f, vigente: true }])) : `no viene los ${DIAS[f.dia]}${f.dia === 6 || f.dia === 0 ? 's' : ''}`;
    return el('span', 'dp-cs-prog', `Desde el ${fechaConMes(f.valeDesde)}: ${texto}.`);
  });
}

// `ganchos.horario(id)` y `ganchos.consultorio()` los pone la Tarea 13.
export function pintarSemanas(datos, ganchos) {
  const { semana, nutricionistas } = datos;
  const ajuste = (clave) => semana.ajustes.find((a) => a.clave === clave && a.vigente)?.valor ?? null;
  const almuerzo = ajuste('almuerzo');
  document.querySelector('#dp-consultorio').replaceChildren(
    ...horarioConsultorio(semana.consultorio),
    fila('Almuerzo (nadie atiende)', almuerzo ? tramosLargos([almuerzo]) : 'sin bloquear'),
    fila('Tope del equipo, L–V / sáb', `${tope(ajuste('tope_equipo_semana'))} / ${tope(ajuste('tope_equipo_sabado'))}`),
    fila('Tope de cada nutri, L–V / sáb', `${tope(ajuste('tope_nutri_semana'))} / ${tope(ajuste('tope_nutri_sabado'))}`),
    fila('Fijo: una sola cita presencial a la vez', null),
    ...programados(semana),
  );
  document.querySelector('#dp-nutris').replaceChildren(...nutricionistas.map((n) => {
    const filas = semana.porNutri[n.id] ?? [];
    const punto = el('i', 'dp-dot');
    punto.style.background = n.color;
    const b = el('button', 'dp-b2', 'editar horario');
    b.type = 'button';
    b.dataset.horario = n.id;
    b.setAttribute('aria-label', `Editar el horario de ${n.nombre}`);
    b.addEventListener('click', () => ganchos.horario?.(n.id));
    return el('div', 'dp-cs-n', el('span', 'dp-cs-nm', punto, n.nombre),
      el('span', '', semanaTexto(filas), ...programadosNutri(filas)), b);
  }));
}

// ─── Historial de cambios ───

const lima = (iso) => new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
// La API da el nombre (equipo_usuarios, o lo de antes de la @); esto es solo por si faltara.
export const quienEs = (email) => {
  const t = String(email ?? '').split('@')[0];
  return t ? mayuscula(t) : 'Alguien';
};

const hist = { estado: 'sin-cargar', siguiente: null, cambios: [], seq: 0 };

function pintarHistorial(mensaje) {
  const caja = document.querySelector('#dp-hist-cuerpo');
  const partes = [];
  if (hist.cambios.length) {
    partes.push(el('ul', 'dp-hist-lista', ...hist.cambios.map((c) => {
      const quien = `${c.porNombre || quienEs(c.por)} · ${lima(c.en)}`;
      const deshecho = c.deshecho ? ` · deshecho por ${c.deshechoPorNombre || quienEs(c.deshechoPor)}${c.deshechoEn ? `, ${lima(c.deshechoEn)}` : ''}` : '';
      return el('li', c.deshecho ? 'dp-hist-deshecho' : '', el('span', 'dp-hist-frase', c.frase), el('span', 'dp-mut', quien + deshecho));
    })));
  } else if (hist.estado === 'listo') {
    partes.push(el('p', 'dp-hist-cuerpo-msg', 'Todavía no hay cambios guardados desde el panel.'));
  }
  if (hist.estado === 'cargando') partes.push(el('p', 'dp-hist-cuerpo-msg', 'Cargando…'));
  if (mensaje) {
    const p = el('p', 'dp-hist-cuerpo-msg dp-hist-error', mensaje);
    p.setAttribute('role', 'alert');
    partes.push(p);
  }
  if (hist.estado === 'listo' && hist.siguiente != null) {
    const mas = el('button', 'dp-b2', 'Ver cambios anteriores');
    mas.type = 'button';
    mas.addEventListener('click', () => cargarHistorial({ mas: true }));
    partes.push(mas);
  }
  caja.replaceChildren(...partes);
}

// `alSalir()`: sesión vencida (401).
let alSalir = () => {};
async function cargarHistorial({ mas = false } = {}) {
  const seq = ++hist.seq;
  if (!mas) { hist.cambios = []; hist.siguiente = null; }
  hist.estado = 'cargando';
  pintarHistorial();
  const q = new URLSearchParams({ limite: '20' });
  if (mas && hist.siguiente != null) q.set('antes', String(hist.siguiente));
  const r = await fetch(`/api/equipo/disponibilidad/historial?${q}`, { cache: 'no-store' }).catch(() => null);
  if (seq !== hist.seq) return;
  if (r?.status === 401) { hist.estado = 'sin-cargar'; pintarHistorial(); alSalir(); return; }
  const d = r ? await r.json().catch(() => null) : null;
  if (!r?.ok || !d?.ok) {
    hist.estado = hist.cambios.length ? 'listo' : 'error';
    pintarHistorial(d?.error || 'No pudimos cargar el historial. Revisa tu conexión e intenta de nuevo.');
    if (!hist.cambios.length) hist.estado = 'sin-cargar'; // al volver a abrir, se reintenta
    return;
  }
  hist.cambios = hist.cambios.concat(d.cambios);
  hist.siguiente = d.siguiente;
  hist.estado = 'listo';
  pintarHistorial();
}

export function montarHistorial({ salir }) {
  alSalir = salir;
  const det = document.querySelector('#dp-hist');
  det.addEventListener('toggle', () => { if (det.open && hist.estado === 'sin-cargar') cargarHistorial(); });
}

// Tras volver a entrar (o volver a la pestaña): si el historial está abierto y no se cargó
// (falló o la sesión había vencido), se pide.
export function refrescarHistorial() {
  if (document.querySelector('#dp-hist').open && hist.estado === 'sin-cargar') cargarHistorial();
}

// Después de guardar o deshacer (Tarea 12/13): si está abierto se vuelve a pedir; si no, al abrirse.
export function reiniciarHistorial() {
  hist.seq += 1;
  hist.estado = 'sin-cargar';
  if (document.querySelector('#dp-hist').open) cargarHistorial();
}
