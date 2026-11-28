// Los editores de «Todas las semanas» de la pestaña «Disponibilidad» (spec
// 2026-11-27, «Otros estados» A y «Cómo se combinan»): lo que no es DOM. Puro y
// para el navegador (lo importa src/scripts/panel-disp-semana*.js).
//   - la semana tipo de una nutri: una fila por día de la semana, con tramos,
//     modalidad y «Se repite» (cada semana o cada dos semanas desde una fecha);
//   - el consultorio: su horario por día (un solo tramo o cerrado), el almuerzo
//     y los cuatro topes.
// Lo que se edita vale desde «Vale desde»: lo de antes de esa fecha es la versión
// que manda ese día (semana del GET del mes: la vigente hoy y las programadas).
// Solo los días y los ajustes que cambian van en el lote.
import { diaSemana, diasEntre, sumarDias } from './tiempo.mjs';
import { claveVersion, fechaConMes, horaTexto } from './cambios-disponibilidad.mjs';

export const ORDEN_DIAS = [1, 2, 3, 4, 5, 6, 0]; // de lunes a domingo
export const DIAS_CORTOS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
export const TOPES = ['tope_equipo_semana', 'tope_equipo_sabado', 'tope_nutri_semana', 'tope_nutri_sabado'];
export const NOMBRE_TOPE = {
  tope_equipo_semana: 'Tope del equipo, de lunes a viernes',
  tope_equipo_sabado: 'Tope del equipo, los sábados',
  tope_nutri_semana: 'Tope de cada nutri, de lunes a viernes',
  tope_nutri_sabado: 'Tope de cada nutri, los sábados',
};
const PASO = 30;
const SIN_CONSULTORIO = [540, 1080]; // 9 a 18: solo el punto de partida de un tramo nuevo
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const copia = (tramos) => tramos.map((t) => [...t]);
const ordenar = (tramos) => copia(tramos).sort((a, b) => a[0] - b[0]);
const mismo = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export const rangoTexto = ([d, h]) => `${horaTexto(d)}–${horaTexto(h)}`;
export const MODALIDAD_CORTA = { ambas: 'presencial y video', video: 'solo video', presencial: 'solo presencial' };

// De las versiones (semana.porNutri[id], semana.consultorio o semana.ajustes de una
// clave), la que manda en `fecha`: el «vale desde» más reciente que no la pasa.
const masReciente = (filas, fecha) => filas.filter((v) => v.valeDesde <= fecha)
  .reduce((m, v) => (!m || v.valeDesde > m.valeDesde ? v : m), null);
export const versionEn = (filas = [], dia, fecha) => masReciente(filas.filter((v) => v.dia === dia), fecha);
export const ajusteEn = (ajustes = [], clave, fecha) => masReciente(ajustes.filter((a) => a.clave === clave), fecha);

// Las versiones de ese día de la semana que empiezan después de hoy (ya programadas).
export const programadas = (filas = [], dia, hoy) => filas.filter((v) => v.dia === dia && v.valeDesde > hoy)
  .sort((a, b) => a.valeDesde.localeCompare(b.valeDesde));
export const ajustesProgramados = (ajustes = [], clave, hoy) => ajustes.filter((a) => a.clave === clave && a.valeDesde > hoy)
  .sort((a, b) => a.valeDesde.localeCompare(b.valeDesde));

// ─── Semana tipo de una nutri ───

// Lo que vale ese día de la semana en `fecha`: { tramos, modalidad, cadaDosSemanas }.
// Sin versión, no viene.
export function originalDeNutri(filas, dia, fecha) {
  const v = versionEn(filas, dia, fecha);
  return {
    tramos: copia(v?.tramos ?? []),
    modalidad: v?.modalidad ?? 'ambas',
    cadaDosSemanas: v?.tramos?.length ? v.cadaDosSemanas ?? null : null,
  };
}

