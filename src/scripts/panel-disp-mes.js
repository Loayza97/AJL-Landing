// Pestaña «Disponibilidad», la vista «Mes»: la grilla (o la lista de días bajo
// 900 px, que es la misma grilla con otro CSS). Los textos de cada celda salen
// de celdaMes (server/reservas/vista-disponibilidad.mjs); aquí solo se arma el
// DOM, siempre con textContent: los títulos y autores de Google llegan tal cual.
import { celdaMes } from '../../server/reservas/vista-disponibilidad.mjs';
import { diaSemana } from '../../server/reservas/tiempo.mjs';

export const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
export const DIAS_ABREV = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const MESES_ABREV = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const CABECERA = ['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB', 'DOM'];

// el('span', 'clase', 'texto', hijo, …): sin innerHTML en ningún lado.
export function el(tag, clase, ...hijos) {
  const e = document.createElement(tag);
  if (clase) e.className = clase;
  for (const h of hijos) if (h != null && h !== false) e.append(h);
  return e;
}
const sr = (texto) => el('span', 'dp-sr', texto);

// «Sábado 5 de diciembre».
export function fechaLarga(fecha) {
  const d = DIAS[diaSemana(fecha)];
  return `${d[0].toUpperCase()}${d.slice(1)} ${Number(fecha.slice(8, 10))} de ${MESES[Number(fecha.slice(5, 7)) - 1]}`;
}
// «Diciembre 2026».
export function tituloMes(mes) {
  const m = MESES[Number(mes.slice(5, 7)) - 1];
  return `${m[0].toUpperCase()}${m.slice(1)} ${mes.slice(0, 4)}`;
}

function cabecera(texto) {
  if (texto.startsWith('quedan ')) return el('span', 'dp-c-q', 'quedan ', el('b', '', texto.slice('quedan '.length)));
  if (texto === 'lleno') return el('span', 'dp-c-q dp-c-q--lleno', 'lleno');
  if (texto === 'bloqueado') return el('span', 'dp-c-et', 'bloqueado');
  return null; // 'cerrado' va debajo del número; '' no lleva nada
}

function linea(l) {
  const marcas = [];
  let tramos = el('span', 'dp-c-r', l.tramos);
  // La V (solo video) o la P (solo presencial) llevan la esquina negra del cambio
  // de un solo día; sin ninguna de las dos, la esquina va sobre el horario.
  if (l.video) marcas.push(el('span', `dp-v${l.cambio ? ' dp-cambio' : ''}`, 'V'), sr(l.cambio ? 'solo video, cambiado solo ese día' : 'solo video'));
  if (l.presencial) marcas.push(el('span', `dp-p${l.cambio ? ' dp-cambio' : ''}`, 'P'), sr(l.cambio ? 'solo presencial, cambiado solo ese día' : 'solo presencial'));
  if (l.cambio && !l.video && !l.presencial) {
    tramos.classList.add('dp-cambio');
    marcas.push(sr('cambiado solo ese día'));
  }
  const punto = el('i', 'dp-dot');
  punto.style.background = l.color;
  return el('span', 'dp-c-l', punto, el('span', 'dp-c-nm', l.nombre), tramos, ...marcas,
    el('span', `dp-c-h${l.horas === '0' ? ' dp-c-h--cero' : ''}`, l.horas, sr(' h agendadas')));
}

// «Google Calendar · 9:30–20:00 · Romi» en dos renglones, como la maqueta.
function nota(texto) {
  const caja = el('span', 'dp-c-nota');
  if (texto.startsWith('Google Calendar · ')) caja.append(el('span', '', 'Google Calendar'), el('span', '', texto.slice('Google Calendar · '.length)));
  else caja.append(el('span', '', texto));
  return caja;
}

function celdaEl(dia, i, o) {
  const { fecha } = dia;
  const numero = Number(fecha.slice(8, 10));
  const mesDia = Number(fecha.slice(5, 7)) - 1;
  const c = celdaMes(dia, { ocultas: o.ocultas, nutricionistas: o.nutricionistas });
  const fuera = fecha.slice(0, 7) !== o.mes;
  const clases = ['dp-c', c.clase && `dp-c--${c.clase}`, fuera && 'dp-c--fuera', fecha === o.hoy && 'dp-c--hoy', fecha === o.abierto && 'dp-c--sel'];
  const num = el('span', 'dp-c-n',
    el('span', 'dp-c-sem', `${DIAS[diaSemana(fecha)]} `),
    el('span', 'dp-c-num', String(numero)),
    (numero === 1 || i === 0) ? el('small', '', ` ${MESES_ABREV[mesDia]}`) : null,
    sr(` de ${MESES[mesDia]}${fecha === o.hoy ? ', hoy' : ''}`));
  // Sin datos (antes de enero de 2026): una celda vacía que no hace nada.
  if (dia.sinDatos) {
    const vacia = el('div', clases.filter(Boolean).concat('dp-c--sin').join(' '), el('span', 'dp-c-cab', num));
    return vacia;
  }
  const b = el('button', clases.filter(Boolean).join(' '),
    el('span', 'dp-c-cab', num, cabecera(c.cabecera)),
    c.cabecera === 'cerrado' ? el('span', 'dp-c-cer', 'cerrado') : null,
    ...c.lineas.map(linea),
    c.nota ? nota(c.nota) : null,
    c.rojo ? el('span', 'dp-c-rojo', c.rojo) : null,
    c.pie ? el('span', 'dp-c-pie', c.pie) : null);
  b.type = 'button';
  b.dataset.fecha = fecha;
  if (fecha === o.abierto) b.setAttribute('aria-current', 'true');
  return b;
}

// Pinta la grilla del mes en `caja`. `o`: { mes, hoy, abierto, ocultas: [ids] }.
export function pintarMes(caja, datos, o) {
  const opciones = { ...o, nutricionistas: datos.nutricionistas };
  const celdas = datos.dias.map((dia, i) => celdaEl(dia, i, opciones));
  // Un domingo abierto para alguien, o con citas por reprogramar, no entra en 64 px: la columna se ensancha.
  const domingoConGente = celdas.some((c, i) => i % 7 === 6 && c.querySelector('.dp-c-l, .dp-c-rojo'));
  caja.classList.toggle('dp-mes--domingo', domingoConGente);
  caja.replaceChildren(...CABECERA.map((t) => el('div', 'dp-hd', t)), ...celdas);
}

// Marca el día abierto en el cajón (borde de tinta de 3 px) sin repintar el mes.
export function marcarAbierto(caja, fecha) {
  for (const b of caja.querySelectorAll('.dp-c--sel')) { b.classList.remove('dp-c--sel'); b.removeAttribute('aria-current'); }
  const b = fecha && caja.querySelector(`[data-fecha="${fecha}"]`);
  if (b) { b.classList.add('dp-c--sel'); b.setAttribute('aria-current', 'true'); }
}
