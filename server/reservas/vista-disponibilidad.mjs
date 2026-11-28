// Lo que la vista «Mes» de la pestaña «Disponibilidad» escribe en cada celda y
// en «Todas las semanas» (spec 2026-11-27, «Pantalla»). Puro y para el
// navegador: lo importa el script del panel. Recibe lo que manda el GET del mes
// y devuelve textos planos (títulos de Google incluidos: pintar con textContent).
import { horaTexto, horasTexto as horasConUnidad, fechaConMes } from './cambios-disponibilidad.mjs';

const DIA_MIN = 1440;
const AVISO_MIN = 60; // ámbar con 1 h o menos por vender
const DIAS_ABREV = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

export const horasTexto = (min) => horasConUnidad(min).slice(0, -' h'.length);

const unir = (partes) => (partes.length < 2 ? partes.join('') : `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}`);
// «11–20» y «9:30–18».
const horaCorta = (min) => (min % 60 ? horaTexto(min) : String(min / 60));
export const tramosCortos = (tramos) => unir(tramos.map(([desde, hasta]) => `${horaCorta(desde)}–${horaCorta(hasta)}`));

// ─── Celda del mes ───

const celda = (campos) => ({ clase: '', cabecera: '', pie: '', lineas: [], rojo: null, nota: null, ...campos });

// Lo que alguien tiene que resolver. 'cambio' no dice quién cambió qué: también
// sale si alguien mueve la cita en Google.
function textoRojo(fuera, nutricionistas) {
  const partes = [];
  const tapadas = fuera.filter((f) => f.motivo === 'bloqueo');
  if (tapadas.length) {
    const ids = new Set(tapadas.map((f) => f.nutricionistaId));
    const nombres = nutricionistas.filter((n) => ids.has(n.id)).map((n) => n.nombre);
    const de = nombres.length ? ` de ${unir(nombres)}` : '';
    partes.push(`${tapadas.length} ${tapadas.length > 1 ? 'citas' : 'cita'}${de} dentro del bloqueo`);
  }
  const porCambio = fuera.filter((f) => f.motivo === 'cambio').length;
  if (porCambio) partes.push(`${porCambio} por reprogramar`);
  return partes.join(' · ') || null;
}

// ¿Los intervalos, juntos, tapan todo el tramo?
function tapado([desde, hasta], intervalos) {
  let llega = desde;
  for (const [a, b] of [...intervalos].sort((x, y) => x[0] - y[0])) {
    if (a <= llega && b > llega) llega = b;
  }
  return llega >= hasta;
}

const leToca = (bloqueo, id) => !bloqueo.nutris || bloqueo.nutris.includes(id);
// Un evento con hora, sin nombre, que tapa todo el horario del consultorio.
const cubreClinica = (b, clinica) => Boolean(clinica) && !b.todoElDia && !b.nutris
  && b.desde <= clinica[0] && b.hasta >= clinica[1];
// ¿Un evento con hora cae en algún tramo de alguien a quien le toca?
const pisaA = (b, presentes) => presentes
  .some((n) => leToca(b, n.id) && n.tramos.some(([desde, hasta]) => b.desde < hasta && b.hasta > desde));

// Los eventos con hora (más el almuerzo) tapan todo el horario de cada una.
function tapadasPorHoras(presentes, bloqueos, almuerzo) {
  const conHora = bloqueos.filter((b) => !b.todoElDia);
  if (!presentes.length || !conHora.length) return false;
  return presentes.every((n) => {
    const suyos = conHora.filter((b) => leToca(b, n.id)).map((b) => [b.desde, b.hasta]);
    if (almuerzo) suyos.push(almuerzo);
    return n.tramos.every((t) => tapado(t, suyos));
  });
}

// «Google Calendar · tramo · quién», del bloqueo que mejor explica el día: un
// cierre de día completo; uno con hora, sin nombre, que cubre el consultorio; una
// ausencia de día completo; y al final los demás con hora. A igualdad, el más largo.
function notaDeBloqueo(bloqueos, clinica) {
  const rango = (b) => {
    if (b.todoElDia) return b.nutris ? 2 : 0;
    if (b.nutris) return 4;
    return cubreClinica(b, clinica) ? 1 : 3;
  };
  const largo = (b) => (b.desde === null || b.hasta === null ? DIA_MIN : b.hasta - b.desde);
  const [b] = [...bloqueos].sort((x, y) => rango(x) - rango(y) || largo(y) - largo(x));
  if (!b) return null;
  const todoElDia = b.desde === null || b.hasta === null || largo(b) >= DIA_MIN;
  const tramo = todoElDia ? 'todo el día' : `${horaTexto(b.desde)}–${horaTexto(b.hasta)}`;
  // Google suele dar el correo de quien lo puso: en la celda basta lo de antes de la @.
  return ['Google Calendar', tramo, b.creador?.split('@')[0]].filter(Boolean).join(' · ');
}

