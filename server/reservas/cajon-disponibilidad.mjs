// El cajón del día de la pestaña «Disponibilidad» (spec 2026-11-27, «Cajón del
// día»): lo que no es DOM. Puro y para el navegador (lo importa
// src/scripts/panel-disp-cajon*.js): arma el editor de cada nutri, los cambios
// que se mandan a simular y guardar, la `base` del lote y los textos del cajón.
// Recibe lo que manda el GET del mes (task-8: dias[], semana.porNutri).
import { diaSemana, diasEntre, sumarDias } from './tiempo.mjs';
import { claveVersion, esCambioDeDia, fechaCorta, fechaConMes } from './cambios-disponibilidad.mjs';
import { horasTexto, tramosCortos } from './vista-disponibilidad.mjs';

const PASO = 30;
const DIA_MIN = 1440;
const SIN_CONSULTORIO = [540, 1080]; // 9 a 18, solo como punto de partida del editor
export const DIAS_PLURAL = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados'];
const MODALIDAD_CORTA = { video: 'solo video', presencial: 'solo presencial', ambas: 'presencial y video' };
const copia = (tramos) => tramos.map((t) => [...t]);
const ordenar = (tramos) => copia(tramos).sort((a, b) => a[0] - b[0]);
const mismo = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Las horas de las listas «Desde» y «Hasta»: de 30 en 30, de 6:00 a 23:00, más
// las que ya tiene el día aunque caigan fuera (y sean de 30 en 30).
export function horasDeLista(extra = [], { desde = 360, hasta = 1380 } = {}) {
  const horas = new Set();
  for (let m = desde; m <= hasta; m += PASO) horas.add(m);
  for (const m of extra) if (Number.isInteger(m) && m % PASO === 0 && m >= 0 && m <= DIA_MIN) horas.add(m);
  return [...horas].sort((a, b) => a - b);
}

// De la semana tipo de una nutri (semana.porNutri[id]), la versión de ese día de
// la semana que manda en la fecha: el «vale desde» más reciente que no la pasa.
export function versionDelDia(porNutri = [], fecha) {
  const dia = diaSemana(fecha);
  return porNutri.filter((v) => v.dia === dia && v.valeDesde <= fecha)
    .reduce((mejor, v) => (!mejor || v.valeDesde > mejor.valeDesde ? v : mejor), null);
}
// ¿Le toca esa fecha? Quien va cada dos semanas solo las semanas de su alternancia.
export const leToca = (v, fecha) => Boolean(v) && (!v.cadaDosSemanas || Math.abs(diasEntre(v.cadaDosSemanas, fecha)) % 14 === 0);

// El editor de una nutri en ese día: { original, ed, tieneCambioDia, version }.
//   original: lo que hoy vale ({ viene, tramos, modalidad }), para saber si se tocó;
//   ed: lo que se edita ({ viene, tramos, modalidad, para: 'solo'|'rango'|'semana', hasta, quitar }).
// Con `agregar`, la nutri que no viene pasa a venir con su horario de ese día de la
// semana (o el del consultorio).
export function editorDeNutri(dia, id, porNutri = [], { agregar = false } = {}) {
  const n = dia.nutris.find((x) => x.id === id);
  const version = versionDelDia(porNutri, dia.fecha);
  const tieneCambioDia = Boolean(n?.cambio) || dia.ausentesPorCambio.includes(id);
  const deSemana = version?.tramos?.length ? version.tramos : [dia.clinica ?? SIN_CONSULTORIO];
  const original = n
    ? { viene: true, tramos: copia(n.tramos), modalidad: n.modalidad }
    : { viene: false, tramos: [], modalidad: version?.modalidad ?? 'ambas' };
  const ed = {
    viene: n ? true : agregar,
    tramos: n ? copia(n.tramos) : copia(deSemana),
    modalidad: n?.modalidad ?? version?.modalidad ?? 'ambas',
    para: 'solo', hasta: null, quitar: false,
  };
  return { original, ed, tieneCambioDia, version };
}

// ¿El editor dice algo distinto de lo que hoy vale ese día?
export function editorCambiado(ed, original) {
  if (ed.quitar || ed.para !== 'solo') return true;
  if (ed.viene !== original.viene) return true;
  if (!ed.viene) return false;
  return ed.modalidad !== original.modalidad || !mismo(ordenar(ed.tramos), ordenar(original.tramos));
}

