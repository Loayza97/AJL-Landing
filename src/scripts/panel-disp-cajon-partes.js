// Cajón del día de «Disponibilidad»: las piezas de DOM (spec 2026-11-27, «Cajón del
// día» y los estados B y C). Reciben `ctx` = { st, datos, act } desde
// panel-disp-cajon.js, que guarda el estado y decide cuándo repintar. Nada aquí
// llama a la red. Todo lo del servidor (títulos de Google, nombres) va con textContent.
import { horaTexto, fechaCorta, fechaConMes } from '../../server/reservas/cambios-disponibilidad.mjs';
import { horasTexto, tramosCortos } from '../../server/reservas/vista-disponibilidad.mjs';
import {
  horasDeLista, versionDelDia, editorCambiado, etiquetaSemana, fechasDelRango, topeFrena, cambiosDeNutrisEnElDia, DIAS_PLURAL,
  fechasDelRangoConMotivo, avisosGoogleDeNutri,
} from '../../server/reservas/cajon-disponibilidad.mjs';
import { el, fechaLarga } from './panel-disp-mes.js';
import { boton, pintarFuera, tituloFuera } from './panel-disp-borrador.js';

const MODALIDADES = [['ambas', 'Pres. y video'], ['video', 'Solo video'], ['presencial', 'Solo pres.']];
const MOD_CORTA = { video: ', solo video', presencial: ', solo presencial', ambas: '' };
const TOPES = Array.from({ length: 24 }, (_, i) => (i + 1) * 30); // 0,5 a 12 h
const rango = (t) => `${horaTexto(t[0])}–${horaTexto(t[1])}`;
const nombreDe = (datos, id) => datos.nutricionistas.find((n) => n.id === id)?.nombre ?? id;

function punto(datos, id) {
  const p = el('i', 'dp-dot');
  p.style.background = datos.nutricionistas.find((n) => n.id === id)?.color ?? '#6B6B6B';
  return p;
}

// Un grupo de botones que se excluyen (aria-pressed), dentro de un fieldset con leyenda real.
function grupo(leyenda, opciones, actual, alElegir, { foco, leyendaVisible = true } = {}) {
  const f = el('fieldset', '', el('legend', leyendaVisible ? 'dp-lab' : 'dp-sr', leyenda));
  f.append(el('div', 'dp-grupo', ...opciones.map(([valor, texto]) => boton(texto, '', () => alElegir(valor),
    { 'aria-pressed': String(valor === actual), foco: `${foco}-${valor}` }))));
  return f;
}

export function lista(etiqueta, valores, actual, alCambiar, { foco, texto = horaTexto, vacio = null } = {}) {
  const s = el('select', 'dp-sel');
  if (vacio) s.append(Object.assign(document.createElement('option'), { value: '', textContent: vacio }));
  for (const v of valores) s.append(Object.assign(document.createElement('option'), { value: String(v), textContent: texto(v) }));
  s.value = actual == null ? '' : String(actual);
  if (foco) s.dataset.foco = foco;
  s.addEventListener('change', () => alCambiar(s.value));
  return el('label', 'dp-campo', etiqueta, s);
}

// ─── Arriba: lo que ya hay que resolver y los eventos de Google ───

export function porReprogramar(ctx, nodo) {
  const { st } = ctx;
  const lista = st.dia.pasado ? [] : st.dia.fuera;
  const bloqueo = lista.filter((f) => f.motivo === 'bloqueo').length;
  const titulo = lista.length === 1 ? '1 cita por reprogramar' : `${lista.length} citas por reprogramar`;
  // No dice quién cambió nada: también sale si alguien movió la cita en Google.
  const una = lista.length === 1;
  const ayuda = bloqueo === lista.length
    ? `${una ? 'Cae' : 'Caen'} dentro de un evento de Google Calendar que bloquea esas horas.`
    : `Ya no ${una ? 'cabe' : 'caben'} en la disponibilidad de ese día.`;
  pintarFuera(nodo, lista, { titulo, ayuda: lista.length ? ayuda : null, ...ctx.act.fuera() });
  return nodo;
}

function textoBloqueo(b) {
  const quien = b.creador ? `, puesto por ${String(b.creador).split('@')[0]}` : '';
  return `«${b.titulo ?? 'Evento'}» ${b.todoElDia ? 'todo el día' : rango([b.desde, b.hasta])}${quien}`;
}

