// Foto de referencia del motor de horas: lo que la web vendía (fixtures/horas-antes.json)
// antes de pasar la disponibilidad a D1, con un escenario fijo. La foto se sacó
// con el motor de antes (commit 14ed2ce) y ya no se regenera: es la referencia.
// Queda como registro de cómo se hizo; su escenario lo sigue usando la prueba de oro
// (server/reservas/foto-horas.test.mjs).
// Uso: node scripts/foto-horas.mjs  compara el motor de hoy, con la siembra de
// D1 (db/d1), contra esa foto; no escribe nada.
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { horasLibres } from '../server/reservas/disponibilidad.mjs';
import { resolverDia } from '../server/reservas/config-disponibilidad.mjs';
import { cargarConfig } from '../server/reservas/repo-disponibilidad.mjs';
import { d1DePrueba } from '../server/reservas/d1-prueba.mjs';
import { DESDE_DIAS, HASTA_DIAS, MARGEN_MIN } from '../server/reservas/constantes.mjs';
import { sumarDias, sumarMinutos, inicioUtcMin } from '../server/reservas/tiempo.mjs';
import { nutricionistas } from '../src/data/nutricionistas.js';

export const RUTA_FOTO = fileURLToPath(new URL('../server/reservas/fixtures/horas-antes.json', import.meta.url));

// Eventos como los entrega normalizarEvento (google.mjs). En los de día
// completo, `hasta` es el día siguiente.
const diaCompleto = (titulo, fecha) => ({
  titulo, todoElDia: true, desde: fecha, hasta: sumarDias(fecha, 1), propio: false, bloquea: true,
});
const conHora = (titulo, fecha, desde, hasta) => ({
  titulo, todoElDia: false, desde: `${fecha}T${desde}:00-05:00`, hasta: `${fecha}T${hasta}:00-05:00`,
  propio: false, bloquea: true,
});
// Reserva confirmada, con los campos de reservasActivasEntre (repo.mjs).
const reserva = (nutricionista_id, fecha, minutos, duracion_min, modalidad) => {
  const inicio = inicioUtcMin(fecha, minutos);
  return {
    fecha_lima: fecha, inicio_utc: inicio, fin_utc: sumarMinutos(inicio, duracion_min), duracion_min,
    nutricionista_id, modalidad,
  };
};

// Citas seguidas de una nutri en un día: [hora, minutos, modalidad].
const citas = (nutri, fecha, lista) => lista.map(([hora, duracion, modalidad = 'presencial']) => {
  const [h, m] = hora.split(':').map(Number);
  return reserva(nutri, fecha, h * 60 + m, duracion, modalidad);
});