// ¿La fila editada dice otra cosa que lo que vale? Sin tramos, «no viene» es igual
// a cualquier otro «no viene» (la modalidad y la alternancia no cuentan).
export function filaCambiada(ed, orig) {
  if (!ed) return false;
  const a = ordenar(ed.tramos);
  const b = ordenar(orig.tramos);
  if (!a.length && !b.length) return false;
  if (!mismo(a, b)) return true;
  return ed.modalidad !== orig.modalidad || (ed.cadaDosSemanas ?? null) !== (orig.cadaDosSemanas ?? null);
}

// Los `semana-nutri` del lote: uno por día que cambió, de lunes a domingo.
//   ediciones: Map dia -> { tramos, modalidad, cadaDosSemanas } (solo los días tocados).
export function cambiosDeSemanaNutri({ id, valeDesde, ediciones, filas }) {
  const cambios = [];
  for (const dia of ORDEN_DIAS) {
    const ed = ediciones.get(dia);
    if (!filaCambiada(ed, originalDeNutri(filas, dia, valeDesde))) continue;
    const tramos = ordenar(ed.tramos);
    cambios.push({
      tipo: 'semana-nutri', nutricionistaId: id, dia, valeDesde, tramos,
      modalidad: ed.modalidad ?? 'ambas', cadaDosSemanas: tramos.length ? ed.cadaDosSemanas ?? null : null,
    });
  }
  return cambios;
}

// Un tramo nuevo: el horario del consultorio ese día de la semana, o 9 a 18.
export function tramoNuevo(consultorio, dia, fecha) {
  const t = versionEn(consultorio, dia, fecha)?.tramos?.[0];
  return t ? [...t] : [...SIN_CONSULTORIO];
}
// «+ otro tramo»: después del último, de dos horas.
export function otroTramo(tramos) {
  const ultimo = tramos.at(-1);
  const desde = Math.min(ultimo ? ultimo[1] + 60 : 900, 1380);
  return [desde, Math.min(desde + 120, 1440)];
}

// ─── Alternancia: «Cada dos semanas, desde …» ───

// Las fechas de ese día de la semana desde `desde` (incluida).
function delDia(dia, desde) {
  const resto = ((dia - diaSemana(desde)) % 7 + 7) % 7;
  return sumarDias(desde, resto);
}
const mismaFase = (a, b) => Math.abs(diasEntre(a, b)) % 14 === 0;

// Las opciones de «Se repite»: cada semana, la alternancia que tiene (aunque sea vieja)
// y las otras semanas posibles. Todas las fechas caen ese día de la semana (la API
// rechaza otras). Valor 'cada' o la fecha.
export function opcionesAlternancia({ dia, actual = null, desde }) {
  const nombre = (f) => `Cada dos semanas, desde el ${fechaConMes(f)}`;
  const opciones = [{ valor: 'cada', texto: 'Cada semana' }];
  const valido = Boolean(actual) && diaSemana(actual) === dia;
  // La que tiene va siempre, aunque sea vieja (y aunque no cayera ese día: la API lo diría).
  if (actual) opciones.push({ valor: actual, texto: nombre(actual) });
  const primera = delDia(dia, desde);
  for (const f of [primera, sumarDias(primera, 7)]) {
    if (valido && mismaFase(f, actual)) continue;
    if (!opciones.some((o) => o.valor === f)) opciones.push({ valor: f, texto: nombre(f) });
  }
  return opciones;
}

// Las próximas `n` fechas en que le toca, desde `desde`.
export function proximasFechas({ dia, cadaDosSemanas = null, desde, n = 2 }) {
  let f = delDia(dia, desde);
  if (cadaDosSemanas && !mismaFase(f, cadaDosSemanas)) f = sumarDias(f, 7);
  const paso = cadaDosSemanas ? 14 : 7;
  return Array.from({ length: n }, (_, i) => sumarDias(f, i * paso));
}

