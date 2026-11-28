import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resumenDia } from './resumen-dia.mjs';
import { horasLibres } from './disponibilidad.mjs';
import { resolverDia, TOPE_LIBRE } from './config-disponibilidad.mjs';
import { cargarConfig } from './repo-disponibilidad.mjs';
import { d1DePrueba } from './d1-prueba.mjs';
import { inicioUtcMin } from './tiempo.mjs';
import { MARGEN_MIN } from './constantes.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';

// La siembra de la migración 0023, más los cambios de un día que pida cada prueba.
const config = await cargarConfig(d1DePrueba(), { desde: '2026-12-01', hasta: '2026-12-31' });
const AHORA = new Date('2026-11-30T12:00:00Z'); // lunes 30-nov, 7:00 en Lima
const diaEquipo = (fecha, campos) => ({ fecha, alcance: 'equipo', nutricionista_id: null, tramos: null, modalidad: null,
  cerrado: false, consultorio: null, almuerzo_abierto: false, tope_equipo_min: null, sin_tope: false, ...campos });
const diaNutri = (fecha, nutricionista_id, tramos, modalidad = 'ambas') => ({
  ...diaEquipo(fecha), alcance: 'nutri', nutricionista_id, tramos, modalidad,
});
const resumen = (fecha, { dias = [], ajustes = [], eventos = [], reservas = [], ahora = AHORA } = {}) => resumenDia({
  fecha, dia: resolverDia({ ...config, dias: [...dias, ...config.dias], ajustes: [...config.ajustes, ...ajustes] }, fecha),
  nutricionistas, eventos, reservas, ahora,
});

const hhmm = (h, m = 0) => h * 60 + m;
let n = 0;
const cita = (nutricionista_id, fecha, desde, duracion_min = 60, extra = {}) => ({
  id: extra.id ?? `r${++n}`, nutricionista_id, fecha_lima: fecha, inicio_utc: inicioUtcMin(fecha, desde),
  fin_utc: inicioUtcMin(fecha, desde + duracion_min), duracion_min, modalidad: 'video', estado: 'confirmada',
  nombre: 'Paciente de ejemplo', ...extra,
});
const conHora = (titulo, fecha, desde, hasta, extra = {}) => ({ titulo, todoElDia: false, desde: inicioUtcMin(fecha, desde),
  hasta: inicioUtcMin(fecha, hasta), propio: false, panel: false, bloquea: true, creador: null, ...extra });
const diaCompleto = (titulo, desde, hasta) => ({ titulo, todoElDia: true, desde, hasta, propio: false, panel: false,
  bloquea: true, creador: null });
const porId = (r, id) => r.nutris.find((x) => x.id === id);

// Sábado 5-dic: Jussara 150, Nico 180 y Paola 90 minutos.
const SABADO = [
  cita('jussara', '2026-12-05', hhmm(9)), cita('jussara', '2026-12-05', hhmm(10)), cita('jussara', '2026-12-05', hhmm(11), 30),
  cita('nico', '2026-12-05', hhmm(9)), cita('nico', '2026-12-05', hhmm(14)), cita('nico', '2026-12-05', hhmm(15)),
  cita('paola', '2026-12-05', hhmm(17)), cita('paola', '2026-12-05', hhmm(18), 30),
];

test('sáb 5: quedan 60 de 480 con 420 agendados, con la forma completa del resumen', () => {
  assert.deepStrictEqual(resumen('2026-12-05', { reservas: SABADO }), {
    fecha: '2026-12-05', pasado: false, cerrado: false, bloqueadoTodoElDia: false, bloqueos: [],
    quedanMin: 60, agendadoMin: 420, topeEquipoMin: 480, topeNutriMin: 300, sinTope: false,
    clinica: [540, 1140], almuerzo: [780, 840], ausentesPorCambio: [],
    nutris: [
      { id: 'nico', tramos: [[540, 1080]], modalidad: 'ambas', cambio: false, agendadoMin: 180, libresMin: 300 },
      { id: 'paola', tramos: [[600, 1140]], modalidad: 'ambas', cambio: false, agendadoMin: 90, libresMin: 390 },
      { id: 'jussara', tramos: [[540, 780]], modalidad: 'ambas', cambio: false, agendadoMin: 150, libresMin: 90 },
    ],
    fuera: [],
  });
});

