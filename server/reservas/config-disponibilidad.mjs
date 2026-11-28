// Qué disponibilidad vale en una fecha. Puro: recibe las filas activas ya
// parseadas (ver cargarConfig en repo-disponibilidad.mjs), sin red ni base.
// Precedencia (spec 2026-11-27, «Cómo se combinan»): cambio de un día de la
// nutri, cambio de un día del equipo, semana tipo de la nutri y semana del
// consultorio. Tramos en minutos desde la medianoche de Lima.
import { diaSemana, diasEntre } from './tiempo.mjs';

export const TOPE_LIBRE = 100000; // minutos: en la práctica, sin tope

const AJUSTES = ['tope_equipo_semana', 'tope_equipo_sabado', 'tope_nutri_semana', 'tope_nutri_sabado',
  'almuerzo', 'palabras_clave'];

// De las versiones de una misma cosa, la del «vale desde» más reciente que no
// pase la fecha, sin importar el orden en que se guardaron.
const vigente = (filas, fecha) => filas.reduce(
  (mejor, f) => (f.vale_desde <= fecha && (!mejor || f.vale_desde > mejor.vale_desde) ? f : mejor), null,
);

// Sin valores de respaldo en el código: si falta un ajuste, se corta aquí.
function ajustesVigentes(filas, fecha) {
  return Object.fromEntries(AJUSTES.map((clave) => {
    const fila = vigente(filas.filter((a) => a.clave === clave), fecha);
    if (!fila) throw new Error(`configuración de disponibilidad: falta el ajuste «${clave}» para el ${fecha}`);
    return [clave, fila.valor];
  }));
}

// Quién viene ese día. El cambio de un día vale aunque no le toque por
// alternancia y aunque el día esté cerrado; la semana tipo, no.
function nutrisDelDia(semana, cambios, { fecha, cerrado }) {
  const nutris = {};
  for (const id of new Set([...semana, ...cambios].map((f) => f.nutricionista_id))) {
    const cambio = cambios.find((c) => c.nutricionista_id === id);
    let fila = cambio;
    if (!cambio) {
      if (cerrado) continue;
      fila = vigente(semana.filter((s) => s.nutricionista_id === id), fecha);
      if (fila?.cada_dos_semanas && Math.abs(diasEntre(fila.cada_dos_semanas, fecha)) % 14 !== 0) continue;
    }
    if (!fila?.tramos?.length) continue;
    nutris[id] = { tramos: fila.tramos, modalidad: fila.modalidad, cambio: Boolean(cambio) };
  }
  return nutris;
}

export function resolverDia(config, fecha) {
  const dow = diaSemana(fecha);
  const ajuste = ajustesVigentes(config.ajustes, fecha);
  const delDia = config.dias.filter((d) => d.fecha === fecha);
  const equipo = delDia.find((d) => d.alcance === 'equipo');
  const semana = config.semana.filter((s) => s.dia === dow);
  const consultorio = vigente(semana.filter((s) => s.alcance === 'consultorio'), fecha);
  // Cerrado es una fila con []. Sin fila, la semana está a medias: cortar y avisar.
  if (!consultorio) {
    throw new Error(`configuración de disponibilidad: falta el horario del consultorio para el ${fecha}`);
  }
  const cerrado = Boolean(equipo?.cerrado);
  const sinTope = Boolean(equipo?.sin_tope);
  const tipo = dow === 6 ? 'sabado' : 'semana';

  return {
    fecha,
    cerrado,
    // El consultorio tiene un solo horario por día: [] es cerrado.
    clinica: cerrado ? null : equipo?.consultorio ?? consultorio.tramos[0] ?? null,
    almuerzo: equipo?.almuerzo_abierto ? null : ajuste.almuerzo,
    topeEquipoMin: sinTope ? TOPE_LIBRE : equipo?.tope_equipo_min ?? ajuste[`tope_equipo_${tipo}`],
    topeNutriMin: sinTope ? TOPE_LIBRE : ajuste[`tope_nutri_${tipo}`],
    sinTope,
    palabrasClave: ajuste.palabras_clave,
    // Quienes tienen un cambio de ese día que dice «no viene»: no salen en `nutris`.
    ausentesPorCambio: delDia.filter((d) => d.alcance === 'nutri' && !d.tramos?.length).map((d) => d.nutricionista_id),
    nutris: nutrisDelDia(
      semana.filter((s) => s.alcance === 'nutri'),
      delDia.filter((d) => d.alcance === 'nutri'),
      { fecha, cerrado },
    ),
  };
}
