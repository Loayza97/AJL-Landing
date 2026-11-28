import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { horasTexto, celdaMes, semanaTexto } from './vista-disponibilidad.mjs';
import { resumenDia } from './resumen-dia.mjs';
import { resolverDia } from './config-disponibilidad.mjs';
import { cargarConfig } from './repo-disponibilidad.mjs';
import { d1DePrueba } from './d1-prueba.mjs';
import { inicioUtcMin } from './tiempo.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';

// La siembra de la migración 0023, más los cambios de un día que pida cada prueba.
const config = await cargarConfig(d1DePrueba(), { desde: '2026-12-01', hasta: '2026-12-31' });
const AHORA = new Date('2026-11-30T12:00:00Z'); // lunes 30-nov, 7:00 en Lima
const hhmm = (h, m = 0) => h * 60 + m;
const diaEquipo = (fecha, campos) => ({ fecha, alcance: 'equipo', nutricionista_id: null, tramos: null, modalidad: null,
  cerrado: false, consultorio: null, almuerzo_abierto: false, tope_equipo_min: null, sin_tope: false, ...campos });
const diaNutri = (fecha, nutricionista_id, tramos, modalidad = 'ambas') => ({
  ...diaEquipo(fecha), alcance: 'nutri', nutricionista_id, tramos, modalidad,
});
const noViene = (fecha, ids) => ids.map((id) => diaNutri(fecha, id, [], null));
let n = 0;
const cita = (nutricionista_id, fecha, desde, duracion_min = 60, extra = {}) => ({
  id: `r${++n}`, nutricionista_id, fecha_lima: fecha, inicio_utc: inicioUtcMin(fecha, desde),
  fin_utc: inicioUtcMin(fecha, desde + duracion_min), duracion_min, modalidad: 'video', estado: 'confirmada',
  nombre: 'Paciente de ejemplo', ...extra,
});
const conHora = (titulo, fecha, desde, hasta, creador = 'Romi') => ({ titulo, todoElDia: false,
  desde: inicioUtcMin(fecha, desde), hasta: inicioUtcMin(fecha, hasta), propio: false, panel: false, bloquea: true, creador });
const diaCompleto = (titulo, desde, hasta, creador = 'Romi') => ({ titulo, todoElDia: true, desde, hasta, propio: false,
  panel: false, bloquea: true, creador });
const resumen = (fecha, { dias = [], eventos = [], reservas = [], ahora = AHORA } = {}) => resumenDia({
  fecha, dia: resolverDia({ ...config, dias: [...dias, ...config.dias] }, fecha), nutricionistas, eventos, reservas, ahora,
});
const celda = (r, ocultas = []) => celdaMes(r, { ocultas, nutricionistas });

// Un resumen escrito a mano, con la forma que manda el GET del mes.
const nutri = (id, tramos, agendadoMin = 0, extra = {}) => ({ id, tramos, modalidad: 'ambas', cambio: false,
  agendadoMin, libresMin: 60, ...extra });
const base = (campos = {}) => ({
  fecha: '2026-12-05', pasado: false, cerrado: false, bloqueadoTodoElDia: false, bloqueos: [], quedanMin: 60,
  agendadoMin: 420, topeEquipoMin: 480, topeNutriMin: 300, sinTope: false, clinica: [540, 1140], almuerzo: [780, 840],
  ausentesPorCambio: [], fuera: [], base: {}, seVendeDesde: null,
  nutris: [
    nutri('nico', [[540, 1080]], 240),
    nutri('paola', [[600, 1140]], 120, { modalidad: 'video', cambio: true }),
    nutri('jussara', [[540, 780]], 60),
  ],
  ...campos,
});
const bloqueo = (desde, hasta, creador = 'Romi', extra = {}) => ({ titulo: 'bloqueo', todoElDia: false, desde, hasta,
  creador, nutris: null, ...extra });
const fuera = (nutricionistaId, motivo = 'bloqueo', k = 1) => Array.from({ length: k }, (_, i) => (
  { reservaId: `${nutricionistaId}-${motivo}-${i}`, motivo, nutricionistaId }));
const VACIA = { clase: '', cabecera: '', pie: '', lineas: [], rojo: null, nota: null };