// Los cambios de una nutri. `e`: lo que devolvió editorDeNutri (tieneCambioDia, version).
export function cambiosDeNutri(fecha, id, ed, e) {
  if (ed.quitar) return [{ tipo: 'dia-nutri-quitar', fecha, nutricionistaId: id }];
  const tramos = ed.viene ? ordenar(ed.tramos) : [];
  if (ed.para === 'semana') {
    const semana = { tipo: 'semana-nutri', nutricionistaId: id, dia: diaSemana(fecha), valeDesde: fecha, tramos,
      modalidad: ed.modalidad, cadaDosSemanas: e.version?.cadaDosSemanas ?? null };
    // El cambio de ese día manda sobre la semana: sin quitarlo, ese día no cambiaría.
    return e.tieneCambioDia ? [{ tipo: 'dia-nutri-quitar', fecha, nutricionistaId: id }, semana] : [semana];
  }
  const fechas = [fecha];
  if (ed.para === 'rango' && ed.hasta && ed.hasta > fecha) {
    // «Viene»: solo los días elegidos en la lista (fechasDelRangoConMotivo). «No viene»: todos.
    if (ed.viene && Array.isArray(ed.elegidas)) fechas.push(...ed.elegidas.filter((f) => f > fecha && f <= ed.hasta).sort());
    else for (let f = sumarDias(fecha, 1); f <= ed.hasta; f = sumarDias(f, 1)) fechas.push(f);
  }
  return fechas.map((f) => ({ tipo: 'dia-nutri', fecha: f, nutricionistaId: id, tramos: copia(tramos), modalidad: ed.modalidad }));
}

// Todos los cambios del cajón: primero el del equipo (si cierra, después de él
// van los de nutri, que mandan sobre el cierre), luego cada nutri en su orden.
// `ediciones`: Map id -> editorDeNutri (con su `ed` actual). Una nutri abierta
// pero sin tocar no manda nada.
export function cambiosDelCajon({ fecha, equipo = {}, ediciones, nutricionistas }) {
  const cambios = [];
  const campos = Object.fromEntries(Object.entries(equipo).filter(([, v]) => v !== undefined));
  if (Object.keys(campos).length) cambios.push({ tipo: 'dia-equipo', fecha, ...campos });
  for (const { id } of nutricionistas) {
    const e = ediciones.get(id);
    if (e && editorCambiado(e.ed, e.original)) cambios.push(...cambiosDeNutri(fecha, id, e.ed, e));
  }
  return cambios;
}

// La `base` de guardar (task-8, ronda 1): la base entera del GET de cada fecha
// que toca un cambio de un día, y la id de cada versión de la semana que se
// reemplaza (null si es nueva). Una fecha sin base conocida es un error: guardar
// sin ella pisaría en silencio lo que otro guardó.
export function baseDelLote(cambios, basePorFecha, porNutri = {}) {
  const base = {};
  for (const c of cambios) {
    if (esCambioDeDia(c)) {
      if (!(c.fecha in basePorFecha)) throw new Error(`cajón: no hay base del ${c.fecha}`);
      Object.assign(base, basePorFecha[c.fecha]);
    } else if (c.tipo === 'semana-nutri') {
      const clave = claveVersion(c);
      base[clave] = (porNutri[c.nutricionistaId] ?? []).find((v) => v.claveBase === clave)?.id ?? null;
    }
  }
  return base;
}

// El aviso ámbar de «El consultorio ese día»: el tope del equipo deja vender menos
// de lo que una sola nutri podría vender (su tope y sus horas libres).
export function topeFrena(dia, nutricionistas) {
  if (dia.pasado || dia.sinTope || dia.quedanMin == null) return null;
  const capacidad = (n) => Math.max(0, Math.min(dia.topeNutriMin - n.agendadoMin, n.libresMin));
  const mejor = dia.nutris.reduce((m, n) => (!m || capacidad(n) > capacidad(m) ? n : m), null);
  if (!mejor) return null;
  const libre = capacidad(mejor);
  const equipo = Math.max(0, dia.topeEquipoMin - dia.agendadoMin);
  if (!(equipo < libre && dia.quedanMin < libre)) return null;
  const nombre = nutricionistas.find((n) => n.id === mejor.id)?.nombre ?? mejor.id;
  const vende = dia.quedanMin > 0 ? `solo puede vender ${horasTexto(dia.quedanMin)} h más este día` : 'ya no puede vender más horas este día';
  return `El tope del equipo manda: aunque ${nombre} tenga ${horasTexto(libre)} h libres, la web ${vende}.`;
}

