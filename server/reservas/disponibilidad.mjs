// Motor puro de horas libres. Sin red ni base de datos: recibe el equipo, los
// eventos del calendario ya normalizados, las reservas activas y el día ya
// resuelto de la configuración (`dia`, ver resolverDia en
// config-disponibilidad.mjs), y devuelve qué horas se pueden vender y a quién
// se le asignan. Tramos, consultorio, almuerzo y topes salen de `dia`; las
// reglas de cruce, margen, consultorio único, eventos y reparto viven aquí.
import { inicioUtcMin, fechaLima, diasEntre, finDeReserva } from './tiempo.mjs';

const MIN_MS = 60 * 1000;

export function normalizar(texto) {
  return String(texto || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function contienePalabra(texto, palabra) {
  return new RegExp(`(^|[^a-z0-9])${palabra}([^a-z0-9]|$)`).test(texto);
}

const cubreDia = (ev, fecha) => ev.todoElDia && ev.desde <= fecha && fecha < ev.hasta;

// «Nico solo virtual» (Joaquín, 2026-10-30): ese día o tramo no va presencial,
// pero sigue atendiendo por video. Sin nombre, vale para todas. Hace falta
// «solo virtual»: una cita a mano que solo diga «virtual» sigue ocupando.
const esSoloVirtual = (t) => /(^|[^a-z0-9])solo virtual([^a-z0-9]|$)/.test(t);
const nombradasEn = (t, nutricionistas) => {
  const n = nutricionistas.filter((x) => x.apodos.some((a) => contienePalabra(t, a)));
  return n.length ? n : nutricionistas;
};

// Palabras clave de los eventos de día completo. Con el ajuste `palabras_clave`
// apagado no se leen. Los avisos que crea el panel (ev.panel) nunca cuentan.
export function ausenciasDelDia(eventos, fecha, nutricionistas, { palabrasClave = true } = {}) {
  const ausentes = new Set();
  const soloVirtual = new Set();
  let cerrada = false;
  if (!palabrasClave) return { ausentes, cerrada, soloVirtual };
  for (const ev of eventos) {
    if (ev.panel || !cubreDia(ev, fecha)) continue;
    const t = normalizar(ev.titulo);
    if (esSoloVirtual(t)) {
      for (const n of nombradasEn(t, nutricionistas)) soloVirtual.add(n.id);
      continue;
    }
    if (contienePalabra(t, 'cerrado') || contienePalabra(t, 'feriado')) cerrada = true;
    // «nico viene» marca presencia en su sábado alterno; solo «no viene» es ausencia.
    if (contienePalabra(t, 'viene') && !t.includes('no viene')) continue;
    for (const n of nutricionistas) {
      if (n.apodos.some((a) => contienePalabra(t, a))) ausentes.add(n.id);
    }
  }
  return { ausentes, cerrada, soloVirtual };
}

const minutosDe = (r) => r.duracion_min ?? 60;

// Inicio y fin en ms de cada evento con hora, calculados una vez por evento y no
// en cada hora candidata (era la mayor parte de la CPU de /horas y del mes). Se
// guardan junto con los textos de los que salen: si el mismo objeto vuelve con
// otro desde/hasta, se recalculan.
const msEventos = new WeakMap();
function msDe(ev) {
  const c = msEventos.get(ev);
  if (c && c.desde === ev.desde && c.hasta === ev.hasta) return c;
  const n = { desde: ev.desde, hasta: ev.hasta, ini: Date.parse(ev.desde), fin: Date.parse(ev.hasta) };
  msEventos.set(ev, n);
  return n;
}
const seCruza = (ev, ini, fin) => {
  if (ev.todoElDia) return false;
  const { ini: a, fin: b } = msDe(ev);
  return a < fin && b > ini;
};

// Los eventos que ocupan la agenda. Los que creó el sistema (propio) ya están en
// la base, los avisos del panel (panel) nunca cuentan y los marcados como libres
// tampoco.
const ocupa = (ev) => !ev.propio && !ev.panel && ev.bloquea;

// Los eventos con hora que ocupan algo de ese tramo (en ms), cada uno con
// `nutris`: los ids que nombra su título, o null si no nombra a nadie y por eso
// ocupa a todas. «solo virtual» no está: no ocupa el tramo, solo saca de lo
// presencial.
export function bloqueosEntre(eventos, nutricionistas, ini, fin) {
  return eventos.filter((ev) => ocupa(ev) && seCruza(ev, ini, fin))
    .map((ev) => ({ ev, t: normalizar(ev.titulo) }))
    .filter(({ t }) => !esSoloVirtual(t))
    .map(({ ev, t }) => {
      const nombradas = nutricionistas.filter((n) => n.apodos.some((a) => contienePalabra(t, a)));
      return { ev, nutris: nombradas.length ? nombradas.map((n) => n.id) : null };
    });
}

// Un evento con hora puesto a mano en Google ocupa su tramo: si el título
// nombra a una nutricionista (por su apodo), solo a ella; si no nombra a
// nadie, a todas (Alejandro y Joaquín, 2026-10-22).
// «solo virtual» con hora solo las saca de lo presencial en ese tramo.
function bloqueadasPorEventos(eventos, nutricionistas, ini, fin, modalidad) {
  const bloqueadas = new Set();
  for (const ev of eventos) {
    if (ev.propio || ev.panel || !seCruza(ev, ini, fin)) continue;
    const t = normalizar(ev.titulo);
    if (esSoloVirtual(t)) {
      if (modalidad === 'presencial') for (const n of nombradasEn(t, nutricionistas)) bloqueadas.add(n.id);
      continue;
    }
    if (!ocupa(ev)) continue;
    for (const n of nombradasEn(t, nutricionistas)) bloqueadas.add(n.id);
  }
  return bloqueadas;
}

// Los tramos en que la nutricionista atiende ese día en esa modalidad, en
// minutos desde la medianoche de Lima, ya sin el almuerzo (nada puede pisarlo).
// 'ambas' sirve para las dos modalidades; 'video' y 'presencial', solo para la suya.
// La semana tipo se recorta al consultorio en lo presencial; el cambio de un día
// no: abre el consultorio para ella.
// (Se exporta para la migración de los eventos de Google, que compara estos tramos antes y después.)
export function libresDeNutri(id, dia, modalidad) {
  const suyo = dia.nutris[id];
  if (!suyo || (suyo.modalidad !== 'ambas' && suyo.modalidad !== modalidad)) return [];
  const recortar = modalidad === 'presencial' && !suyo.cambio;
  if (recortar && !dia.clinica) return [];
  const almuerzo = dia.almuerzo;
  return suyo.tramos.flatMap(([desde, hasta]) => {
    const t = recortar ? [Math.max(desde, dia.clinica[0]), Math.min(hasta, dia.clinica[1])] : [desde, hasta];
    if (!almuerzo || t[1] <= almuerzo[0] || t[0] >= almuerzo[1]) return [t];
    return [[t[0], almuerzo[0]], [almuerzo[1], t[1]]];
  }).filter(([desde, hasta]) => desde < hasta);
}

const ventanaCubre = (id, dia, modalidad, m, dur) => libresDeNutri(id, dia, modalidad)
  .some(([desde, hasta]) => m >= desde && m + dur <= hasta);

// Las horas en que puede empezar una cita: desde el comienzo de cada tramo libre,
// cada `paso` minutos, mientras la cita termine dentro del tramo. Un tramo que
// empieza a las 10:30 ofrece 10:30, 11:30…, nunca las 10:00.
function iniciosDeNutri(id, dia, modalidad, dur, paso) {
  const inicios = new Set();
  for (const [desde, hasta] of libresDeNutri(id, dia, modalidad)) {
    for (let m = desde; m + dur <= hasta; m += paso) inicios.add(m);
  }
  return inicios;
}

export function horasLibres({
  fecha, modalidad, nutricionistas, eventos, reservas, ahora, dia,
  filtroNutricionista = null, desdeDias = 1, hastaDias = 21,
  duracionMin = 60, pasoMin = 60, sinTope = false, margenMin = 0,
}) {
  if (!dia) throw new Error('horasLibres: falta dia');
  if (dia.fecha !== fecha) throw new Error(`horasLibres: el dia es del ${dia.fecha}, no del ${fecha}`);
  const distancia = diasEntre(fechaLima(ahora), fecha);
  if (distancia < desdeDias || distancia > hastaDias) return [];

  // Un día cerrado ya viene sin nutris en `dia`, salvo las que tienen su propio cambio.
  const { ausentes, cerrada, soloVirtual } = ausenciasDelDia(eventos, fecha, nutricionistas, { palabrasClave: dia.palabrasClave });
  if (cerrada) return [];

  const delDia = reservas.filter((r) => r.fecha_lima === fecha);
  const usados = delDia.reduce((s, r) => s + minutosDe(r), 0);
  if (!sinTope && usados + duracionMin > dia.topeEquipoMin) return [];

  const carga = (id) => delDia.filter((r) => r.nutricionista_id === id).length;
  const minutosNutri = (id) => delDia.filter((r) => r.nutricionista_id === id).reduce((s, r) => s + minutosDe(r), 0);
  const topeNutri = dia.topeNutriMin;
  const cruza = (r, ini, fin) => Date.parse(r.inicio_utc) < fin && Date.parse(finDeReserva(r)) > ini;
  const equipo = nutricionistas.filter((n) => !filtroNutricionista || n.id === filtroNutricionista);
  const inicios = new Map(equipo.map((n) => [n.id, iniciosDeNutri(n.id, dia, modalidad, duracionMin, pasoMin)]));
  const libres = [];
  const minutos = [...new Set([...inicios.values()].flatMap((x) => [...x]))].sort((x, y) => x - y);
  if (!minutos.length) return libres;
  // Solo los eventos con hora que tocan alguna de las horas candidatas del día
  // (filtrados una vez, no en cada hora).
  const primero = Date.parse(inicioUtcMin(fecha, minutos[0]));
  const ultimo = Date.parse(inicioUtcMin(fecha, minutos[minutos.length - 1])) + duracionMin * MIN_MS;
  const tocan = eventos.filter((ev) => seCruza(ev, primero, ultimo));
  for (const m of minutos) {
    const inicio = inicioUtcMin(fecha, m);
    const ini = Date.parse(inicio);
    const fin = ini + duracionMin * MIN_MS;
    // Nunca horas pasadas; con margenMin, tampoco las que empiezan antes de ese margen.
    if (ini <= ahora.getTime() || ini < ahora.getTime() + margenMin * MIN_MS) continue;
    if (modalidad === 'presencial'
      && delDia.some((r) => r.modalidad === 'presencial' && cruza(r, ini, fin))) continue;

    const bloqueadas = bloqueadasPorEventos(tocan, nutricionistas, ini, fin, modalidad);
    const candidatas = equipo.filter((n) => inicios.get(n.id).has(m)
      && !ausentes.has(n.id) && !bloqueadas.has(n.id)
      && !(modalidad === 'presencial' && soloVirtual.has(n.id))
      && (sinTope || minutosNutri(n.id) + duracionMin <= topeNutri)
      && !delDia.some((r) => r.nutricionista_id === n.id && cruza(r, ini, fin)));
    if (!candidatas.length) continue;

    const elegida = candidatas.reduce((a, b) => (carga(b.id) < carga(a.id) ? b : a));
    const hh = String(Math.floor(m / 60)).padStart(2, '0');
    const mm = String(m % 60).padStart(2, '0');
    libres.push({ inicio, hora: `${hh}:${mm}`, nutricionista_id: elegida.id });
  }
  return libres;
}

// ¿Una cita ya agendada sigue cabiendo en la disponibilidad de su día? null si
// cabe; 'cambio' si ya no entra en el horario de su nutri (por un cambio
// guardado); 'bloqueo' si la tapa un evento de Google (con hora, o las palabras
// clave de día completo mientras se lean). No mira las otras citas ni los topes.
export function reservaCabe({ dia, nutricionistas, eventos, reserva }) {
  const ini = Date.parse(reserva.inicio_utc);
  const fin = Date.parse(finDeReserva(reserva));
  const m = (ini - Date.parse(inicioUtcMin(dia.fecha, 0))) / MIN_MS;
  const id = reserva.nutricionista_id;
  if (!ventanaCubre(id, dia, reserva.modalidad, m, (fin - ini) / MIN_MS)) return 'cambio';
  const { ausentes, cerrada, soloVirtual } = ausenciasDelDia(eventos, dia.fecha, nutricionistas, { palabrasClave: dia.palabrasClave });
  if (cerrada || ausentes.has(id) || (reserva.modalidad === 'presencial' && soloVirtual.has(id))) return 'bloqueo';
  if (bloqueadasPorEventos(eventos, nutricionistas, ini, fin, reserva.modalidad).has(id)) return 'bloqueo';
  return null;
}