test('solo cuentan las citas de esa fecha', () => {
  const r = resumen('2026-12-05', { reservas: [...SABADO, cita('nico', '2026-12-12', hhmm(9))] });
  assert.deepStrictEqual([r.agendadoMin, r.quedanMin, r.fuera], [420, 60, []]);
});

test('jue 3 sin citas: quedan 360, el tope del equipo', () => {
  const r = resumen('2026-12-03');
  assert.deepStrictEqual([r.quedanMin, r.agendadoMin, r.topeEquipoMin, r.topeNutriMin], [360, 0, 360, 240]);
  assert.deepStrictEqual(r.nutris.map((x) => [x.id, x.libresMin]), [['nico', 480], ['jussara', 360], ['paolo', 360]]);
});

test('apartadas y pagando cuentan como agendado, como en los topes del motor', () => {
  const reservas = ['apartada', 'pagando', 'confirmada']
    .map((estado, i) => cita('nico', '2026-12-03', hhmm(11 + i * 3), 60, { estado }));
  const r = resumen('2026-12-03', { reservas });
  assert.deepStrictEqual([r.agendadoMin, porId(r, 'nico').agendadoMin, r.quedanMin], [180, 180, 180]);
});

test('lo de cada nutri se limita a su tope y a sus minutos libres', () => {
  // Solo Nico (le quedan 60 de su tope) y Jussara (8:00 a 9:30: 90 libres).
  const dias = [diaNutri('2026-12-03', 'paolo', [], null), diaNutri('2026-12-03', 'jussara', [[480, 570]])];
  const r = resumen('2026-12-03', { dias, reservas: [cita('nico', '2026-12-03', hhmm(11), 180)] });
  assert.equal(r.quedanMin, 60 + 90);
});

test('una nutri pasada de su tope no resta lo de las demás', () => {
  // Tope del equipo alto para que frene la suma por nutri. Nico: 360 sobre 300.
  const dias = [diaEquipo('2026-12-05', { tope_equipo_min: 2000 })];
  const reservas = [cita('nico', '2026-12-05', hhmm(9), 180), cita('nico', '2026-12-05', hhmm(14), 180)];
  const r = resumen('2026-12-05', { dias, reservas });
  assert.equal(r.quedanMin, 300 + 240); // Paola hasta su tope; Jussara sus 4 h
});

test('equipo pasado de su tope: quedan 0, nunca negativo', () => {
  const dias = [diaEquipo('2026-12-05', { tope_equipo_min: 300 })];
  assert.equal(resumen('2026-12-05', { dias, reservas: SABADO }).quedanMin, 0);
});

test('con sin tope: quedan es la suma de los libres', () => {
  const dias = [diaEquipo('2026-12-03', { sin_tope: true })];
  const r = resumen('2026-12-03', { dias, reservas: [cita('nico', '2026-12-03', hhmm(11), 330)] });
  assert.deepStrictEqual([r.sinTope, r.topeEquipoMin, r.topeNutriMin], [true, TOPE_LIBRE, TOPE_LIBRE]);
  assert.deepStrictEqual(r.nutris.map((x) => x.libresMin), [210, 360, 360]);
  assert.equal(r.quedanMin, 930);
});

test('solo presencial: los libres respetan el consultorio único; los demás se cuentan por video', () => {
  const dias = [diaNutri('2026-12-05', 'paola', [[480, 720]], 'presencial')];
  const reservas = [cita('nico', '2026-12-05', hhmm(9), 60, { modalidad: 'presencial' })];
  const r = resumen('2026-12-05', { dias, reservas });
  // Paola: 8:00 a 12:00 (el cambio abre antes) menos la presencial de Nico.
  assert.deepStrictEqual([porId(r, 'paola').libresMin, porId(r, 'paola').cambio], [180, true]);
  // Jussara ('ambas') no pierde nada por esa presencial.
  assert.equal(porId(r, 'jussara').libresMin, 240);
});