export function eventosDeGoogle(dia) {
  if (!dia.bloqueos?.length) return null;
  return el('div', 'dp-q dp-pad', el('p', '', 'En Google Calendar ese día:'),
    el('ul', 'dp-lista', ...dia.bloqueos.map((b) => el('li', '', textoBloqueo(b)))));
}

// ─── B · Día bloqueado desde Google Calendar (solo lectura) ───

export function estadoBloqueado(ctx) {
  const { dia } = ctx.st;
  const citas = dia.agendadoMin ? `Hay ${horasTexto(dia.agendadoMin)} h agendadas ese día.` : 'No hay citas ese día.';
  return el('div', 'dp-q dp-pad',
    el('p', '', `Este día lo bloquea un evento de Google Calendar: ${dia.bloqueos.map(textoBloqueo).join('; ')}.`),
    el('p', 'dp-mut', citas),
    el('p', '', 'Mientras siga en el calendario, la web no ofrece ese tramo a nadie. Para abrirlo, quítalo en Google Calendar.'));
}

// ─── Día pasado (solo lectura): lo agendado ───

export function estadoPasado(ctx) {
  const { dia, datos } = { dia: ctx.st.dia, datos: ctx.datos };
  const filas = dia.nutris.map((n) => el('div', 'dp-fila', el('span', 'dp-nutri', punto(datos, n.id), el('b', '', nombreDe(datos, n.id)),
    el('span', 'dp-mut', `${tramosCortos(n.tramos)} · ${horasTexto(n.agendadoMin)} h agendadas`))));
  return [el('p', 'dp-mut', 'Este día ya pasó: solo se muestra lo agendado.'), ...(filas.length ? [el('div', 'dp-q', ...filas)] : [])];
}

// ─── «El consultorio ese día» ───

// Lo que valdría con el borrador del equipo aplicado (para pintar los botones).
function equipoEfectivo(st) {
  const { dia, equipo } = st;
  return {
    clinica: equipo.consultorio !== undefined ? equipo.consultorio ?? st.clinicaSemana : dia.clinica,
    almuerzoBloqueado: equipo.almuerzoAbierto !== undefined ? !equipo.almuerzoAbierto && Boolean(st.almuerzoSemana) : Boolean(dia.almuerzo),
    sinTope: equipo.sinTope ?? dia.sinTope,
    tope: equipo.topeEquipoMin !== undefined ? equipo.topeEquipoMin ?? st.topeSemana : dia.topeEquipoMin,
  };
}

function filaEquipo(etiqueta, valor, ...botones) {
  return el('div', 'dp-fila', el('div', '', el('span', 'dp-et', etiqueta), el('span', 'dp-val', valor)), el('div', 'dp-fila-acc', ...botones));
}