test('horasTexto: horas con coma y sin unidad', () => {
  assert.equal(horasTexto(90), '1,5');
  assert.equal(horasTexto(60), '1');
  assert.equal(horasTexto(0), '0');
  assert.equal(horasTexto(450), '7,5');
  assert.equal(horasTexto(75), '1,25');
});

test('quedan 1 h o menos: ámbar, con una línea por nutri y el pie', () => {
  assert.deepEqual(celda(base()), {
    clase: 'aviso',
    cabecera: 'quedan 1 h',
    pie: '7 de 8 h agendadas',
    lineas: [
      { id: 'nico', nombre: 'Nico', color: '#2F6FB0', tramos: '9–18', video: false, presencial: false, cambio: false, horas: '4' },
      { id: 'paola', nombre: 'Paola', color: '#B0487A', tramos: '10–19', video: true, presencial: false, cambio: true, horas: '2' },
      { id: 'jussara', nombre: 'Jussara', color: '#3F8F5A', tramos: '9–13', video: false, presencial: false, cambio: false, horas: '1' },
    ],
    rojo: null,
    nota: null,
  });
  assert.equal(celda(base({ quedanMin: 30 })).clase, 'aviso');
  assert.equal(celda(base({ quedanMin: 30 })).cabecera, 'quedan 0,5 h');
  assert.equal(celda(base({ quedanMin: 90 })).clase, '');
  assert.equal(celda(base({ quedanMin: 90 })).cabecera, 'quedan 1,5 h');
});

test('quedan 0 sin bloqueo: lleno', () => {
  const c = celda(base({ quedanMin: 0, agendadoMin: 480 }));
  assert.equal(c.clase, 'lleno-dia');
  assert.equal(c.cabecera, 'lleno');
  assert.equal(c.pie, '8 de 8 h agendadas');
  assert.equal(c.lineas.length, 3);
  assert.equal(c.nota, null);
});

test('las nutris salen en el orden de la lista, con tramos cortos, medias horas y varios tramos', () => {
  const c = celda(base({ nutris: [
    nutri('paolo', [[570, 1050]], 0),
    nutri('nico', [[540, 660], [840, 1020]], 90),
  ] }));
  assert.deepEqual(c.lineas.map((l) => [l.id, l.tramos, l.horas]),
    [['nico', '9–11 y 14–17', '1,5'], ['paolo', '9:30–17:30', '0']]);
});

test('«solo presencial» no lleva la V y va marcada aparte', () => {
  const c = celda(base({ nutris: [nutri('nico', [[540, 1080]], 0, { modalidad: 'presencial' })] }));
  assert.equal(c.lineas[0].video, false);
  assert.equal(c.lineas[0].presencial, true);
});

test('bloqueado todo el día: rayado, con quién y qué tramo', () => {
  const r = base({ bloqueadoTodoElDia: true, quedanMin: 0, agendadoMin: 0, bloqueos: [bloqueo(570, 1200)] });
  assert.deepEqual(celda(r), { ...VACIA, clase: 'bq', cabecera: 'bloqueado', nota: 'Google Calendar · 9:30–20:00 · Romi' });
});

test('el 9-dic: bloqueado y 3 citas de Jussara dentro del bloqueo', () => {
  const r = resumen('2026-12-09', {
    eventos: [conHora('bloqueo', '2026-12-09', hhmm(8), hhmm(20), 'Alejandro')],
    reservas: [10, 11, 14].map((h) => cita('jussara', '2026-12-09', hhmm(h))),
  });
  const c = celda(r);
  assert.equal(c.clase, 'bq');
  assert.equal(c.nota, 'Google Calendar · 8:00–20:00 · Alejandro');
  assert.equal(c.rojo, '3 citas de Jussara dentro del bloqueo');
});

test('rojo: singular, varias nutris en el orden de la lista y las dos causas juntas', () => {
  assert.equal(celda(base({ fuera: fuera('jussara') })).rojo, '1 cita de Jussara dentro del bloqueo');
  assert.equal(celda(base({ fuera: [...fuera('jussara', 'bloqueo', 2), ...fuera('nico')] })).rojo,
    '3 citas de Nico y Jussara dentro del bloqueo');
  assert.equal(celda(base({ fuera: fuera('paola', 'cambio') })).rojo, '1 por reprogramar');
  assert.equal(celda(base({ fuera: fuera('paola', 'cambio', 2) })).rojo, '2 por reprogramar');
  assert.equal(celda(base({ fuera: [...fuera('paola', 'cambio'), ...fuera('jussara')] })).rojo,
    '1 cita de Jussara dentro del bloqueo · 1 por reprogramar');
});

