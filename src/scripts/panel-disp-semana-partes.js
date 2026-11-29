// Editores de «Todas las semanas» (estado A de la maqueta v6): las piezas de DOM.
// Reciben `ctx` = { st, act, hoy, datos } desde panel-disp-semana.js, que guarda el
// estado y decide cuándo repintar. Nada aquí llama a la red. Las horas van en listas
// de 30 en 30 (nunca <input type="time">) y todo texto con textContent.
import { fechaConMes } from '../../server/reservas/cambios-disponibilidad.mjs';
import { horasTexto } from '../../server/reservas/vista-disponibilidad.mjs';
import { horasDeLista, DIAS_PLURAL } from '../../server/reservas/cajon-disponibilidad.mjs';
import {
  DIAS_CORTOS, TOPES, NOMBRE_TOPE, MODALIDAD_CORTA, rangoTexto, originalDeNutri, filaCambiada, programadas, ajustesProgramados,
  opcionesAlternancia, proximasFechas, textoProximas, fechasValeDesde, originalesConsultorio, topesDeLista, filaNutriEditada, otroTramo,
} from '../../server/reservas/semana-tipo-disponibilidad.mjs';
import { el } from './panel-disp-mes.js';
import { boton } from './panel-disp-borrador.js';
import { lista } from './panel-disp-cajon-partes.js';

const MODALIDADES = [['ambas', 'Pres. y video'], ['video', 'Solo video'], ['presencial', 'Solo pres.']];
const horas = (min) => `${horasTexto(min)} h`;

// Un <select> sin etiqueta visible (la da la cabecera de la tabla): la lleva en aria-label.
function selector(etiqueta, valores, actual, alCambiar, { foco, texto = String, clase = 'dp-sel' } = {}) {
  const s = el('select', clase);
  for (const v of valores) {
    const [valor, t] = Array.isArray(v) ? v : [v, texto(v)];
    s.append(Object.assign(document.createElement('option'), { value: String(valor), textContent: t }));
  }
  s.value = String(actual);
  s.setAttribute('aria-label', etiqueta);
  if (foco) s.dataset.foco = foco;
  s.addEventListener('change', () => alCambiar(s.value));
  return s;
}
const hora = (min) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;

// «11:00–20:00 · solo video, cada dos semanas» o «no viene».
export function textoVersionNutri(v) {
  if (!v.tramos?.length) return 'no viene';
  return `${v.tramos.map(rangoTexto).join(' y ')} · ${MODALIDAD_CORTA[v.modalidad] ?? v.modalidad}${v.cadaDosSemanas ? ', cada dos semanas' : ''}`;
}
const textoTramoConsultorio = (t) => (t ? rangoTexto(t) : 'cerrado');

// Las versiones ya programadas de ese día de la semana: quien edita sabe qué viene.
function notasProgramadas(ctx, filas, dia, texto) {
  return programadas(filas, dia, ctx.hoy).map((v) => el('span', 'dp-cs-prog', v.valeDesde === ctx.st.valeDesde
    ? `Editas el cambio ya programado desde el ${fechaConMes(v.valeDesde)} (${texto(v)}).`
    : `Ya programado desde el ${fechaConMes(v.valeDesde)}: ${texto(v)}.`));
}

// ─── Cabecera de la tabla ───

export function cabecera(columnas) {
  const c = el('div', 'dp-sem-cab', ...columnas.map((t) => el('span', '', t)));
  c.setAttribute('aria-hidden', 'true');
  return c;
}

// ─── Semana tipo de una nutri: una fila por día ───