export function consultorio(ctx) {
  const { st, act } = ctx;
  const { dia } = st;
  const ef = equipoEfectivo(st);
  const filas = [];
  const sinGuardar = (campo) => (st.equipo[campo] !== undefined ? ' (sin guardar)' : '');

  // Horario
  if (st.editandoEquipo === 'horario') {
    const [d, h] = ef.clinica ?? st.clinicaSemana ?? [540, 1140];
    const horas = horasDeLista([d, h]);
    filas.push(el('div', 'dp-pad',
      el('p', 'dp-lab', 'Horario del consultorio ese día'),
      el('div', 'dp-dos',
        lista('Abre', horas, d, (v) => act.equipoHorario([Number(v), h]), { foco: 'cons-desde' }),
        lista('Cierra', horas, h, (v) => act.equipoHorario([d, Number(v)]), { foco: 'cons-hasta' })),
      el('div', 'dp-fila-acc',
        st.clinicaSemana && (dia.clinica?.join() !== st.clinicaSemana.join() || st.equipo.consultorio)
          ? boton('El de siempre', 'dp-b2', () => act.equipo({ consultorio: dia.clinica?.join() === st.clinicaSemana.join() ? undefined : null }, 'cons-listo')) : null,
        boton('Listo', 'dp-b2', () => act.editarEquipo(null, 'cons-cambiar'), { foco: 'cons-listo' }))));
  } else {
    filas.push(filaEquipo('Horario', `${ef.clinica ? rango(ef.clinica) : 'cerrado'}${sinGuardar('consultorio')}`,
      boton('cambiar', 'dp-b2', () => act.editarEquipo('horario', 'cons-desde'), { foco: 'cons-cambiar', 'aria-label': 'Cambiar el horario del consultorio ese día' })));
  }

  // Almuerzo
  if (st.almuerzoSemana || dia.almuerzo) {
    const tramo = rango(dia.almuerzo ?? st.almuerzoSemana);
    filas.push(ef.almuerzoBloqueado
      ? filaEquipo('Almuerzo', `${tramo}, bloqueado${sinGuardar('almuerzoAbierto')}`,
        boton('abrir ese día', 'dp-b2', () => act.equipo({ almuerzoAbierto: dia.almuerzo ? true : undefined }, 'alm'), { foco: 'alm' }))
      : filaEquipo('Almuerzo', `${tramo}, abierto ese día${sinGuardar('almuerzoAbierto')}`,
        boton('volver a bloquearlo', 'dp-b2', () => act.equipo({ almuerzoAbierto: dia.almuerzo ? undefined : false }, 'alm'), { foco: 'alm' })));
  }

  // Tope del equipo, con «sin tope» adentro
  if (st.editandoEquipo === 'tope') {
    const actual = ef.sinTope ? 'sin' : String(ef.tope);
    const valores = ['sin', ...TOPES.map(String)];
    filas.push(el('div', 'dp-pad',
      lista('Tope del equipo ese día', valores, actual, (v) => act.equipoTope(v), {
        foco: 'tope-sel', texto: (v) => (v === 'sin' ? 'Sin tope (tampoco el de cada nutri)' : `${horasTexto(Number(v))} h${Number(v) === st.topeSemana ? ' (el de siempre)' : ''}`) }),
      el('div', 'dp-fila-acc', boton('Listo', 'dp-b2', () => act.editarEquipo(null, 'tope-cambiar'), { foco: 'tope-listo' }))));
  } else {
    filas.push(filaEquipo('Tope del equipo', `${ef.sinTope ? 'sin tope' : `${horasTexto(ef.tope)} h`}${st.equipo.topeEquipoMin !== undefined || st.equipo.sinTope !== undefined ? ' (sin guardar)' : ''}`,
      boton('cambiar', 'dp-b2', () => act.editarEquipo('tope', 'tope-sel'), { foco: 'tope-cambiar', 'aria-label': 'Cambiar el tope del equipo ese día' })));
  }

  const pad = el('div', 'dp-pad');
  for (const t of avisosGoogleDeNutri({ ...dia, bloqueos: (dia.bloqueos ?? []).filter((b) => b.nutris === null) }, null)) pad.append(el('p', 'dp-aviso', t));
  const frena = topeFrena(dia, ctx.datos.nutricionistas);
  if (frena) pad.append(el('p', 'dp-aviso', frena));
  // «quedan» no cuenta el consultorio único (spec, «El número quedan»): el cajón lo dice.
  if (dia.nutris.filter((n) => n.modalidad !== 'video').length > 1) {
    pad.append(el('p', 'dp-ayuda', '«Quedan» no descuenta que hay un solo consultorio: en presencial puede ser algo menos.'));
  }
  if (dia.seVendeDesde) pad.append(el('p', 'dp-ayuda', `La web empieza a vender este día el ${fechaConMes(dia.seVendeDesde)}.`));
  pad.append(boton(`Cerrar el ${fechaCorta(dia.fecha)}…`, 'dp-bpel', () => act.pedirCierre(), { foco: 'cerrar' }));
  filas.push(pad);
  return [el('h3', 'dp-sec', 'El consultorio ese día'), el('div', 'dp-q', ...filas)];
}

// Día cerrado desde el panel: volver a abrir, o abrir solo para una nutri.
export function consultorioCerrado(ctx) {
  const { st, act } = ctx;
  const reabre = st.equipo.cerrado === false;
  return [el('h3', 'dp-sec', 'El consultorio ese día'), el('div', 'dp-q', el('div', 'dp-pad',
    el('p', '', `El ${fechaCorta(st.dia.fecha)} está cerrado: la web no ofrece horas ese día${st.dia.nutris.length ? ', salvo a quien se le abrió' : ''}.`),
    boton(reabre ? `Se vuelve a abrir al guardar (tocar para no)` : `Volver a abrir el ${fechaCorta(st.dia.fecha)}`, 'dp-b2 dp-b2--ancho',
      () => act.equipo({ cerrado: reabre ? undefined : false }, 'reabrir'), { foco: 'reabrir', 'aria-pressed': String(reabre) }),
    boton('Abrir solo para una nutri…', 'dp-b2 dp-b2--ancho', () => act.agregar(true), { foco: 'agregar', 'aria-expanded': String(st.agregando) })))];
}