test('con nutris ocultas no salen sus líneas, el pie lo dice y el resto sigue contando a todas', () => {
  const r = base({ fuera: fuera('paola', 'cambio') });
  const c = celda(r, ['paola']);
  assert.deepEqual(c.lineas.map((l) => l.id), ['nico', 'jussara']);
  assert.equal(c.pie, '7 de 8 h agendadas · incluye a las ocultas');
  assert.equal(c.cabecera, 'quedan 1 h');
  assert.equal(c.rojo, '1 por reprogramar');
});

test('sin tope no se escribe el tope', () => {
  const r = resumen('2026-12-05', { dias: [diaEquipo('2026-12-05', { sin_tope: true })] });
  assert.equal(r.sinTope, true);
  assert.equal(celda(r).pie, '0 h agendadas · sin tope');
});

test('sábado sin citas, con la siembra: quedan 8 h', () => {
  const c = celda(resumen('2026-12-05'));
  assert.equal(c.clase, '');
  assert.equal(c.cabecera, 'quedan 8 h');
  assert.equal(c.pie, '0 de 8 h agendadas');
});

test('domingo: cerrado, no lleno, también con un feriado de Google encima', () => {
  const cerrado = { ...VACIA, clase: 'do', cabecera: 'cerrado' };
  assert.deepEqual(celda(resumen('2026-12-06')), cerrado);
  assert.deepEqual(celda(resumen('2026-12-06', { eventos: [diaCompleto('feriado', '2026-12-06', '2026-12-07')] })), cerrado);
});

test('día cerrado desde el panel sin nadie: cerrado, y sus citas quedan por reprogramar', () => {
  const r = resumen('2026-12-24', {
    dias: [diaEquipo('2026-12-24', { cerrado: true })], reservas: [cita('nico', '2026-12-24', hhmm(11))],
  });
  assert.deepEqual(celda(r), { ...VACIA, clase: 'do', cabecera: 'cerrado', rojo: '1 por reprogramar' });
});

test('día cerrado pero abierto para una nutri: se ve como un día normal', () => {
  const r = resumen('2026-12-24', {
    dias: [diaEquipo('2026-12-24', { cerrado: true }), diaNutri('2026-12-24', 'paola', [[600, 720]])],
  });
  const c = celda(r);
  assert.equal(c.cabecera, 'quedan 2 h');
  assert.deepEqual(c.lineas.map((l) => [l.id, l.cambio]), [['paola', true]]);
});

test('feriado de Google (día completo): bloqueado, sin horas que no existen', () => {
  const r = resumen('2026-12-05', { eventos: [diaCompleto('feriado', '2026-12-05', '2026-12-06')] });
  assert.deepEqual(celda(r), { ...VACIA, clase: 'bq', cabecera: 'bloqueado', nota: 'Google Calendar · todo el día · Romi' });
});

test('todas «no viene» por el panel: bloqueado, sin culpar a Google', () => {
  const dias = noViene('2026-12-05', ['nico', 'paola', 'jussara', 'paolo']);
  const sinEventos = resumen('2026-12-05', { dias });
  assert.deepEqual(celda(sinEventos), { ...VACIA, clase: 'bq', cabecera: 'bloqueado', nota: 'Nadie viene' });
  const conReunion = resumen('2026-12-05', { dias, eventos: [conHora('reunión', '2026-12-05', hhmm(11), hhmm(12))] });
  assert.equal(celda(conReunion).nota, 'Nadie viene');
});

test('todas ausentes por palabras clave: bloqueado, con la nota del evento de día completo', () => {
  const eventos = [
    conHora('reunión', '2026-12-05', hhmm(11), hhmm(12), 'Irene'),
    diaCompleto('Nico, Paola y Jussara no viene', '2026-12-05', '2026-12-06'),
  ];
  const c = celda(resumen('2026-12-05', { eventos }));
  assert.equal(c.clase, 'bq');
  assert.equal(c.nota, 'Google Calendar · todo el día · Romi');
});