export function filaNutri(ctx, dia) {
  const { st, act } = ctx;
  const filas = st.semana.porNutri[st.id] ?? [];
  const orig = originalDeNutri(filas, dia, st.valeDesde);
  const ed = filaNutriEditada(st.dias.get(dia), orig).fila;
  const cambiada = filaCambiada(ed, orig);
  const diaEl = el('span', 'dp-sem-dia', DIAS_CORTOS[dia], cambiada ? el('span', 'dp-chip', 'editado') : null);

  const tramos = el('div', 'dp-sem-tr');
  ed.tramos.forEach(([d, h], i) => {
    const valores = horasDeLista([d, h]);
    const etq = ed.tramos.length > 1 ? `, tramo ${i + 1}` : '';
    tramos.append(el('div', 'dp-sem-t1',
      selector(`${DIAS_CORTOS[dia]}, desde${etq}`, valores, d, (v) => act.tramo(dia, i, 0, Number(v)), { foco: `t-${dia}-${i}-0`, texto: hora }),
      el('span', 'dp-sem-guion', '–'),
      selector(`${DIAS_CORTOS[dia]}, hasta${etq}`, valores, h, (v) => act.tramo(dia, i, 1, Number(v)), { foco: `t-${dia}-${i}-1`, texto: hora }),
      boton('quitar', 'dp-txt', () => act.quitarTramo(dia, i), { foco: `q-${dia}-${i}`, 'aria-label': `Quitar ${rangoTexto([d, h])} de los ${DIAS_PLURAL[dia]}` })));
  });
  if (!ed.tramos.length) tramos.append(el('span', 'dp-mut dp-sem-no', 'No viene'));
  // «+ otro tramo» solo si cabe uno antes de las 24:00.
  if (!ed.tramos.length || otroTramo(ed.tramos)) {
    tramos.append(boton(ed.tramos.length ? '+ otro tramo' : '+ agregar tramo', 'dp-txt', () => act.agregarTramo(dia),
      { foco: `mas-${dia}`, 'aria-label': `${ed.tramos.length ? 'Otro tramo' : 'Agregar un tramo'} los ${DIAS_PLURAL[dia]}` }));
  }
  const notas = el('div', 'dp-sem-notas');
  if (st.descartes.has(dia)) notas.append(el('span', 'dp-sem-desc', 'Se descartó el horario que pusiste: no encaja con el de esta fecha.'));
  if (st.sinEfecto?.has(dia)) notas.append(el('span', 'dp-sem-desc', 'Desde esta fecha no viene: lo que cambiaste no cambia nada.'));
  if (cambiada) notas.append(el('span', 'dp-mut', `antes: ${textoVersionNutri(orig)}`));
  notas.append(...notasProgramadas(ctx, filas, dia, textoVersionNutri));

  const mod = el('div', 'dp-sem-mod');
  const rep = el('div', 'dp-sem-rep');
  if (ed.tramos.length) {
    mod.append(selector(`Modalidad de los ${DIAS_PLURAL[dia]}`, MODALIDADES, ed.modalidad, (v) => act.modalidad(dia, v), { foco: `m-${dia}` }));
    const opciones = opcionesAlternancia({ dia, actual: ed.cadaDosSemanas, desde: st.valeDesde }).map((o) => [o.valor, o.texto]);
    rep.append(selector(`Los ${DIAS_PLURAL[dia]}, se repite`, opciones, ed.cadaDosSemanas ?? 'cada', (v) => act.repite(dia, v), { foco: `r-${dia}` }));
    if (ed.cadaDosSemanas) rep.append(el('span', 'dp-mut', textoProximas(proximasFechas({ dia, cadaDosSemanas: ed.cadaDosSemanas, desde: st.valeDesde }))));
  }
  const f = el('div', `dp-sem-f${cambiada ? ' dp-sem-f--ed' : ''}`, diaEl, el('div', 'dp-sem-trc', tramos, notas), mod, rep);
  f.setAttribute('role', 'group');
  f.setAttribute('aria-label', `Los ${DIAS_PLURAL[dia]}`);
  f.dataset.dia = String(dia);
  return f;
}

// ─── El consultorio: horario por día, almuerzo y topes ───

export function filaConsultorio(ctx, dia) {
  const { st, act } = ctx;
  const orig = originalesConsultorio(st.semana, st.valeDesde).dias[dia];
  const t = act.consultorioDe(dia);
  const cambiada = JSON.stringify(t ?? null) !== JSON.stringify(orig ?? null);
  const tramo = el('div', 'dp-sem-tr');
  if (t) {
    const valores = horasDeLista(t);
    tramo.append(el('div', 'dp-sem-t1',
      selector(`${DIAS_CORTOS[dia]}, abre`, valores, t[0], (v) => act.consultorio(dia, [Number(v), t[1]], 0), { foco: `c-${dia}-0`, texto: hora }),
      el('span', 'dp-sem-guion', '–'),
      selector(`${DIAS_CORTOS[dia]}, cierra`, valores, t[1], (v) => act.consultorio(dia, [t[0], Number(v)], 1), { foco: `c-${dia}-1`, texto: hora }),
      boton('cerrar ese día', 'dp-txt', () => act.consultorio(dia, null), { foco: `cc-${dia}`, 'aria-label': `Cerrar el consultorio los ${DIAS_PLURAL[dia]}` })));
  } else {
    tramo.append(el('span', 'dp-mut dp-sem-no', 'Cerrado'),
      boton('+ abrir', 'dp-txt', () => act.consultorio(dia, act.tramoParaAbrir(dia)), { foco: `cc-${dia}`, 'aria-label': `Abrir el consultorio los ${DIAS_PLURAL[dia]}` }));
  }
  const notas = el('div', 'dp-sem-notas');
  if (st.descartes.has(dia)) notas.append(el('span', 'dp-sem-desc', 'Se descartó lo que pusiste: no encaja con lo de esta fecha.'));
  if (cambiada) notas.append(el('span', 'dp-mut', `antes: ${textoTramoConsultorio(orig)}`));
  notas.append(...notasProgramadas(ctx, st.semana.consultorio, dia, (v) => textoTramoConsultorio(v.tramos?.[0])));
  const f = el('div', `dp-sem-f dp-sem-f--cons${cambiada ? ' dp-sem-f--ed' : ''}`,
    el('span', 'dp-sem-dia', DIAS_CORTOS[dia], cambiada ? el('span', 'dp-chip', 'editado') : null), el('div', 'dp-sem-trc', tramo, notas));
  f.setAttribute('role', 'group');
  f.setAttribute('aria-label', `El consultorio los ${DIAS_PLURAL[dia]}`);
  return f;
}