// ─── C · Confirmar «Cerrar el día» ───

export function confirmarCierre(ctx, nodoFuera) {
  const { st, act, datos } = ctx;
  const c = st.cierre;
  const fechaTexto = fechaLarga(st.dia.fecha).replace(/^./, (l) => l.toLowerCase());
  const caja = el('div', 'dp-conf', el('p', 't', `¿Cerrar el ${fechaTexto}?`), el('p', '', 'La web dejará de ofrecer horas ese día.'));
  caja.setAttribute('role', 'group');
  caja.setAttribute('aria-label', `Cerrar el ${fechaTexto}`);
  if (c.estado === 'cargando') caja.append(el('p', 'dp-mut', 'Revisando las citas de ese día…'));
  if (c.estado === 'error') { const p = el('p', 'dp-alerta', c.error); p.setAttribute('role', 'alert'); caja.append(p); }
  if (c.estado === 'listo') {
    const ya = st.dia.fuera.length;
    let citas = 'No hay citas agendadas.';
    if (c.fuera.length) citas = `${tituloFuera(c.fuera.length, 'queda por reprogramar', 'quedan por reprogramar')}. Nadie recibe un aviso automático.`;
    else if (ya) citas = `Este cierre no deja otras citas fuera. ${ya === 1 ? 'La cita que ya estaba por reprogramar sigue' : `Las ${ya} citas que ya estaban por reprogramar siguen`} igual.`;
    else if (st.dia.agendadoMin) citas = 'Este cierre no deja citas por reprogramar.';
    caja.append(el('p', '', citas));
    pintarFuera(nodoFuera, c.fuera, { titulo: tituloFuera(c.fuera.length, 'queda fuera', 'quedan fuera'), ...act.fuera() });
    if (c.fuera.length) caja.append(nodoFuera);
  }
  const anula = cambiosDeNutrisEnElDia(st.dia, datos.nutricionistas);
  if (anula.length) caja.append(el('p', '', anula.length === 1 ? 'Se anula el cambio de ese día:' : 'Se anulan los cambios de ese día:'), el('ul', 'dp-lista', ...anula.map((t) => el('li', '', t))));
  if (st.sucio) caja.append(el('p', 'dp-mut', 'Lo que editaste en este cajón y no guardaste se descarta.'));
  caja.append(el('div', 'dp-conf-acc',
    boton(st.guardando ? 'Cerrando…' : 'Cerrar el día', 'dp-bpel dp-bpel--lleno', () => act.confirmarCierre(), { disabled: c.estado !== 'listo' || st.guardando, foco: 'cierre-si' }),
    boton('Cancelar', 'dp-b2', () => act.cancelarCierre(), { foco: 'cierre-no' })));
  return caja;
}

// ─── «Cada nutri ese día» ───

// Palabras clave de día completo de Google que la sacan ese día (mientras se lean): mandan sobre el panel.
const notasGoogle = (dia, id) => avisosGoogleDeNutri({ ...dia, bloqueos: (dia.bloqueos ?? []).filter((b) => b.nutris) }, id)
  .map((t) => el('p', 'dp-aviso', t));

function resumen(datos, dia, id, e) {
  const n = dia.nutris.find((x) => x.id === id);
  const tope = dia.sinTope ? '' : ` de ${horasTexto(dia.topeNutriMin)}`;
  const agendado = `${horasTexto(n?.agendadoMin ?? 0)}${tope} h`;
  if (e && editorCambiado(e.ed, e.original)) {
    const { ed } = e;
    if (ed.quitar) return `vuelve a su horario · sin guardar`;
    return `${ed.viene ? `${tramosCortos(ed.tramos)}${MOD_CORTA[ed.modalidad]}` : 'no viene'} · sin guardar`;
  }
  if (!n) return dia.ausentesPorCambio.includes(id) ? 'no viene ese día (cambio de ese día)' : 'no viene';
  return `${tramosCortos(n.tramos)}${MOD_CORTA[n.modalidad]} · ${agendado}`;
}