export function escenarioFoto() {
  return {
    ahora: new Date('2026-11-30T12:00:00Z'),
    fechas: Array.from({ length: 42 }, (_, i) => sumarDias('2026-11-30', i)),
    eventos: [
      diaCompleto('Nico solo virtual', '2026-12-03'),
      diaCompleto('feriado', '2026-12-25'),
      conHora('bloqueo', '2026-12-08', '09:30', '20:00'),
      conHora('Pago Dev Coach', '2026-12-10', '10:00', '11:00'),
      conHora('Jussara médico', '2026-12-15', '10:00', '12:00'),
      // Ausencias y modalidad por palabras clave.
      diaCompleto('Nico viene', '2026-12-09'),
      diaCompleto('Paola no viene', '2026-12-16'),
      diaCompleto('cerrado', '2026-12-23'),
      diaCompleto('solo virtual', '2026-12-28'),
      conHora('Paolo solo virtual', '2026-12-29', '14:00', '17:00'),
    ],
    reservas: [
      reserva('paola', '2026-12-05', 17 * 60, 60, 'presencial'),
      reserva('nico', '2026-12-05', 9 * 60, 60, 'video'),
      reserva('jussara', '2026-12-01', 10 * 60 + 30, 30, 'presencial'),
      // Sábado 12: equipo en 450 de 480.
      ...citas('paolo', '2026-12-12', [['10:00', 60], ['11:00', 60], ['12:00', 60]]),
      ...citas('paola', '2026-12-12', [['14:00', 60], ['15:00', 60], ['16:00', 60]]),
      ...citas('jussara', '2026-12-12', [['09:00', 60], ['10:00', 30, 'video']]),
      // Lunes 14: equipo en 330 de 360.
      ...citas('jussara', '2026-12-14', [['10:00', 60], ['14:00', 60]]),
      ...citas('nico', '2026-12-14', [['11:00', 60], ['12:00', 30]]),
      ...citas('paola', '2026-12-14', [['14:00', 60, 'video']]),
      ...citas('paolo', '2026-12-14', [['15:00', 60]]),
      // Jueves 17: equipo lleno, 360.
      ...citas('jussara', '2026-12-17', [['10:00', 60], ['14:00', 60]]),
      ...citas('nico', '2026-12-17', [['11:00', 60], ['12:00', 60]]),
      ...citas('paolo', '2026-12-17', [['15:00', 60], ['16:00', 60]]),
      // Viernes 18: Jussara en 210 de 240.
      ...citas('jussara', '2026-12-18', [['10:00', 60], ['11:00', 60], ['14:00', 60], ['15:00', 30]]),
      // Sábado 19: Nico en 270 de 300 y equipo en 420 de 480.
      ...citas('nico', '2026-12-19', [['09:00', 60], ['10:00', 60], ['11:00', 60], ['12:00', 60], ['14:00', 30]]),
      ...citas('jussara', '2026-12-19', [['09:00', 60, 'video']]),
      ...citas('paola', '2026-12-19', [['15:00', 60], ['16:00', 30]]),
      // Lunes 21: Nico lleno, 240.
      ...citas('nico', '2026-12-21', [['11:00', 60], ['12:00', 60], ['14:00', 60], ['15:00', 60]]),
    ],
  };
}

// La disponibilidad de cada fecha del escenario según la siembra de D1 (migración
// 0023), leída una sola vez: devuelve fecha -> Dia.
export async function diasDeLaSiembra(fechas = escenarioFoto().fechas) {
  const config = await cargarConfig(d1DePrueba(), { desde: fechas[0], hasta: fechas.at(-1) });
  return (fecha) => resolverDia(config, fecha);
}

// { "<fecha>|<modalidad>|<filtro>|<dur>": [{ hora, nutricionista_id }] }
// diaDe(fecha) -> Dia: de dónde sale la disponibilidad de cada fecha.
export function calcularFoto({ ahora, eventos, reservas, fechas, diaDe }) {
  if (typeof diaDe !== 'function') throw new Error('calcularFoto: falta diaDe');
  const foto = {};
  for (const fecha of fechas) {
    const dia = diaDe(fecha);
    for (const modalidad of ['presencial', 'video']) {
      for (const filtro of [null, ...nutricionistas.map((n) => n.id)]) {
        for (const duracion of [60, 30]) {
          foto[`${fecha}|${modalidad}|${filtro}|${duracion}`] = horasLibres({
            fecha, modalidad, nutricionistas, eventos, reservas, ahora, dia,
            filtroNutricionista: filtro, duracionMin: duracion, pasoMin: duracion,
            desdeDias: DESDE_DIAS, hastaDias: HASTA_DIAS, margenMin: MARGEN_MIN,
          }).map(({ hora, nutricionista_id }) => ({ hora, nutricionista_id }));
        }
      }
    }
  }
  return foto;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const foto = JSON.parse(readFileSync(RUTA_FOTO, 'utf8'));
  const hoy = calcularFoto({ ...escenarioFoto(), diaDe: await diasDeLaSiembra() });
  const distintas = Object.keys({ ...foto, ...hoy }).filter((k) => !isDeepStrictEqual(foto[k], hoy[k]));
  for (const k of distintas.slice(0, 20)) console.log(k, '\n  antes:', JSON.stringify(foto[k]), '\n  hoy:  ', JSON.stringify(hoy[k]));
  console.log(distintas.length ? `${distintas.length} combinaciones distintas` : `Igual a la foto: ${Object.keys(foto).length} combinaciones`);
  process.exitCode = distintas.length ? 1 : 0;
}
