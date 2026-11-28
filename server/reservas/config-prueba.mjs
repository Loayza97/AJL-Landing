// Solo para pruebas. Arma la configuración de disponibilidad (la forma que
// devuelve cargarConfig) a partir del formato de antes: `ventanas` y
// `aperturas` en horas por nutri, horario del consultorio en horas, almuerzo,
// topes y fechas sin tope. Los valores por defecto son los que la web vendía
// el 28-nov-2026, los mismos de la siembra de 0023_disponibilidad.sql
// (esquema-disponibilidad.test.mjs lo comprueba fila por fila).
import { resolverDia } from './config-disponibilidad.mjs';
import { diaSemana, diasEntre } from './tiempo.mjs';

export const DIAS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
// Domingo sin clave: cerrado.
export const HORARIO_CLINICA = { 1: [10, 20], 2: [10, 20], 3: [9, 20], 4: [10, 20], 5: [10, 20], 6: [9, 19] };
export const ALMUERZO = [780, 840];
export const TOPES = { equipo: { semana: 360, sabado: 480 }, nutri: { semana: 240, sabado: 300 } };
export const SIN_TOPE_FECHAS = ['2026-11-28'];
const VALE_DESDE = '2026-01-01';

// En el código de antes, null y 'presencial' también se ofrecían por video.
const MODALIDAD = new Map([[null, 'ambas'], [undefined, 'ambas'], ['presencial', 'ambas'], ['video', 'video']]);
const enMinutos = ([desde, hasta]) => [desde * 60, hasta * 60];

function filaSemana(n, ventanas) {
  const modalidades = new Set(ventanas.map((v) => MODALIDAD.get(v.modalidad)));
  const alternancias = new Set(ventanas.map((v) => v.cadaDosSemanas ?? null));
  if (modalidades.size > 1 || alternancias.size > 1) {
    throw new Error(`config-prueba: ${n.id} tiene ventanas incompatibles el ${ventanas[0].dia}`);
  }
  return {
    id: `s-${n.id}-${DIAS.indexOf(ventanas[0].dia)}`, alcance: 'nutri', nutricionista_id: n.id,
    dia: DIAS.indexOf(ventanas[0].dia), tramos: ventanas.map((v) => enMinutos([v.desde, v.hasta])),
    modalidad: [...modalidades][0], cada_dos_semanas: [...alternancias][0], vale_desde: VALE_DESDE,
  };
}

// Una apertura pasa a ser un cambio de un día: sus horas más las de su ventana
// de ese día, si le tocaba. Como todo cambio de un día, no se recorta al
// consultorio: con el código de antes, la parte de la ventana sí se
// recortaba. Para las pruebas basta con ventanas dentro del consultorio.
function filaApertura(n, a) {
  const dow = diaSemana(a.fecha);
  const ventanas = (n.ventanas ?? []).filter((v) => DIAS.indexOf(v.dia) === dow
    && (!v.cadaDosSemanas || Math.abs(diasEntre(v.cadaDosSemanas, a.fecha)) % 14 === 0));
  const tramos = [...ventanas.map((v) => enMinutos([v.desde, v.hasta])), enMinutos([a.desde, a.hasta])]
    .sort((x, y) => x[0] - y[0]);
  return filaDia({ fecha: a.fecha, alcance: 'nutri', nutricionista_id: n.id, tramos,
    modalidad: ventanas.length ? MODALIDAD.get(ventanas[0].modalidad) : 'ambas' });
}

// Una fila de disp_dia como la entrega cargarConfig.
export const filaDia = (f) => ({
  id: `d-${f.alcance}-${f.nutricionista_id ?? ''}-${f.fecha}`, nutricionista_id: null, tramos: null, modalidad: null,
  cerrado: false, consultorio: null, almuerzo_abierto: false, tope_equipo_min: null, sin_tope: false, ...f,
});

export function configDesdeLegado({
  nutricionistas, horarioClinica = HORARIO_CLINICA, almuerzo = ALMUERZO, topes = TOPES,
  sinTopeFechas = SIN_TOPE_FECHAS, palabrasClave = true, dias = [],
}) {
  const consultorio = DIAS.map((_, dia) => ({
    id: `s-consultorio-${dia}`, alcance: 'consultorio', nutricionista_id: null, dia,
    tramos: horarioClinica[dia] ? [enMinutos(horarioClinica[dia])] : [], modalidad: null, cada_dos_semanas: null,
    vale_desde: VALE_DESDE,
  }));
  const deNutris = nutricionistas.flatMap((n) => DIAS
    .map((dia) => (n.ventanas ?? []).filter((v) => v.dia === dia))
    .filter((v) => v.length)
    .map((v) => filaSemana(n, v)));
  const ajustes = Object.entries({
    tope_equipo_semana: topes.equipo.semana, tope_equipo_sabado: topes.equipo.sabado,
    tope_nutri_semana: topes.nutri.semana, tope_nutri_sabado: topes.nutri.sabado,
    almuerzo, palabras_clave: palabrasClave,
  }).map(([clave, valor]) => ({ id: `s-${clave}`, clave, valor, vale_desde: VALE_DESDE }));
  return {
    semana: [...consultorio, ...deNutris],
    ajustes,
    // Las filas de `dias` van primero: resolverDia toma la primera de cada fecha.
    dias: [
      ...dias.map(filaDia),
      ...sinTopeFechas.map((fecha) => filaDia({ fecha, alcance: 'equipo', sin_tope: true })),
      ...nutricionistas.flatMap((n) => (n.aperturas ?? []).map((a) => filaApertura(n, a))),
    ],
  };
}

export const diaLegado = (fecha, nutricionistas, opciones = {}) => resolverDia(
  configDesdeLegado({ nutricionistas, ...opciones }), fecha,
);
