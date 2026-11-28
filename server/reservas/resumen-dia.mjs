// Resumen de un día para la pestaña «Disponibilidad» (spec 2026-11-27, «El
// número quedan» y «Citas que quedan fuera»). Puro, sin red ni base: recibe el
// día resuelto (resolverDia), los eventos del calendario ya normalizados y las
// reservas activas (reservasActivasEntre). Tramos en minutos desde la
// medianoche de Lima.
import { horasLibres, reservaCabe, bloqueosEntre, ausenciasDelDia } from './disponibilidad.mjs';
import { fechaLima, inicioUtcMin } from './tiempo.mjs';
import { MARGEN_MIN } from './constantes.mjs';

const MIN_MS = 60 * 1000;
const DIA_MIN = 24 * 60;
const PASO_MIN = 30;
// Bastante más que la ventana de venta: «quedan» también se muestra en los días
// que todavía no se venden.
const HASTA_DIAS_RESUMEN = 400;

const sumaMin = (reservas) => reservas.reduce((s, r) => s + (r.duracion_min ?? 60), 0);

export function resumenDia({ fecha, dia, nutricionistas, eventos, reservas, ahora }) {
  if (!dia) throw new Error('resumenDia: falta dia');
  if (dia.fecha !== fecha) throw new Error(`resumenDia: el dia es del ${dia.fecha}, no del ${fecha}`);
  const pasado = fecha < fechaLima(ahora);
  // Las mismas reservas que cuentan para los topes: confirmadas y horas apartadas.
  const delDia = reservas.filter((r) => r.fecha_lima === fecha);
  const agendadoMin = sumaMin(delDia);

  // Las horas de 30 min que el motor podría vender hoy mismo a esa nutri, sin
  // mirar los topes. Solo en lo presencial pesa el consultorio único. En un día
  // pasado no se calculan (el motor no da horas antes de hoy): libresMin es 0.
  const horasDe = (id, suyo) => horasLibres({
    fecha, dia, nutricionistas, eventos, reservas: delDia, ahora, filtroNutricionista: id,
    modalidad: suyo.modalidad === 'presencial' ? 'presencial' : 'video',
    duracionMin: PASO_MIN, pasoMin: PASO_MIN, margenMin: MARGEN_MIN, sinTope: true,
    desdeDias: 0, hastaDias: HASTA_DIAS_RESUMEN,
  });
  const horas = new Map(nutricionistas.filter((n) => dia.nutris[n.id])
    .map(({ id }) => [id, horasDe(id, dia.nutris[id])]));

  const nutris = nutricionistas.filter((n) => dia.nutris[n.id]).map(({ id }) => {
    const suyo = dia.nutris[id];
    return {
      id, tramos: suyo.tramos, modalidad: suyo.modalidad, cambio: suyo.cambio,
      agendadoMin: sumaMin(delDia.filter((r) => r.nutricionista_id === id)),
      libresMin: PASO_MIN * horas.get(id).length,
    };
  });
  // Quien ya pasó su tope aporta 0: no le resta a las demás.
  const aporte = (lista) => lista.reduce(
    (s, n) => s + Math.max(0, Math.min(dia.topeNutriMin - n.agendadoMin, n.libresMin)), 0,
  );
  // Las «solo presencial» se turnan un único consultorio: juntas no venden más que
  // las horas distintas en que alguna de ellas está libre.
  const soloPresencial = nutris.filter((n) => n.modalidad === 'presencial');
  const delConsultorio = new Set(soloPresencial.flatMap((n) => horas.get(n.id).map((h) => h.inicio)));
  const porNutri = aporte(nutris.filter((n) => n.modalidad !== 'presencial'))
    + Math.min(aporte(soloPresencial), PASO_MIN * delConsultorio.size);

  // Las palabras clave de día completo (mientras se lean) que cierran el día o
  // sacan a alguien, evento por evento y con las reglas del motor. Un cierre vale
  // para todas, aunque su título nombre a alguien.
  const porPalabra = eventos.flatMap((ev) => {
    const { cerrada, ausentes } = ausenciasDelDia([ev], fecha, nutricionistas, { palabrasClave: dia.palabrasClave });
    if (!cerrada && !ausentes.size) return [];
    const quienes = cerrada ? null : nutricionistas.filter((n) => ausentes.has(n.id)).map((n) => n.id);
    return [{ titulo: ev.titulo, todoElDia: true, desde: null, hasta: null, creador: ev.creador ?? null, nutris: quienes }];
  });
  // El día en ms. Los bloqueos con hora que lo tocan, recortados a él.
  const medianoche = Date.parse(inicioUtcMin(fecha, 0));
  const enElDia = (iso) => Math.min(DIA_MIN, Math.max(0, (Date.parse(iso) - medianoche) / MIN_MS));
  const conHora = bloqueosEntre(eventos, nutricionistas, medianoche, medianoche + DIA_MIN * MIN_MS)
    .map(({ ev, nutris: quienes }) => ({
      titulo: ev.titulo, todoElDia: false, desde: enElDia(ev.desde), hasta: enElDia(ev.hasta),
      creador: ev.creador ?? null, nutris: quienes,
    }))
    .sort((a, b) => a.desde - b.desde || b.hasta - a.hasta);
  // El día queda tapado por Google, no «lleno»: por un cierre de día completo
  // (tampoco lo reabre un cambio de una nutri) o por un evento con hora sin nombre
  // que cubre todo el consultorio. Si ya lo cerró el panel y nadie viene, el
  // cierre de Google no es lo que lo explica.
  const cierrePorPalabra = porPalabra.some((b) => b.nutris === null) && !(dia.cerrado && !nutris.length);
  const consultorioTapado = Boolean(dia.clinica) && conHora
    .some((b) => b.nutris === null && b.desde <= dia.clinica[0] && b.hasta >= dia.clinica[1]);

  // Citas confirmadas que aún no empiezan y que ya no caben. Una hora apartada
  // no es una cita: no hay nada que reprogramar.
  const fuera = delDia
    .filter((r) => r.estado === 'confirmada' && Date.parse(r.inicio_utc) > ahora.getTime())
    .sort((a, b) => Date.parse(a.inicio_utc) - Date.parse(b.inicio_utc))
    .flatMap((reserva) => {
      const motivo = reservaCabe({ dia, nutricionistas, eventos, reserva });
      return motivo ? [{ reservaId: reserva.id, motivo, nutricionistaId: reserva.nutricionista_id }] : [];
    });

  return {
    fecha,
    pasado,
    cerrado: dia.cerrado,
    bloqueadoTodoElDia: cierrePorPalabra || consultorioTapado,
    bloqueos: [...porPalabra, ...conHora],
    quedanMin: pasado ? null : Math.max(0, Math.min(dia.topeEquipoMin - agendadoMin, porNutri)),
    agendadoMin,
    topeEquipoMin: dia.topeEquipoMin,
    topeNutriMin: dia.topeNutriMin,
    sinTope: dia.sinTope,
    clinica: dia.clinica,
    almuerzo: dia.almuerzo,
    ausentesPorCambio: nutricionistas.filter((n) => dia.ausentesPorCambio.includes(n.id)).map((n) => n.id),
    nutris,
    fuera,
  };
}