test('una ausente por palabra clave no sale en las líneas', () => {
  const r = resumen('2026-12-05', { eventos: [diaCompleto('Paola no viene', '2026-12-05', '2026-12-06')] });
  assert.ok(r.nutris.some((x) => x.id === 'paola'));
  const c = celda(r);
  assert.deepEqual(c.lineas.map((l) => l.id), ['nico', 'jussara']);
  assert.equal(c.clase, '');
  assert.equal(c.nota, null);
});

test('dos eventos con hora que juntos tapan el día: bloqueado, no lleno', () => {
  const eventos = [
    conHora('bloqueo', '2026-12-01', hhmm(10), hhmm(13), 'Irene'),
    conHora('bloqueo', '2026-12-01', hhmm(14), hhmm(20), 'Romi'),
  ];
  const r = resumen('2026-12-01', { eventos });
  assert.equal(r.bloqueadoTodoElDia, false);
  const c = celda(r);
  assert.equal(c.clase, 'bq');
  assert.equal(c.nota, 'Google Calendar · 14:00–20:00 · Romi');
});

test('eventos con el nombre de cada nutri que tapan sus horas: bloqueado', () => {
  const eventos = [
    conHora('Nico médico', '2026-12-05', hhmm(9), hhmm(18)),
    conHora('Paola médico', '2026-12-05', hhmm(10), hhmm(19)),
    conHora('Jussara médico', '2026-12-05', hhmm(9), hhmm(13)),
  ];
  assert.equal(celda(resumen('2026-12-05', { eventos })).clase, 'bq');
});

test('un bloqueo parcial y el resto agendado: lleno, no bloqueado', () => {
  const dias = noViene('2026-12-05', ['nico', 'paola']);
  const r = resumen('2026-12-05', {
    dias, eventos: [conHora('Jussara médico', '2026-12-05', hhmm(9), hhmm(12))],
    reservas: [cita('jussara', '2026-12-05', hhmm(12))],
  });
  assert.equal(r.quedanMin, 0);
  assert.equal(celda(r).clase, 'lleno-dia');
});

test('con el tope alcanzado el día está lleno aunque además haya bloqueos', () => {
  const r = base({ quedanMin: 0, agendadoMin: 480, bloqueos: [bloqueo(540, 1140)], nutris: [nutri('nico', [[540, 1080]], 480)] });
  assert.equal(celda(r).clase, 'lleno-dia');
});

test('la nota prefiere el bloqueo que explica el día: sin nombre y que cubre el consultorio', () => {
  const r = base({ bloqueadoTodoElDia: true, quedanMin: 0, bloqueos: [
    bloqueo(480, 1300, 'Irene', { nutris: ['jussara'] }),
    bloqueo(600, 660, 'Irene'),
    bloqueo(540, 1200, 'Romi'),
  ] });
  assert.equal(celda(r).nota, 'Google Calendar · 9:00–20:00 · Romi');
});

test('la nota sin horas, sin autor o con correo', () => {
  const nota = (b) => celda(base({ bloqueadoTodoElDia: true, quedanMin: 0, bloqueos: [b] })).nota;
  assert.equal(nota(bloqueo(null, null, null, { todoElDia: true })), 'Google Calendar · todo el día');
  assert.equal(nota(bloqueo(0, 1440, 'Romi')), 'Google Calendar · todo el día · Romi');
  assert.equal(nota(bloqueo(570, 1200, 'romi@ejemplo.pe')), 'Google Calendar · 9:30–20:00 · romi');
});

test('bloqueado el consultorio pero con horas que un cambio abre fuera: se dicen las horas y el bloqueo', () => {
  const r = resumen('2026-12-05', {
    dias: [diaNutri('2026-12-05', 'paola', [[480, 540]], 'video')],
    eventos: [conHora('bloqueo', '2026-12-05', hhmm(9), hhmm(19))],
  });
  assert.equal(r.bloqueadoTodoElDia, true);
  const c = celda(r);
  assert.equal(c.clase, 'aviso');
  assert.equal(c.cabecera, 'quedan 1 h');
  assert.equal(c.nota, 'Google Calendar · 9:00–19:00 · Romi');
});

test('día pasado: lo agendado, sin quedan, lleno ni ámbar', () => {
  const r = resumen('2026-12-05', {
    reservas: [cita('nico', '2026-12-05', hhmm(9))], ahora: new Date('2026-12-10T12:00:00Z'),
  });
  assert.equal(r.quedanMin, null);
  const c = celda(r);
  assert.equal(c.clase, '');
  assert.equal(c.cabecera, '');
  assert.equal(c.pie, '1 de 8 h agendadas');
  assert.equal(c.nota, null);
});

