// ─── Agenda de videollamadas con Alejandro (prototipo, 25-dic-2026) ────────
// La usan quien llega desde «Quiero mi plan» y quien llega directo.
// Solo se muestran horas que de verdad se atienden. La última videollamada termina a la hora de cierre.
// TODO lo que se puede cambiar vive aquí.

// Inicios cada 30 min desde `abre` hasta media hora antes de `cierra` (horas enteras de Lima).
const tramo = (abre, cierra) => Array.from({ length: (cierra - abre) * 2 },
  (_, i) => `${String(abre + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const LUN_A_VIE = tramo(10, 20);
const DOMINGO = tramo(10, 19);
const SABADO = tramo(10, 18);

export const AGENDA = {
  duracionMin: 30,          // minutos
  horizonteHoras: 72,       // solo las próximas 72 horas
  topePorSemana: 10,        // 10 por semana (lunes a domingo, hora de Lima)
  topePorDia: 2,            // 2 por día (hora de Lima)
  avisoMinimoMin: 120,      // se puede agendar hasta 2 horas antes
  recordatorioMinAntes: 120, // recordatorio por correo 2 horas antes
  // Descanso entre videollamadas. Con una de 10:00 a 10:30, la siguiente empieza a las 11:00 y la anterior termina a las 9:30.
  // Solo cuenta entre videollamadas tomadas, no contra los bloqueos del calendario. 0 = sin descanso.
  descansoMin: 30,
  // Llave: 0 = domingo … 6 = sábado. Cada valor es la hora en que EMPIEZA una videollamada, «HH:MM»,
  // hora de Lima. Un día sin horas: lista vacía. Cada día se puede configurar distinto.
  horario: { 0: DOMINGO, 1: LUN_A_VIE, 2: LUN_A_VIE, 3: LUN_A_VIE, 4: LUN_A_VIE, 5: LUN_A_VIE, 6: SABADO },
};

// Lima no tiene horario de verano: UTC−5 todo el año.
const LIMA_MS = 5 * 3600 * 1000;
const aLima = (d) => new Date(d.getTime() - LIMA_MS); // sus campos UTC son la hora de Lima
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const dos = (n) => String(n).padStart(2, '0');

export const diaLima = (iso) => aLima(new Date(iso)).toISOString().slice(0, 10);
export const horaLima = (iso) => { const l = aLima(new Date(iso)); return `${dos(l.getUTCHours())}:${dos(l.getUTCMinutes())}`; };
export function fechaLarga(iso) {
  const l = aLima(new Date(iso));
  return `${DIAS[l.getUTCDay()]} ${l.getUTCDate()} de ${MESES[l.getUTCMonth()]}`;
}
export const cuandoLegible = (iso) => `${fechaLarga(iso)}, ${horaLima(iso)}`;

// Lunes (fecha de Lima) de la semana de ese instante: las 10 por semana se cuentan de lunes a domingo.
// Inicio y fin (ISO, UTC) del día de Lima y de la semana (lunes a domingo) de ese instante: para que el
// servidor cuente los topes en la misma sentencia que agenda.
export function rangoDia(iso) {
  const ini = Date.parse(`${diaLima(iso)}T00:00:00.000Z`) + LIMA_MS;
  return [new Date(ini).toISOString(), new Date(ini + 86400000).toISOString()];
}
export function rangoSemana(iso) {
  const ini = Date.parse(`${semanaDe(iso)}T00:00:00.000Z`) + LIMA_MS;
  return [new Date(ini).toISOString(), new Date(ini + 7 * 86400000).toISOString()];
}

export function semanaDe(iso) {
  const l = aLima(new Date(iso));
  const dif = (l.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate() - dif)).toISOString().slice(0, 10);
}

const minutos = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

// Horarios que se pueden tomar ahora. `tomadas`: inicios (ISO) ya agendados, de cualquier semana.
// Devuelve { horarios: [{ inicio, fin }], motivo } donde motivo explica una lista vacía:
// 'tope' (se llenaron las 8 de la semana o los días de la ventana) o 'sin_horario' (nada libre en las próximas 72 horas).
export function horariosLibres({ ahora, tomadas = [], ocupados = [], config = AGENDA, exceptoInicio = null }) {
  const desde = ahora.getTime() + config.avisoMinimoMin * 60000;
  const hasta = ahora.getTime() + config.horizonteHoras * 3600000;
  const paso = config.duracionMin * 60000;
  const tomadasSet = new Set(tomadas.filter((t) => t !== exceptoInicio).map((t) => new Date(t).toISOString()));
  const porSemana = {};
  const porDia = {};
  for (const t of tomadas) {
    if (t === exceptoInicio) continue;
    porSemana[semanaDe(t)] = (porSemana[semanaDe(t)] || 0) + 1;
    porDia[diaLima(t)] = (porDia[diaLima(t)] || 0) + 1;
  }
  const topeDia = config.topePorDia ?? Infinity;
  const choca = (ini, fin) => ocupados.some((o) => new Date(o.desde).getTime() < fin && new Date(o.hasta).getTime() > ini);
  // Descanso: el candidato [ini, fin) debe quedar a `descansoMin` o más de cada videollamada tomada (salvo la propia).
  const descanso = (config.descansoMin ?? 0) * 60000;
  const otras = tomadas.filter((t) => t !== exceptoInicio).map((t) => new Date(t).getTime());
  const sinDescanso = (ini, fin) => otras.some((t) => t - descanso < fin && t + paso + descanso > ini);

  const candidatos = [];
  let llenas = 0;
  // Recorre los días de Lima que tocan la ventana.
  const hoyLima = aLima(ahora);
  for (let k = 0; k <= Math.ceil(config.horizonteHoras / 24) + 1; k++) {
    const base = Date.UTC(hoyLima.getUTCFullYear(), hoyLima.getUTCMonth(), hoyLima.getUTCDate() + k);
    const dow = new Date(base).getUTCDay();
    for (const hora of [...(config.horario[dow] || [])].sort()) {
      const ini = base + minutos(hora) * 60000 + LIMA_MS;
      const fin = ini + paso;
      if (ini < desde || ini > hasta) continue;
      const iso = new Date(ini).toISOString();
      if (tomadasSet.has(iso) || choca(ini, fin) || sinDescanso(ini, fin)) continue;
      if ((porSemana[semanaDe(iso)] || 0) >= config.topePorSemana) { llenas++; continue; }
      if ((porDia[diaLima(iso)] || 0) >= topeDia) { llenas++; continue; }  // ese día ya tiene sus 2
      candidatos.push({ inicio: iso, fin: new Date(fin).toISOString() });
    }
  }
  const motivo = candidatos.length ? null : (llenas ? 'tope' : 'sin_horario');
  return { horarios: candidatos, motivo };
}

// ¿Se puede tomar justo ese inicio? (el servidor lo vuelve a revisar al agendar).
export function esHorarioLibre(inicio, opciones) {
  return horariosLibres(opciones).horarios.some((h) => h.inicio === new Date(inicio).toISOString());
}

// Tarea previa. ÚNICO lugar del texto: lo leen la confirmación en pantalla y el correo.
export const TAREA_PREVIA = [
  'Anota qué has intentado antes para bajar de peso y qué pasó.',
  'Escribe un día normal tuyo de comidas, de la mañana a la noche.',
  'Piensa qué te gustaría lograr en los próximos meses y qué te lo hace difícil hoy.',
];