// Sábado 5 con solo estas nutris (la que no se nombra no viene).
const sabadoCon = (nutris) => ['nico', 'paola', 'jussara']
  .map((id) => (nutris[id] ? diaNutri('2026-12-05', id, [nutris[id].tramo], nutris[id].modalidad) : diaNutri('2026-12-05', id, [], null)));
const pres = (desde, hasta) => ({ tramo: [hhmm(desde), hhmm(hasta)], modalidad: 'presencial' });
const libres = (r) => r.nutris.map((x) => x.libresMin);

test('dos solo presenciales a la misma hora comparten el consultorio: quedan 240, no 480', () => {
  const r = resumen('2026-12-05', { dias: sabadoCon({ nico: pres(9, 13), paola: pres(9, 13) }) });
  assert.deepStrictEqual([r.quedanMin, libres(r)], [240, [240, 240]]);
});

test('tres solo presenciales de 9 a 11: quedan 120, no 360', () => {
  const r = resumen('2026-12-05', { dias: sabadoCon({ nico: pres(9, 11), paola: pres(9, 11), jussara: pres(9, 11) }) });
  assert.deepStrictEqual([r.quedanMin, libres(r)], [120, [120, 120, 120]]);
});

test('solo presenciales que se cruzan a medias: cuenta la unión de sus horas', () => {
  const r = resumen('2026-12-05', { dias: sabadoCon({ nico: pres(9, 11), paola: pres(10, 12) }) });
  assert.equal(r.quedanMin, 180);
});

test('una solo presencial y una que atiende por video a la misma hora suman las dos', () => {
  for (const modalidad of ['ambas', 'video']) {
    const dias = sabadoCon({ nico: pres(9, 11), paola: { tramo: [hhmm(9), hhmm(11)], modalidad } });
    assert.equal(resumen('2026-12-05', { dias }).quedanMin, 240);
  }
});

test('dos solo presenciales y una por video: el consultorio una vez, más la de video', () => {
  const dias = sabadoCon({ nico: pres(9, 11), paola: pres(9, 11), jussara: { tramo: [hhmm(9), hhmm(11)], modalidad: 'video' } });
  assert.equal(resumen('2026-12-05', { dias }).quedanMin, 240);
});

test('con poco cupo, las solo presenciales aportan lo que les queda de tope, no la unión', () => {
  const dias = [...sabadoCon({ nico: pres(9, 13), paola: pres(9, 13) }), diaEquipo('2026-12-05', { tope_equipo_min: 2000 })];
  // A cada una le quedan 30 de sus 300 (citas por video a otra hora).
  const reservas = ['nico', 'paola'].map((id) => cita(id, '2026-12-05', hhmm(14), 270));
  assert.equal(resumen('2026-12-05', { dias, reservas }).quedanMin, 60);
});

test('solo video: se cuenta por video, sin recortar al consultorio', () => {
  const dias = [diaNutri('2026-12-05', 'paola', [[480, 720]], 'video')];
  assert.equal(porId(resumen('2026-12-05', { dias }), 'paola').libresMin, 240);
});

test('los eventos con hora quitan libres solo a quien nombran', () => {
  const r = resumen('2026-12-03', { eventos: [conHora('Jussara médico', '2026-12-03', hhmm(10), hhmm(12))] });
  assert.deepStrictEqual([porId(r, 'jussara').libresMin, porId(r, 'nico').libresMin, r.bloqueadoTodoElDia], [240, 480, false]);
});

test('hoy: quedan es lo que la web puede vender todavía, con el margen del motor', () => {
  const ahora = new Date('2026-12-03T22:00:00Z'); // 17:00 en Lima: desde las 18:00
  const r = resumen('2026-12-03', { ahora });
  assert.deepStrictEqual([r.pasado, r.quedanMin], [false, 240]);
  assert.deepStrictEqual(r.nutris.map((x) => x.libresMin), [120, 0, 120]);
  const web = horasLibres({ fecha: '2026-12-03', modalidad: 'video', nutricionistas, eventos: [], reservas: [], ahora,
    dia: resolverDia(config, '2026-12-03'), filtroNutricionista: 'nico', desdeDias: 0, hastaDias: 42,
    duracionMin: 30, pasoMin: 30, margenMin: MARGEN_MIN });
  assert.equal(web.length * 30, porId(r, 'nico').libresMin);
});