const notasAjuste = (ctx, clave, texto) => ajustesProgramados(ctx.st.semana.ajustes, clave, ctx.hoy).map((a) => el('span', 'dp-cs-prog',
  a.valeDesde === ctx.st.valeDesde ? `Editas el cambio ya programado desde el ${fechaConMes(a.valeDesde)} (${texto(a.valor)}).`
    : `Ya programado desde el ${fechaConMes(a.valeDesde)}: ${texto(a.valor)}.`));
const textoAlmuerzo = (v) => (v ? rangoTexto(v) : 'sin bloquear');

export function almuerzo(ctx) {
  const { st, act } = ctx;
  const orig = originalesConsultorio(st.semana, st.valeDesde).almuerzo;
  const v = act.almuerzoDe();
  const cambiada = JSON.stringify(v ?? null) !== JSON.stringify(orig ?? null);
  const cuerpo = el('div', 'dp-sem-tr');
  if (v) {
    const valores = horasDeLista(v);
    cuerpo.append(el('div', 'dp-sem-t1',
      selector('Almuerzo, desde', valores, v[0], (x) => act.almuerzo([Number(x), v[1]], 0), { foco: 'alm-0', texto: hora }),
      el('span', 'dp-sem-guion', '–'),
      selector('Almuerzo, hasta', valores, v[1], (x) => act.almuerzo([v[0], Number(x)], 1), { foco: 'alm-1', texto: hora }),
      boton('no bloquearlo', 'dp-txt', () => act.almuerzo(null), { foco: 'alm-x', 'aria-label': 'No bloquear el almuerzo' })));
  } else {
    cuerpo.append(el('span', 'dp-mut dp-sem-no', 'Sin bloquear: se vende a la hora del almuerzo'),
      boton('+ bloquear', 'dp-txt', () => act.almuerzo(orig ?? [780, 840]), { foco: 'alm-x', 'aria-label': 'Bloquear el almuerzo' }));
  }
  const notas = el('div', 'dp-sem-notas');
  if (st.descartes.has('almuerzo')) notas.append(el('span', 'dp-sem-desc', 'Se descartó lo que pusiste: no encaja con lo de esta fecha.'));
  if (cambiada) notas.append(el('span', 'dp-mut', `antes: ${textoAlmuerzo(orig)}`));
  notas.append(...notasAjuste(ctx, 'almuerzo', textoAlmuerzo));
  const f = el('div', `dp-sem-f dp-sem-f--cons${cambiada ? ' dp-sem-f--ed' : ''}`,
    el('span', 'dp-sem-dia', 'Almuerzo', cambiada ? el('span', 'dp-chip', 'editado') : null), el('div', 'dp-sem-trc', cuerpo, notas));
  f.setAttribute('role', 'group');
  f.setAttribute('aria-label', 'Almuerzo (nadie atiende)');
  return f;
}

export function topes(ctx) {
  const { st, act } = ctx;
  const orig = originalesConsultorio(st.semana, st.valeDesde).topes;
  const caja = el('div', 'dp-sem-topes');
  for (const clave of TOPES) {
    const v = st.topes[clave] ?? orig[clave];
    const cambiada = st.topes[clave] !== undefined && st.topes[clave] !== orig[clave];
    const campo = lista(NOMBRE_TOPE[clave], topesDeLista(v, orig[clave]), v, (x) => act.tope(clave, Number(x)),
      { foco: `tope-${clave}`, texto: (m) => `${horas(m)}${m === orig[clave] ? ' (el de ahora)' : ''}` });
    if (cambiada) campo.append(el('span', 'dp-mut dp-sem-nota', `antes: ${horas(orig[clave])}`));
    campo.append(...notasAjuste(ctx, clave, horas));
    caja.append(campo);
  }
  return caja;
}

// ─── «Vale desde» ───

// Desde hoy y por cuatro meses, más las fechas que ya tienen algo programado (marcadas).
export function valeDesde(ctx, programadoEn) {
  const { st, act, hoy } = ctx;
  const fechas = fechasValeDesde(hoy, { extra: [...programadoEn, st.valeDesde] });
  const texto = (f) => `${fechaConMes(f)}${f === hoy ? ' (hoy)' : ''}${programadoEn.has(f) ? ' · ya hay un cambio desde ese día' : ''}`;
  const campo = lista('Vale desde', fechas, st.valeDesde, (v) => act.valeDesde(v), { foco: 'vale', texto });
  campo.classList.add('dp-sem-vale');
  return campo;
}