// «próximas: 9 y 23-dic» o «próximas: 30-dic y 13-ene».
export function textoProximas(fechas) {
  const dm = (f) => `${Number(f.slice(8, 10))}-${MESES[Number(f.slice(5, 7)) - 1]}`;
  const d = (f) => String(Number(f.slice(8, 10)));
  const mismoMes = fechas.every((f) => f.slice(0, 7) === fechas[0].slice(0, 7));
  const partes = fechas.map((f, i) => (mismoMes && i < fechas.length - 1 ? d(f) : dm(f)));
  return `próximas: ${partes.length < 2 ? partes.join('') : `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}`}`;
}

// ─── «Vale desde» ───

// Desde hoy (nunca antes) y por `dias` días, más las fechas que ya tienen algo
// programado aunque caigan después (para poder corregirlo) y la elegida.
export function fechasValeDesde(hoy, { dias = 120, extra = [] } = {}) {
  const fechas = new Set();
  for (let i = 0; i < dias; i += 1) fechas.add(sumarDias(hoy, i));
  for (const f of extra) if (f && f >= hoy) fechas.add(f);
  return [...fechas].sort();
}

// ─── El consultorio, el almuerzo y los topes ───

// Lo que vale en `fecha`: { dias: { [dia]: tramo | null }, almuerzo, topes: { [clave]: min } }.
export function originalesConsultorio(semana, fecha) {
  const dias = {};
  for (const dia of ORDEN_DIAS) dias[dia] = versionEn(semana.consultorio, dia, fecha)?.tramos?.[0] ?? null;
  const valor = (clave) => ajusteEn(semana.ajustes, clave, fecha)?.valor ?? null;
  return { dias, almuerzo: valor('almuerzo'), topes: Object.fromEntries(TOPES.map((c) => [c, valor(c)])) };
}

// Los cambios del consultorio: los días que cambiaron (`semana-consultorio`) y los
// ajustes que cambiaron (`ajuste`), con el mismo «vale desde».
//   ed: { dias: Map dia -> tramo | null, almuerzo?: tramo | null (undefined si no se tocó), topes: { clave: min } }
export function cambiosDeConsultorio({ valeDesde, semana, ed }) {
  const orig = originalesConsultorio(semana, valeDesde);
  const cambios = [];
  for (const dia of ORDEN_DIAS) {
    if (!ed.dias.has(dia)) continue;
    const t = ed.dias.get(dia);
    if (mismo(t ?? null, orig.dias[dia])) continue;
    cambios.push({ tipo: 'semana-consultorio', dia, valeDesde, tramos: t ? [[...t]] : [] });
  }
  if (ed.almuerzo !== undefined && !mismo(ed.almuerzo, orig.almuerzo)) {
    cambios.push({ tipo: 'ajuste', clave: 'almuerzo', valor: ed.almuerzo ? [...ed.almuerzo] : null, valeDesde });
  }
  for (const clave of TOPES) {
    const v = ed.topes?.[clave];
    if (v !== undefined && v !== orig.topes[clave]) cambios.push({ tipo: 'ajuste', clave, valor: v, valeDesde });
  }
  return cambios;
}

// La lista de un tope: de 0,5 a 12 h de 30 en 30, con el valor que tiene aunque no esté.
export function topesDeLista(actual) {
  const valores = new Set(Array.from({ length: 24 }, (_, i) => (i + 1) * PASO));
  if (Number.isInteger(actual)) valores.add(actual);
  return [...valores].sort((a, b) => a - b);
}

// ─── La base del lote ───

// Para cada cambio de la semana o de un ajuste, la id de la versión con su misma
// clave en lo que se leyó (semana del GET del mes), o null si es nueva. Si otra
// persona guardó esa versión después, guardar responde 409.
export function baseDeSemana(cambios, semana) {
  const base = {};
  const todas = [...(semana.consultorio ?? []), ...(semana.ajustes ?? []), ...Object.values(semana.porNutri ?? {}).flat()];
  for (const c of cambios) {
    const clave = claveVersion(c);
    if (!clave) continue;
    base[clave] = todas.find((v) => v.claveBase === clave)?.id ?? null;
  }
  return base;
}