test('más allá de la ventana de venta también se cuenta quedan', () => {
  const ahora = new Date('2026-09-01T12:00:00Z');
  assert.equal(resumen('2026-12-03', { ahora }).quedanMin, 360);
});

test('día pasado: quedanMin null, con lo agendado y sin citas fuera', () => {
  const ahora = new Date('2026-12-10T12:00:00Z');
  const eventos = [conHora('BLOQUEO', '2026-12-05', hhmm(8), hhmm(20))];
  const r = resumen('2026-12-05', { ahora, eventos, reservas: SABADO });
  assert.deepStrictEqual([r.pasado, r.quedanMin, r.agendadoMin, r.fuera], [true, null, 420, []]);
  assert.equal(porId(r, 'nico').agendadoMin, 180);
});

test('«pasado» se decide con la fecha de Lima, no con la de UTC', () => {
  // 4-dic 02:00 UTC es todavía el 3-dic a las 21:00 en Lima.
  const r = resumen('2026-12-03', { ahora: new Date('2026-12-04T02:00:00Z') });
  assert.deepStrictEqual([r.pasado, r.quedanMin], [false, 0]);
});

test('día con «bloqueo» sin nombre 9:30–20:00: bloqueado todo el día y quedan 0', () => {
  const eventos = [conHora('bloqueo', '2026-12-08', hhmm(9, 30), hhmm(20), { creador: 'Romi' })];
  const r = resumen('2026-12-08', { eventos });
  assert.deepStrictEqual([r.bloqueadoTodoElDia, r.quedanMin, r.cerrado], [true, 0, false]);
  assert.deepStrictEqual(r.bloqueos,
    [{ titulo: 'bloqueo', todoElDia: false, desde: 570, hasta: 1200, creador: 'Romi', nutris: null }]);
});

test('no es todo el día si falta un tramo del consultorio o si el evento nombra a alguien', () => {
  const tarde = resumen('2026-12-08', { eventos: [conHora('bloqueo', '2026-12-08', hhmm(10, 30), hhmm(20))] });
  assert.deepStrictEqual([tarde.bloqueadoTodoElDia, tarde.bloqueos.length], [false, 1]);
  const corto = resumen('2026-12-08', { eventos: [conHora('bloqueo', '2026-12-08', hhmm(10), hhmm(19, 30))] });
  assert.equal(corto.bloqueadoTodoElDia, false);
  const justo = resumen('2026-12-08', { eventos: [conHora('bloqueo', '2026-12-08', hhmm(10), hhmm(20))] });
  assert.equal(justo.bloqueadoTodoElDia, true);
  const deUna = resumen('2026-12-08', { eventos: [conHora('Jussara fuera', '2026-12-08', hhmm(9), hhmm(20))] });
  assert.deepStrictEqual([deUna.bloqueadoTodoElDia, deUna.bloqueos.length], [false, 1]);
});

test('bloqueos: solo eventos con hora que ocupan ese día, en minutos de Lima y en orden', () => {
  const eventos = [
    conHora('Pago Dev Coach', '2026-12-10', hhmm(15), hhmm(16)),
    conHora('Jussara médico', '2026-12-10', hhmm(10), hhmm(11)),
    conHora('Paciente de ejemplo', '2026-12-10', hhmm(10), hhmm(11), { propio: true }),
    conHora('Cerrado (panel)', '2026-12-10', hhmm(8), hhmm(20), { panel: true }),
    conHora('recordatorio', '2026-12-10', hhmm(8), hhmm(20), { bloquea: false }),
    conHora('Nico solo virtual', '2026-12-10', hhmm(8), hhmm(20)),
    conHora('bloqueo', '2026-12-11', hhmm(9), hhmm(20)),
    conHora('bloqueo', '2026-12-09', hhmm(20), hhmm(24)), // termina a medianoche: no toca el 10
    diaCompleto('feriado largo', '2026-12-20', '2026-12-21'),
  ];
  assert.deepStrictEqual(resumen('2026-12-10', { eventos }).bloqueos, [
    { titulo: 'Jussara médico', todoElDia: false, desde: 600, hasta: 660, creador: null, nutris: ['jussara'] },
    { titulo: 'Pago Dev Coach', todoElDia: false, desde: 900, hasta: 960, creador: null, nutris: null },
  ]);
});