test('un domingo pasado con una cita muestra lo agendado', () => {
  const r = resumen('2026-12-06', {
    reservas: [cita('nico', '2026-12-06', hhmm(11))], ahora: new Date('2026-12-10T12:00:00Z'),
  });
  assert.equal(celda(r).pie, '1 de 6 h agendadas');
});

test('más allá de la ventana de venta: quedan y desde cuándo se vende', () => {
  const c = celda(base({ quedanMin: 360, seVendeDesde: '2027-01-04' }));
  assert.equal(c.cabecera, 'quedan 6 h');
  assert.equal(c.nota, 'se vende desde el lun 4-ene');
});

test('un día sin datos es una celda vacía', () => {
  const r = { fecha: '2025-12-29', sinDatos: true, pasado: true, base: {}, seVendeDesde: null, fuera: [] };
  assert.deepEqual(celda(r), VACIA);
});

test('día pasado bloqueado con citas: muestra lo agendado, con evento de día completo o con hora', () => {
  const ahora = new Date('2026-12-10T12:00:00Z');
  for (const evento of [
    diaCompleto('feriado', '2026-12-05', '2026-12-06'),
    conHora('bloqueo', '2026-12-05', hhmm(9), hhmm(19)),
  ]) {
    const r = resumen('2026-12-05', { eventos: [evento], reservas: [cita('nico', '2026-12-05', hhmm(9))], ahora });
    assert.equal(r.bloqueadoTodoElDia, true);
    const c = celda(r);
    assert.deepEqual([c.clase, c.cabecera, c.pie, c.nota], ['', '', '1 de 8 h agendadas', null], evento.titulo);
    assert.deepEqual(c.lineas.map((l) => [l.id, l.horas]), [['nico', '1'], ['paola', '0'], ['jussara', '0']]);
  }
});

test('día pasado bloqueado sin citas: sigue rayado', () => {
  const r = resumen('2026-12-05', {
    eventos: [diaCompleto('feriado', '2026-12-05', '2026-12-06')], ahora: new Date('2026-12-10T12:00:00Z'),
  });
  assert.equal(celda(r).clase, 'bq');
});

test('día pasado: quien tiene citas sale aunque una palabra clave diga que no venía', () => {
  const r = resumen('2026-12-05', {
    eventos: [diaCompleto('Nico y Paola no viene', '2026-12-05', '2026-12-06')],
    reservas: [cita('nico', '2026-12-05', hhmm(9))], ahora: new Date('2026-12-10T12:00:00Z'),
  });
  assert.deepEqual(celda(r).lineas.map((l) => [l.id, l.horas]), [['nico', '1'], ['jussara', '0']]);
});

test('la nota no toma un evento con hora que no toca el horario de nadie que viene', () => {
  const eventos = [
    conHora('Nico médico', '2026-12-05', hhmm(9), hhmm(18), 'Irene'),
    conHora('Paola médico', '2026-12-05', hhmm(10), hhmm(19), 'Irene'),
    conHora('Jussara médico', '2026-12-05', hhmm(9), hhmm(13), 'Irene'),
    conHora('cena', '2026-12-05', hhmm(20), hhmm(24), 'Romi'),
  ];
  assert.equal(celda(resumen('2026-12-05', { eventos })).nota, 'Google Calendar · 9:00–18:00 · Irene');
});

test('la nota no toma un evento con nombre de quien no está en las horas que tapa', () => {
  const r = base({ quedanMin: 0, agendadoMin: 0, bloqueos: [
    bloqueo(1200, 1440, 'Romi', { nutris: ['jussara'] }),
    bloqueo(480, 1200, 'Irene', { nutris: ['nico', 'paola', 'jussara'] }),
  ] });
  assert.equal(celda(r).nota, 'Google Calendar · 8:00–20:00 · Irene');
});