function filaNutri(ctx, id) {
  const { st, datos, act } = ctx;
  const e = st.ediciones.get(id);
  const notas = notasGoogle(st.dia, id);
  return el('div', 'dp-q', el('div', 'dp-fila',
    el('span', 'dp-nutri', punto(datos, id), el('b', '', nombreDe(datos, id)), el('span', 'dp-mut', resumen(datos, st.dia, id, e))),
    boton('editar', 'dp-b2', () => act.abrirNutri(id), { foco: `editar-${id}`, 'aria-label': `Editar a ${nombreDe(datos, id)} ese día` })),
  notas.length ? el('div', 'dp-pad', ...notas) : null);
}

function editorNutri(ctx, id) {
  const { st, datos, act } = ctx;
  const e = st.ediciones.get(id);
  const { ed } = e;
  const nombre = nombreDe(datos, id);
  const fecha = st.dia.fecha;
  const dias = DIAS_PLURAL[new Date(`${fecha}T12:00:00Z`).getUTCDay()];
  const cab = el('span', 'dp-nutri', punto(datos, id), el('b', '', nombre), el('span', 'dp-mut', resumen(datos, st.dia, id, null)),
    editorCambiado(ed, e.original) ? el('span', 'dp-chip', 'sin guardar') : null);
  cab.id = `dp-ed-${id}`;
  const form = el('form', 'dp-ed', cab);
  form.setAttribute('aria-labelledby', cab.id);
  form.addEventListener('submit', (ev) => ev.preventDefault());
  form.append(...notasGoogle(st.dia, id));

  if (ed.quitar) {
    form.append(el('p', '', `Al guardar, ${nombre} vuelve a su horario de los ${dias}.`),
      boton('No, seguir editando', 'dp-b2', () => act.ed(id, { quitar: false }, `volver-${id}`), { foco: `volver-${id}` }));
    return form;
  }
  form.append(grupo(`¿${nombre} viene el ${fechaCorta(fecha)}?`, [[true, 'Viene'], [false, 'No viene']], ed.viene,
    (v) => act.ed(id, { viene: v }, `viene-${id}-${v}`), { foco: `viene-${id}`, leyendaVisible: false }));

  if (ed.viene) {
    const tramos = el('div', 'dp-tramos');
    ed.tramos.forEach(([d, h], i) => {
      const horas = horasDeLista([d, h]);
      const fijar = (j, v) => { const t = ed.tramos.map((x) => [...x]); t[i][j] = Number(v); act.ed(id, { tramos: t }); };
      const etq = ed.tramos.length > 1 ? ` (tramo ${i + 1})` : '';
      tramos.append(el('div', 'dp-dos',
        lista(`Desde${etq}`, horas, d, (v) => fijar(0, v), { foco: `desde-${id}-${i}` }),
        lista(`Hasta${etq}`, horas, h, (v) => fijar(1, v), { foco: `hasta-${id}-${i}` })));
      if (i > 0) tramos.append(boton(`Quitar el tramo ${i + 1}`, 'dp-txt', () => act.ed(id, { tramos: ed.tramos.filter((_, j) => j !== i) }, `otro-${id}`)));
    });
    const ultimo = ed.tramos.at(-1);
    tramos.append(boton('+ otro tramo ese día', 'dp-txt', () => {
      const desde = Math.min(ultimo ? ultimo[1] + 60 : 900, 1380);
      act.ed(id, { tramos: [...ed.tramos.map((t) => [...t]), [desde, Math.min(desde + 120, 1440)]] }, `desde-${id}-${ed.tramos.length}`);
    }, { foco: `otro-${id}` }));
    form.append(tramos, grupo('Modalidad', MODALIDADES, ed.modalidad, (v) => act.ed(id, { modalidad: v }, `mod-${id}-${v}`), { foco: `mod-${id}` }));
  }

  form.append(grupo('¿Para cuándo?', [['solo', `Solo el ${fechaCorta(fecha)}`], ['rango', `Del ${fechaCorta(fecha)} al…`], ['semana', etiquetaSemana(fecha, e.version)]],
    ed.para, (v) => act.ed(id, { para: v }, v === 'rango' ? `hasta-sel-${id}` : `para-${id}-${v}`), { foco: `para-${id}` }));
  if (ed.para === 'rango') {
    const fechas = fechasDelRango(fecha, datos.dias);
    form.append(lista('Hasta el', fechas, ed.hasta, (v) => act.ed(id, { hasta: v || null }), { foco: `hasta-sel-${id}`, texto: fechaConMes, vacio: 'Elige el último día' }));
    if (ed.viene && ed.hasta) form.append(diasDelRango(ctx, id));
    form.append(el('p', 'dp-ayuda', 'Un cambio por día, todos con el mismo horario. «Deshacer» los quita juntos.'));
  }
  if (ed.para === 'semana') {
    const desdeOtra = versionDelDia(st.porNutri[id], fecha);
    form.append(el('p', 'dp-ayuda', `Cambia su semana tipo desde el ${fechaConMes(fecha)}${desdeOtra?.cadaDosSemanas ? ', con la misma alternancia' : ''}. La alternancia se cambia en «editar horario».`));
  }
  if (e.tieneCambioDia) form.append(boton(`Volver a su horario de los ${dias}`, 'dp-txt', () => act.ed(id, { quitar: true }, `volver-${id}`), { foco: `volver-${id}` }));
  form.append(el('div', 'dp-fila-acc',
    boton('Listo', 'dp-b2', () => act.cerrarNutri(id), { foco: `listo-${id}` }),
    boton(`Dejar a ${nombre} como estaba`, 'dp-txt', () => act.soltarNutri(id))));
  return form;
}