test('un bloqueo con hora que nombra a varias las lista en el orden del equipo', () => {
  const eventos = [conHora('capacitación yuyu y Nico', '2026-12-10', hhmm(15), hhmm(16))];
  assert.deepStrictEqual(resumen('2026-12-10', { eventos }).bloqueos.map((b) => b.nutris), [['nico', 'jussara']]);
});

test('un bloqueo de varios días se recorta a cada día', () => {
  const viaje = { ...conHora('bloqueo', '2026-12-08', hhmm(15), hhmm(20)), hasta: inicioUtcMin('2026-12-10', hhmm(12)) };
  const tramo = (fecha) => resumen(fecha, { eventos: [viaje] }).bloqueos.map((b) => [b.desde, b.hasta]);
  assert.deepStrictEqual([tramo('2026-12-08'), tramo('2026-12-09'), tramo('2026-12-10')],
    [[[900, 1440]], [[0, 1440]], [[0, 720]]]);
  assert.equal(resumen('2026-12-09', { eventos: [viaje] }).bloqueadoTodoElDia, true);
});

test('9-dic: 3 citas de Jussara fuera con motivo bloqueo', () => {
  const reservas = [10, 11, 15].map((h) => cita('jussara', '2026-12-09', hhmm(h), 60, { id: `j${h}` }));
  const eventos = [conHora('BLOQUEO', '2026-12-09', hhmm(8), hhmm(20))];
  const r = resumen('2026-12-09', { eventos, reservas });
  assert.deepStrictEqual(r.fuera, ['j10', 'j11', 'j15']
    .map((reservaId) => ({ reservaId, motivo: 'bloqueo', nutricionistaId: 'jussara' })));
  assert.deepStrictEqual([r.quedanMin, r.agendadoMin, r.bloqueadoTodoElDia], [0, 180, true]);
});

test('apartadas y pagando no cuentan como fuera: solo las confirmadas futuras', () => {
  const eventos = [conHora('BLOQUEO', '2026-12-09', hhmm(8), hhmm(20))];
  const reservas = [
    cita('jussara', '2026-12-09', hhmm(10), 60, { id: 'pasada' }),
    cita('jussara', '2026-12-09', hhmm(11), 60, { id: 'empezando' }),
    cita('jussara', '2026-12-09', hhmm(14), 60, { id: 'apartada', estado: 'apartada' }),
    cita('jussara', '2026-12-09', hhmm(15), 60, { id: 'pagando', estado: 'pagando' }),
    cita('jussara', '2026-12-09', hhmm(16), 60, { id: 'futura' }),
  ];
  const r = resumen('2026-12-09', { eventos, reservas, ahora: new Date('2026-12-09T16:00:00Z') }); // 11:00 en Lima
  assert.deepStrictEqual(r.fuera.map((f) => f.reservaId), ['futura']);
  assert.equal(r.agendadoMin, 300);
});

test('fuera por un cambio de un día; las que siguen cabiendo no salen', () => {
  const dias = [diaNutri('2026-12-05', 'paola', [[600, 960]], 'video')];
  const r = resumen('2026-12-05', { dias, reservas: SABADO });
  const deLas17 = SABADO.filter((x) => x.nutricionista_id === 'paola').map((x) => x.id);
  assert.deepStrictEqual(r.fuera, deLas17.map((reservaId) => ({ reservaId, motivo: 'cambio', nutricionistaId: 'paola' })));
});