// Un día del GET del mes → { clase, cabecera, pie, lineas, rojo, nota }.
//   clase: '' | 'aviso' | 'lleno-dia' | 'bq' | 'do' (cerrado, como el domingo).
//   cabecera: 'quedan X h' | 'lleno' | 'bloqueado' | 'cerrado' | '' (día pasado o sin datos).
// `ocultas`: ids que no se listan; todo lo demás sigue contando a todo el equipo.
export function celdaMes(resumen, { ocultas = [], nutricionistas = [] } = {}) {
  if (resumen.sinDatos) return celda();
  const { pasado, quedanMin, agendadoMin, topeEquipoMin, bloqueos, nutris } = resumen;
  const rojo = textoRojo(resumen.fuera, nutricionistas);

  // De un día pasado con citas se muestra lo agendado, no que estuvo cerrado o bloqueado.
  const pasadoConCitas = pasado && agendadoMin > 0;

  // Sin nadie en un día cerrado desde el panel o sin consultorio (el domingo).
  if ((resumen.cerrado || !resumen.clinica) && !nutris.length && !pasadoConCitas) {
    return celda({ clase: 'do', cabecera: 'cerrado', rojo });
  }

  // Quien no viene por una palabra clave de día completo sigue en `nutris`. En un
  // día pasado, quien tiene citas sale igual.
  const presentes = nutris.filter((n) => (pasado && n.agendadoMin > 0)
    || !bloqueos.some((b) => b.todoElDia && b.nutris?.includes(n.id)));
  const delDia = bloqueos.filter((b) => !b.nutris || nutris.some((n) => b.nutris.includes(n.id)));
  // Los que pueden explicar el día en la nota: los de día completo, los que caen en
  // el horario de alguien que viene y el que tiene tapado el consultorio.
  const causas = delDia.filter((b) => b.todoElDia || pisaA(b, presentes)
    || (resumen.bloqueadoTodoElDia && cubreClinica(b, resumen.clinica)));

  // Nada que vender sin que lo expliquen las citas: bloqueado, no «lleno».
  const sinNadaPorBloqueo = quedanMin === 0 && agendadoMin < topeEquipoMin
    && (!presentes.length || tapadasPorHoras(presentes, bloqueos, resumen.almuerzo));
  // `bloqueadoTodoElDia` con horas por vender: un cambio de un día abre fuera del consultorio.
  if (sinNadaPorBloqueo || (resumen.bloqueadoTodoElDia && !(quedanMin > 0) && !pasadoConCitas)) {
    return celda({
      clase: 'bq', cabecera: 'bloqueado', rojo,
      nota: notaDeBloqueo(causas, resumen.clinica) ?? 'Nadie viene',
    });
  }

  let clase = '';
  let cabecera = '';
  if (quedanMin === 0) [clase, cabecera] = ['lleno-dia', 'lleno'];
  else if (quedanMin !== null) {
    clase = quedanMin <= AVISO_MIN ? 'aviso' : '';
    cabecera = `quedan ${horasConUnidad(quedanMin)}`;
  }

  const lineas = nutricionistas.filter((n) => !ocultas.includes(n.id)).flatMap(({ id, nombre, color }) => {
    const suya = presentes.find((n) => n.id === id);
    return suya ? [{
      id, nombre, color, tramos: tramosCortos(suya.tramos), video: suya.modalidad === 'video',
      presencial: suya.modalidad === 'presencial', cambio: suya.cambio, horas: horasTexto(suya.agendadoMin),
    }] : [];
  });

  const agendadas = resumen.sinTope ? `${horasConUnidad(agendadoMin)} agendadas · sin tope`
    : `${horasTexto(agendadoMin)} de ${horasConUnidad(topeEquipoMin)} agendadas`;
  const pie = ocultas.length ? `${agendadas} · incluye a las ocultas` : agendadas;

  let nota = null;
  if (resumen.bloqueadoTodoElDia && quedanMin > 0) nota = notaDeBloqueo(causas, resumen.clinica);
  else if (resumen.seVendeDesde && quedanMin !== null) nota = `se vende desde el ${fechaConMes(resumen.seVendeDesde)}`;

  return { clase, cabecera, pie, lineas, rojo, nota };
}

// ─── Todas las semanas ───

const MODALIDAD_CORTA = { video: ' solo video', presencial: ' solo presencial', ambas: '' };
const desdeLunes = (dia) => (dia + 6) % 7;

// Los días con el mismo horario y modalidad van juntos: «lun, mar y jue 11–20».
function porHorario(versiones) {
  const grupos = new Map();
  for (const v of versiones) {
    const horario = `${tramosCortos(v.tramos)}${MODALIDAD_CORTA[v.modalidad] ?? ''}`;
    grupos.set(horario, [...(grupos.get(horario) ?? []), DIAS_ABREV[v.dia]]);
  }
  return [...grupos].map(([horario, dias]) => `${unir(dias)} ${horario}`);
}

// La semana de una nutri en una línea. Recibe `semana.porNutri[id]` del GET del
// mes y dice lo que vale hoy (`vigente`); lo programado a futuro no entra. Los
// días de cada dos semanas van juntos al final.
export function semanaTexto(porNutri = []) {
  const hoy = porNutri.filter((v) => v.vigente && v.tramos?.length)
    .sort((a, b) => desdeLunes(a.dia) - desdeLunes(b.dia));
  const partes = porHorario(hoy.filter((v) => !v.cadaDosSemanas));
  const alternas = hoy.filter((v) => v.cadaDosSemanas);
  if (alternas.length) {
    // Con varios tramos en un día, la «y» ya está ocupada: se separan con «;».
    const lista = porHorario(alternas);
    const junta = alternas.some((v) => v.tramos.length > 1) ? lista.join('; ') : unir(lista);
    partes.push(`${junta}, cada dos semanas`);
  }
  const texto = partes.join(' · ');
  return texto ? texto.charAt(0).toUpperCase() + texto.slice(1) : 'Sin horario';
}