// «Del sáb 5 al…» con «Viene»: qué días. Marcados de entrada solo los que le tocan por su
// semana con el consultorio abierto; los otros, sin marcar y con el motivo. Solo van los marcados.
function diasDelRango(ctx, id) {
  const { st, datos, act } = ctx;
  const { ed } = st.ediciones.get(id);
  const f = el('fieldset', 'dp-rango', el('legend', 'dp-lab', 'Qué días'), el('p', 'dp-mut', `${fechaConMes(st.dia.fecha)} (este día)`));
  for (const x of fechasDelRangoConMotivo({ fecha: st.dia.fecha, hasta: ed.hasta, dias: datos.dias, porNutri: st.porNutri[id] })) {
    const caja = el('input');
    caja.type = 'checkbox';
    caja.checked = ed.marcas?.[x.fecha] ?? x.porDefecto;
    caja.dataset.foco = `marca-${id}-${x.fecha}`;
    caja.addEventListener('change', () => act.marcar(id, x.fecha, caja.checked));
    f.append(el('label', 'dp-check', caja, el('span', '', fechaConMes(x.fecha)), x.motivo ? el('small', 'dp-mut', ` · ${x.motivo}`) : null));
  }
  return f;
}

export function nutris(ctx) {
  const { st, datos, act } = ctx;
  const { dia } = st;
  const ids = datos.nutricionistas.map((n) => n.id)
    .filter((id) => dia.nutris.some((n) => n.id === id) || dia.ausentesPorCambio.includes(id) || st.ediciones.has(id));
  const partes = [el('h3', 'dp-sec', 'Cada nutri ese día')];
  if (!ids.length) partes.push(el('p', 'dp-mut', 'Nadie viene ese día.'));
  for (const id of ids) partes.push(st.abiertas.has(id) ? editorNutri(ctx, id) : filaNutri(ctx, id));
  const faltan = datos.nutricionistas.filter((n) => !ids.includes(n.id));
  if (faltan.length && !dia.cerrado) {
    partes.push(boton('+ Agregar a una nutri que ese día no viene', 'dp-b2 dp-b2--ancho', () => act.agregar(!st.agregando),
      { foco: 'agregar', 'aria-expanded': String(st.agregando) }));
  }
  if (st.agregando && faltan.length) {
    const g = el('div', 'dp-agregar', ...faltan.map((n) => boton(n.nombre, 'dp-b2', () => act.agregarNutri(n.id), { foco: `agregar-${n.id}` })));
    g.setAttribute('role', 'group');
    g.setAttribute('aria-label', 'A quién agregar ese día');
    partes.push(g);
  }
  return partes;
}