test('«no viene» por cambio: sale en ausentesPorCambio, sin fila en nutris y con sus citas fuera', () => {
  const dias = [diaNutri('2026-12-05', 'paola', [], null), diaNutri('2026-12-05', 'nico', [], null)];
  const r = resumen('2026-12-05', { dias, reservas: SABADO });
  assert.deepStrictEqual(r.ausentesPorCambio, ['nico', 'paola']);
  assert.deepStrictEqual(r.nutris.map((x) => x.id), ['jussara']);
  assert.deepStrictEqual([...new Set(r.fuera.map((f) => `${f.nutricionistaId}:${f.motivo}`))].sort(),
    ['nico:cambio', 'paola:cambio']);
  // Lo agendado del día sigue sumando a quienes ya no vienen.
  assert.deepStrictEqual([r.agendadoMin, r.quedanMin], [420, 60]);
});

test('día cerrado desde el panel: sin consultorio ni nutris, quedan 0 y las citas fuera', () => {
  const dias = [diaEquipo('2026-12-05', { cerrado: true })];
  const eventos = [conHora('bloqueo', '2026-12-05', hhmm(8), hhmm(20))];
  const r = resumen('2026-12-05', { dias, eventos, reservas: SABADO });
  assert.deepStrictEqual([r.cerrado, r.clinica, r.nutris, r.quedanMin, r.bloqueadoTodoElDia],
    [true, null, [], 0, false]);
  assert.equal(r.fuera.length, SABADO.length);
  assert.ok(r.fuera.every((f) => f.motivo === 'cambio'));
});

test('día cerrado con una nutri abierta solo para ella: se vende lo suyo', () => {
  const dias = [diaEquipo('2026-12-05', { cerrado: true }), diaNutri('2026-12-05', 'nico', [[600, 720]])];
  const r = resumen('2026-12-05', { dias });
  assert.deepStrictEqual([r.cerrado, r.quedanMin, r.nutris.map((x) => x.id)], [true, 120, ['nico']]);
});

test('almuerzo abierto', () => {
  const dias = [diaEquipo('2026-12-05', { almuerzo_abierto: true })];
  const r = resumen('2026-12-05', { dias });
  assert.deepStrictEqual([r.almuerzo, porId(r, 'nico').libresMin], [null, 540]);
});

test('palabra clave de día completo mientras se lea: la cita queda fuera como bloqueo', () => {
  const reservas = [cita('jussara', '2026-12-05', hhmm(9), 60, { id: 'j' }), cita('nico', '2026-12-05', hhmm(9), 60, { id: 'n' })];
  const una = resumen('2026-12-05', { eventos: [diaCompleto('Jussara no viene', '2026-12-05', '2026-12-06')], reservas });
  assert.deepStrictEqual(una.fuera, [{ reservaId: 'j', motivo: 'bloqueo', nutricionistaId: 'jussara' }]);
  assert.equal(porId(una, 'jussara').libresMin, 0);
  const todas = resumen('2026-12-05', { eventos: [diaCompleto('feriado', '2026-12-05', '2026-12-06')], reservas });
  assert.deepStrictEqual(todas.fuera.map((f) => [f.reservaId, f.motivo]), [['j', 'bloqueo'], ['n', 'bloqueo']]);
  assert.equal(todas.quedanMin, 0);
});

const FERIADO = { ...diaCompleto('feriado', '2026-12-05', '2026-12-06'), creador: 'Romi' };
const entradaFeriado = { titulo: 'feriado', todoElDia: true, desde: null, hasta: null, creador: 'Romi', nutris: null };

test('«feriado» de día completo: bloqueado todo el día, no «lleno», y sin marcar cerrado', () => {
  for (const titulo of ['feriado', 'CERRADO']) {
    const r = resumen('2026-12-05', { eventos: [{ ...FERIADO, titulo }] });
    assert.deepStrictEqual([r.bloqueadoTodoElDia, r.cerrado, r.quedanMin], [true, false, 0]);
    assert.deepStrictEqual(r.bloqueos, [{ ...entradaFeriado, titulo }]);
  }
});

test('un cierre por palabra clave que nombra a alguien igual vale para todas', () => {
  const r = resumen('2026-12-05', { eventos: [diaCompleto('feriado Nico', '2026-12-05', '2026-12-06')] });
  assert.deepStrictEqual([r.bloqueadoTodoElDia, r.bloqueos.map((b) => b.nutris)], [true, [null]]);
});