// «hace 3 min», «hace 2 h» o «el sáb 28-nov» (hora de Lima).
export function haceTexto(en, ahora = new Date()) {
  const min = Math.floor((ahora.getTime() - Date.parse(en)) / 60000);
  if (min < 1) return 'hace menos de 1 min';
  if (min < 60) return `hace ${min} min`;
  if (min < 24 * 60) return `hace ${Math.floor(min / 60)} h`;
  const fecha = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date(en));
  return `el ${fechaConMes(fecha)}`;
}

export const textoGuardar = (n) => (n ? `Guardar y dejar ${n} ${n === 1 ? 'cita' : 'citas'} por reprogramar` : 'Guardar');

// «17:00 · presencial · Paciente de ejemplo».
export const lineaCita = (f) => `${f.hora} · ${f.modalidad === 'video' ? 'video' : 'presencial'} · ${f.paciente || 'Sin nombre'}`;

// Solo con los dígitos del número: nada del texto guardado llega a la URL.
export function enlaceWhatsapp(numero) {
  const digitos = String(numero ?? '').replace(/\D/g, '');
  return digitos ? `https://wa.me/${digitos}` : null;
}

// El tercer botón de «¿Para cuándo?».
export function etiquetaSemana(fecha, version) {
  const dias = DIAS_PLURAL[diaSemana(fecha)];
  return version?.cadaDosSemanas ? `Sus ${dias} desde el ${fechaCorta(fecha)}` : `Todos los ${dias}`;
}

// Las fechas que se pueden elegir en «Del sáb 5 al…»: las siguientes que trae el mes.
export const fechasDelRango = (fecha, dias) => dias.filter((d) => d.fecha > fecha && !d.sinDatos && !d.pasado).map((d) => d.fecha);

// Los cambios de nutri de ese día que un cierre anula: «Paola: 10–16, solo video».
export function cambiosDeNutrisEnElDia(dia, nutricionistas) {
  return nutricionistas.flatMap(({ id, nombre }) => {
    const n = dia.nutris.find((x) => x.id === id && x.cambio);
    if (n) return [`${nombre}: ${tramosCortos(n.tramos)}${n.modalidad === 'ambas' ? '' : `, ${MODALIDAD_CORTA[n.modalidad]}`}`];
    return dia.ausentesPorCambio.includes(id) ? [`${nombre}: no viene`] : [];
  });
}

// «Del sáb 5 al…» con «Viene»: cada día del rango (después del del cajón), marcado de
// entrada solo si ese día le toca por su semana y el consultorio abre; si no, el motivo.
//   dias: los del GET del mes (fecha, cerrado, clinica); porNutri: semana.porNutri[id].
export function fechasDelRangoConMotivo({ fecha, hasta, dias, porNutri = [] }) {
  if (!hasta) return [];
  return dias.filter((d) => d.fecha > fecha && d.fecha <= hasta && !d.sinDatos && !d.pasado).map((d) => {
    const v = versionDelDia(porNutri, d.fecha);
    let motivo = null;
    if (d.cerrado) motivo = 'día cerrado';
    else if (!d.clinica) motivo = 'consultorio cerrado';
    else if (!v?.tramos?.length) motivo = `no viene los ${DIAS_PLURAL[diaSemana(d.fecha)]}`;
    else if (!leToca(v, d.fecha)) motivo = 'no le toca (va cada dos semanas)';
    return { fecha: d.fecha, porDefecto: !motivo, motivo };
  });
}

// Un rango sin último día no se puede simular ni guardar.
export function rangoIncompleto(ediciones, nutricionistas) {
  for (const { id, nombre } of nutricionistas) {
    const e = ediciones.get(id);
    if (e && !e.ed.quitar && e.ed.para === 'rango' && !e.ed.hasta) return `Elige el último día del rango de ${nombre}.`;
  }
  return null;
}

// Lo que las palabras clave de día completo de Google (mientras se lean) dicen de
// ella ese día, desde dia.bloqueos: mandan sobre el panel.
export function avisosGoogleDeNutri(dia, id) {
  return (dia.bloqueos ?? []).filter((b) => b.todoElDia && (b.nutris === null || b.nutris?.includes(id))).map((b) => (b.nutris === null
    ? `Google Calendar cierra este día («${b.titulo}»): mientras siga en el calendario, la web no ofrece horas aunque guardes.`
    : `Google Calendar la saca este día («${b.titulo}»): mientras siga en el calendario, la web no la ofrece aunque guardes.`));
}