test('el evento que cubre el consultorio explica la nota aunque quien viene atienda fuera de él', () => {
  const dias = [diaNutri('2026-12-05', 'paola', [[480, 540]], 'video'), ...noViene('2026-12-05', ['nico', 'jussara'])];
  const eventos = [
    conHora('bloqueo', '2026-12-05', hhmm(9), hhmm(19)),
    conHora('cena', '2026-12-05', hhmm(19), hhmm(24), 'Irene'),
  ];
  const c = celda(resumen('2026-12-05', { dias, eventos }));
  assert.equal(c.cabecera, 'quedan 1 h');
  assert.equal(c.nota, 'Google Calendar · 9:00–19:00 · Romi');
  const sinNadie = celda(resumen('2026-12-05', {
    dias: noViene('2026-12-05', ['nico', 'paola', 'jussara']), eventos,
  }));
  assert.equal(sinNadie.clase, 'bq');
  assert.equal(sinNadie.nota, 'Google Calendar · 9:00–19:00 · Romi');
});

// semana.porNutri[id] tal como lo manda el GET del mes.
const version = (f, vigente = true) => ({ id: f.id, claveBase: '', dia: f.dia, valeDesde: f.vale_desde, vigente,
  tramos: f.tramos, modalidad: f.modalidad, cadaDosSemanas: f.cada_dos_semanas ?? null });
const semanaDe = (id) => config.semana.filter((s) => s.nutricionista_id === id).map((f) => version(f));

test('semanaTexto de la siembra: las cuatro nutris como en la maqueta', () => {
  assert.equal(semanaTexto(semanaDe('nico')),
    'Lun, mar y jue 11–20 · vie 11–20 solo video · mié 11–20 y sáb 9–18, cada dos semanas');
  assert.equal(semanaTexto(semanaDe('paola')), 'Lun 14–20 solo video · mié 14–19 · vie 14–20 · sáb 10–19');
  assert.equal(semanaTexto(semanaDe('jussara')), 'Lun, mar, jue y vie 10–17 · mié 9–17 · sáb 9–13');
  assert.equal(semanaTexto(semanaDe('paolo')), 'Lun, jue y vie 14–20 · mar 14–20 y sáb 10–17, cada dos semanas');
});

test('semanaTexto no depende del orden de llegada y deja fuera lo programado', () => {
  const programada = { dia: 5, valeDesde: '2026-12-11', vigente: false, tramos: [[660, 1080]], modalidad: 'video',
    cadaDosSemanas: null };
  assert.equal(semanaTexto([programada, ...semanaDe('nico').reverse()]),
    'Lun, mar y jue 11–20 · vie 11–20 solo video · mié 11–20 y sáb 9–18, cada dos semanas');
});

test('semanaTexto: domingo al final, medias horas, varios tramos, solo presencial y «no viene»', () => {
  const v = (dia, tramos, modalidad = 'ambas', cadaDosSemanas = null) => (
    { dia, valeDesde: '2026-01-01', vigente: true, tramos, modalidad, cadaDosSemanas });
  assert.equal(semanaTexto([
    v(0, [[540, 780]]), v(2, [[570, 660], [840, 1020]], 'presencial'), v(3, []),
    v(4, [[540, 660], [840, 1020]], 'ambas', '2026-12-03'), v(6, [[540, 780]], 'video', '2026-12-05'),
  ]), 'Mar 9:30–11 y 14–17 solo presencial · dom 9–13 · jue 9–11 y 14–17; sáb 9–13 solo video, cada dos semanas');
});

test('semanaTexto sin ningún día en vigor', () => {
  assert.equal(semanaTexto([]), 'Sin horario');
  assert.equal(semanaTexto(undefined), 'Sin horario');
});

test('el módulo y lo que importa sirven en el navegador: solo rutas relativas, nada de Node ni de red', () => {
  const vistos = new Set();
  const revisar = (url) => {
    if (vistos.has(url.href)) return;
    vistos.add(url.href);
    for (const [, ruta] of readFileSync(url, 'utf8').matchAll(/^(?:import|export)\b[^;]*?from\s+'([^']+)'/gm)) {
      assert.match(ruta, /^\.\.?\//, `${url.pathname} importa «${ruta}»`);
      revisar(new URL(ruta, url));
    }
  };
  revisar(new URL('./vista-disponibilidad.mjs', import.meta.url));
  const nombres = [...vistos].map((h) => h.split('/').at(-1)).sort();
  assert.deepEqual(nombres,
    ['cambios-disponibilidad.mjs', 'config-disponibilidad.mjs', 'tiempo.mjs', 'vista-disponibilidad.mjs']);
});