test('un cambio de un día de una nutri no reabre un cierre por palabra clave', () => {
  const dias = [diaNutri('2026-12-05', 'nico', [[600, 720]])];
  const r = resumen('2026-12-05', { dias, eventos: [FERIADO] });
  assert.deepStrictEqual([r.bloqueadoTodoElDia, r.quedanMin, porId(r, 'nico').libresMin], [true, 0, 0]);
});

test('cerrado desde el panel y con «feriado»: lo explica el cierre; si se abrió para una nutri, el feriado la bloquea', () => {
  const cerrado = diaEquipo('2026-12-05', { cerrado: true });
  const solo = resumen('2026-12-05', { dias: [cerrado], eventos: [FERIADO] });
  assert.deepStrictEqual([solo.cerrado, solo.bloqueadoTodoElDia, solo.bloqueos], [true, false, [entradaFeriado]]);
  const abierto = resumen('2026-12-05', { dias: [cerrado, diaNutri('2026-12-05', 'nico', [[600, 720]])], eventos: [FERIADO] });
  assert.deepStrictEqual([abierto.cerrado, abierto.bloqueadoTodoElDia, abierto.quedanMin], [true, true, 0]);
});

test('«no viene» de día completo: sale en bloqueos con a quién saca, antes que los de hora', () => {
  const eventos = [
    conHora('Pago Dev Coach', '2026-12-05', hhmm(9), hhmm(10)),
    diaCompleto('Paola no viene', '2026-12-05', '2026-12-06'),
    diaCompleto('vacas yuyu', '2026-12-04', '2026-12-08'),
  ];
  const r = resumen('2026-12-05', { eventos });
  assert.deepStrictEqual(r.bloqueos, [
    { titulo: 'Paola no viene', todoElDia: true, desde: null, hasta: null, creador: null, nutris: ['paola'] },
    { titulo: 'vacas yuyu', todoElDia: true, desde: null, hasta: null, creador: null, nutris: ['jussara'] },
    { titulo: 'Pago Dev Coach', todoElDia: false, desde: 540, hasta: 600, creador: null, nutris: null },
  ]);
  assert.equal(r.bloqueadoTodoElDia, false);
  assert.ok(r.quedanMin > 0);
});

test('los de día completo que no sacan a nadie no salen en bloqueos', () => {
  const eventos = [
    diaCompleto('Nico viene', '2026-12-05', '2026-12-06'),
    diaCompleto('Nico solo virtual', '2026-12-05', '2026-12-06'),
    diaCompleto('cumpleaños', '2026-12-05', '2026-12-06'),
    { ...diaCompleto('Cerrado (panel)', '2026-12-05', '2026-12-06'), panel: true },
    diaCompleto('feriado', '2026-12-06', '2026-12-07'),
  ];
  const r = resumen('2026-12-05', { eventos });
  assert.deepStrictEqual([r.bloqueos, r.bloqueadoTodoElDia], [[], false]);
});

test('con las palabras clave apagadas los de día completo no cuentan ni se listan', () => {
  const ajustes = [{ id: 'a', clave: 'palabras_clave', valor: false, vale_desde: '2026-12-01' }];
  const eventos = [FERIADO, diaCompleto('Paola no viene', '2026-12-05', '2026-12-06')];
  const r = resumen('2026-12-05', { ajustes, eventos });
  assert.deepStrictEqual([r.bloqueos, r.bloqueadoTodoElDia, r.quedanMin], [[], false, 480]);
});

test('resumenDia exige el día de esa fecha', () => {
  const base = { nutricionistas, eventos: [], reservas: [], ahora: AHORA };
  assert.throws(() => resumenDia({ ...base, fecha: '2026-12-05' }), /^Error: resumenDia: falta dia$/);
  assert.throws(() => resumenDia({ ...base, fecha: '2026-12-05', dia: resolverDia(config, '2026-12-12') }),
    /^Error: resumenDia: el dia es del 2026-12-12, no del 2026-12-05$/);
});
