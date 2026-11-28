import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  horasDeLista, versionDelDia, leToca, editorDeNutri, editorCambiado, cambiosDeNutri, cambiosDelCajon, baseDelLote,
  topeFrena, haceTexto, textoGuardar, enlaceWhatsapp, lineaCita, etiquetaSemana, fechasDelRango, cambiosDeNutrisEnElDia,
  fechasDelRangoConMotivo, rangoIncompleto, avisosGoogleDeNutri,
} from './cajon-disponibilidad.mjs';

const h = (hora, min = 0) => hora * 60 + min;
const NUTRIS = [{ id: 'nico', nombre: 'Nico' }, { id: 'paola', nombre: 'Paola' }, { id: 'jussara', nombre: 'Jussara' }, { id: 'paolo', nombre: 'Paolo' }];

// El sáb 5-dic de la siembra, como lo manda el GET del mes.
const sab5 = () => ({
  fecha: '2026-12-05', pasado: false, cerrado: false, bloqueadoTodoElDia: false, bloqueos: [],
  quedanMin: 60, agendadoMin: 420, topeEquipoMin: 480, topeNutriMin: 300, sinTope: false,
  clinica: [h(9), h(19)], almuerzo: [h(13), h(14)], ausentesPorCambio: [],
  nutris: [
    { id: 'nico', tramos: [[h(9), h(18)]], modalidad: 'ambas', cambio: false, agendadoMin: 180, libresMin: 300 },
    { id: 'paola', tramos: [[h(10), h(19)]], modalidad: 'ambas', cambio: false, agendadoMin: 90, libresMin: 270 },
    { id: 'jussara', tramos: [[h(9), h(13)]], modalidad: 'ambas', cambio: false, agendadoMin: 150, libresMin: 60 },
  ],
  fuera: [], base: {}, seVendeDesde: null,
});
const porNutri = {
  nico: [{ id: 's-nico-6', claveBase: 'semana|nutri|nico|6|2026-01-01', dia: 6, valeDesde: '2026-01-01', vigente: true, tramos: [[h(9), h(18)]], modalidad: 'ambas', cadaDosSemanas: '2026-11-07' }],
  paola: [{ id: 's-paola-6', claveBase: 'semana|nutri|paola|6|2026-01-01', dia: 6, valeDesde: '2026-01-01', vigente: true, tramos: [[h(10), h(19)]], modalidad: 'ambas', cadaDosSemanas: null },
    { id: 'v-paola-6', claveBase: 'semana|nutri|paola|6|2026-12-12', dia: 6, valeDesde: '2026-12-12', vigente: false, tramos: [[h(10), h(17)]], modalidad: 'ambas', cadaDosSemanas: null }],
  jussara: [], paolo: [{ id: 's-paolo-6', claveBase: 'semana|nutri|paolo|6|2026-01-01', dia: 6, valeDesde: '2026-01-01', vigente: true, tramos: [[h(10), h(17)]], modalidad: 'ambas', cadaDosSemanas: '2026-11-28' }],
};

test('horasDeLista: de 30 en 30, de 6:00 a 23:00, con los valores de afuera que ya tiene', () => {
  const l = horasDeLista();
  assert.equal(l[0], h(6));
  assert.equal(l.at(-1), h(23));
  assert.ok(l.every((m, i) => i === 0 || m - l[i - 1] === 30));
  assert.deepEqual(horasDeLista([h(5, 30), h(24), 17]).slice(0, 2), [h(5, 30), h(6)]);
  assert.equal(horasDeLista([h(24)]).at(-1), h(24));
  assert.ok(!horasDeLista([17]).includes(17), 'un valor que no es de 30 en 30 no entra');
});

test('versionDelDia y leToca: la versión que manda ese día y la alternancia', () => {
  assert.equal(versionDelDia(porNutri.paola, '2026-12-05').id, 's-paola-6');
  assert.equal(versionDelDia(porNutri.paola, '2026-12-12').id, 'v-paola-6');
  assert.equal(versionDelDia(porNutri.paola, '2026-12-08'), null, 'no tiene martes');
  assert.equal(leToca(porNutri.nico[0], '2026-12-05'), true);
  assert.equal(leToca(porNutri.nico[0], '2026-12-12'), false);
  assert.equal(leToca(porNutri.paola[0], '2026-12-12'), true);
  assert.equal(leToca(null, '2026-12-12'), false);
});

test('editorDeNutri: quien viene, quien no viene por un cambio y a quien se agrega', () => {
  const dia = sab5();
  const paola = editorDeNutri(dia, 'paola', porNutri.paola);
  assert.deepEqual(paola.original, { viene: true, tramos: [[h(10), h(19)]], modalidad: 'ambas' });
  assert.deepEqual(paola.ed, { viene: true, tramos: [[h(10), h(19)]], modalidad: 'ambas', para: 'solo', hasta: null, quitar: false });
  assert.equal(paola.tieneCambioDia, false);
  assert.equal(paola.version.id, 's-paola-6');
  assert.equal(editorCambiado(paola.ed, paola.original), false);

  // Paolo no viene ese sábado (alternancia): «Agregar» lo trae con su horario de los sábados.
  const paolo = editorDeNutri(dia, 'paolo', porNutri.paolo, { agregar: true });
  assert.deepEqual(paolo.original.viene, false);
  assert.deepEqual(paolo.ed.tramos, [[h(10), h(17)]]);
  assert.equal(paolo.ed.viene, true);
  assert.equal(editorCambiado(paolo.ed, paolo.original), true);

  // Jussara no tiene sábado en la semana: el horario del consultorio.
  const sinSemana = editorDeNutri({ ...dia, nutris: [] }, 'jussara', [], { agregar: true });
  assert.deepEqual(sinSemana.ed.tramos, [[h(9), h(19)]]);
  // Sin consultorio (día cerrado) ni semana: 9 a 18.
  assert.deepEqual(editorDeNutri({ ...dia, clinica: null, nutris: [] }, 'jussara', [], { agregar: true }).ed.tramos, [[h(9), h(18)]]);

  // Paola con un «no viene» de ese día: original sin venir; el editor trae su horario para volver a venir.
  const ausente = editorDeNutri({ ...dia, nutris: dia.nutris.filter((n) => n.id !== 'paola'), ausentesPorCambio: ['paola'] }, 'paola', porNutri.paola);
  assert.equal(ausente.tieneCambioDia, true);
  assert.equal(ausente.original.viene, false);
  assert.equal(ausente.ed.viene, false);
  assert.deepEqual(ausente.ed.tramos, [[h(10), h(19)]]);
  assert.equal(editorCambiado(ausente.ed, ausente.original), false);
  assert.equal(editorCambiado({ ...ausente.ed, viene: true }, ausente.original), true);

  // Con un cambio de ese día, también sale tieneCambioDia.
  const conCambio = { ...dia, nutris: dia.nutris.map((n) => (n.id === 'paola' ? { ...n, cambio: true } : n)) };
  assert.equal(editorDeNutri(conCambio, 'paola', porNutri.paola).tieneCambioDia, true);
});

test('editorCambiado: tramos, modalidad, para cuándo y volver a su horario', () => {
  const { ed, original } = editorDeNutri(sab5(), 'paola', porNutri.paola);
  assert.equal(editorCambiado({ ...ed, tramos: [[h(10), h(16)]] }, original), true);
  assert.equal(editorCambiado({ ...ed, modalidad: 'video' }, original), true);
  assert.equal(editorCambiado({ ...ed, para: 'semana' }, original), true);
  assert.equal(editorCambiado({ ...ed, quitar: true }, original), true);
  assert.equal(editorCambiado({ ...ed, viene: false }, original), true);
  // «No viene» ignora los tramos que quedaron en el editor.
  const ausente = { viene: false, tramos: [], modalidad: 'ambas' };
  assert.equal(editorCambiado({ ...ed, viene: false, tramos: [[h(8), h(9)]] }, ausente), false);
});

test('cambiosDeNutri: solo ese día, del … al …, todos los sábados y volver a su horario', () => {
  const dia = sab5();
  const e = editorDeNutri(dia, 'paola', porNutri.paola);
  const ed = { ...e.ed, tramos: [[h(10), h(16)]], modalidad: 'video' };
  assert.deepEqual(cambiosDeNutri('2026-12-05', 'paola', ed, e), [
    { tipo: 'dia-nutri', fecha: '2026-12-05', nutricionistaId: 'paola', tramos: [[h(10), h(16)]], modalidad: 'video' }]);
  assert.deepEqual(cambiosDeNutri('2026-12-05', 'paola', { ...ed, viene: false }, e), [
    { tipo: 'dia-nutri', fecha: '2026-12-05', nutricionistaId: 'paola', tramos: [], modalidad: 'video' }]);
  const rango = cambiosDeNutri('2026-12-05', 'paola', { ...ed, para: 'rango', hasta: '2026-12-07' }, e);
  assert.deepEqual(rango.map((c) => c.fecha), ['2026-12-05', '2026-12-06', '2026-12-07']);
  assert.ok(rango.every((c) => c.tipo === 'dia-nutri' && c.modalidad === 'video'));
  // Rango sin «hasta» todavía: solo ese día.
  assert.equal(cambiosDeNutri('2026-12-05', 'paola', { ...ed, para: 'rango', hasta: null }, e).length, 1);
  assert.deepEqual(cambiosDeNutri('2026-12-05', 'paola', { ...ed, para: 'semana' }, e), [
    { tipo: 'semana-nutri', nutricionistaId: 'paola', dia: 6, valeDesde: '2026-12-05', tramos: [[h(10), h(16)]], modalidad: 'video', cadaDosSemanas: null }]);
  // Nico va cada dos semanas: «Sus sábados» conserva la alternancia.
  const nico = editorDeNutri(dia, 'nico', porNutri.nico);
  assert.equal(cambiosDeNutri('2026-12-05', 'nico', { ...nico.ed, para: 'semana' }, nico)[0].cadaDosSemanas, '2026-11-07');
  // Con un cambio de ese día, «todos los sábados» lo quita primero: si no, ese día seguiría mandando el cambio.
  const conCambio = { ...e, tieneCambioDia: true };
  assert.deepEqual(cambiosDeNutri('2026-12-05', 'paola', { ...ed, para: 'semana' }, conCambio).map((c) => c.tipo), ['dia-nutri-quitar', 'semana-nutri']);
  assert.deepEqual(cambiosDeNutri('2026-12-05', 'paola', { ...ed, quitar: true }, conCambio), [
    { tipo: 'dia-nutri-quitar', fecha: '2026-12-05', nutricionistaId: 'paola' }]);
  // Tramos ordenados.
  assert.deepEqual(cambiosDeNutri('2026-12-05', 'paola', { ...ed, tramos: [[h(15), h(17)], [h(9), h(11)]] }, e)[0].tramos, [[h(9), h(11)], [h(15), h(17)]]);
});

test('cambiosDelCajon: el equipo primero, después las nutris en su orden; sin tocar nada no hay cambios', () => {
  const dia = sab5();
  const ediciones = new Map();
  assert.deepEqual(cambiosDelCajon({ fecha: dia.fecha, equipo: {}, ediciones, nutricionistas: NUTRIS }), []);
  const p = editorDeNutri(dia, 'paola', porNutri.paola);
  const n = editorDeNutri(dia, 'nico', porNutri.nico);
  ediciones.set('paola', { ...p, ed: { ...p.ed, modalidad: 'video' } });
  ediciones.set('nico', n); // abierto pero sin tocar
  const cambios = cambiosDelCajon({ fecha: dia.fecha, equipo: { almuerzoAbierto: true }, ediciones, nutricionistas: NUTRIS });
  assert.deepEqual(cambios.map((c) => c.tipo), ['dia-equipo', 'dia-nutri']);
  assert.deepEqual(cambios[0], { tipo: 'dia-equipo', fecha: '2026-12-05', almuerzoAbierto: true });
  assert.equal(cambios[1].nutricionistaId, 'paola');
});

test('baseDelLote: la base entera de cada fecha tocada y las versiones de la semana', () => {
  const basePorFecha = {
    '2026-12-05': { '2026-12-05|nutri|paola': 'f1', '2026-12-05|equipo|': 'f2' },
    '2026-12-06': {},
    '2026-12-07': { '2026-12-07|nutri|nico': 'f3' },
  };
  const cambios = [
    { tipo: 'dia-nutri', fecha: '2026-12-05', nutricionistaId: 'nico', tramos: [], modalidad: 'ambas' },
    { tipo: 'dia-nutri', fecha: '2026-12-07', nutricionistaId: 'nico', tramos: [], modalidad: 'ambas' },
    { tipo: 'semana-nutri', nutricionistaId: 'paola', dia: 6, valeDesde: '2026-12-12', tramos: [], modalidad: 'ambas', cadaDosSemanas: null },
    { tipo: 'semana-nutri', nutricionistaId: 'nico', dia: 6, valeDesde: '2026-12-05', tramos: [], modalidad: 'ambas', cadaDosSemanas: null },
  ];
  assert.deepEqual(baseDelLote(cambios, basePorFecha, porNutri), {
    '2026-12-05|nutri|paola': 'f1', '2026-12-05|equipo|': 'f2', '2026-12-07|nutri|nico': 'f3',
    'semana|nutri|paola|6|2026-12-12': 'v-paola-6', 'semana|nutri|nico|6|2026-12-05': null,
  });
  assert.throws(() => baseDelLote([{ tipo: 'dia-nutri', fecha: '2027-03-01', nutricionistaId: 'nico', tramos: [] }], basePorFecha, porNutri), /2027-03-01/);
});

test('topeFrena: el aviso ámbar cuando el tope del equipo es lo que frena', () => {
  const dia = sab5();
  // Paola: mín(300 − 90, 270) = 210 min = 3,5 h; el equipo: 480 − 420 = 60.
  assert.equal(topeFrena(dia, NUTRIS), 'El tope del equipo manda: aunque Paola tenga 3,5 h libres, la web solo puede vender 1 h más este día.');
  assert.equal(topeFrena({ ...dia, quedanMin: 0, agendadoMin: 480 }, NUTRIS), 'El tope del equipo manda: aunque Paola tenga 3,5 h libres, la web ya no puede vender más horas este día.');
  assert.equal(topeFrena({ ...dia, topeEquipoMin: 2000, quedanMin: 480 }, NUTRIS), null, 'si no frena, nada');
  assert.equal(topeFrena({ ...dia, sinTope: true }, NUTRIS), null);
  assert.equal(topeFrena({ ...dia, pasado: true, quedanMin: null }, NUTRIS), null);
});

test('haceTexto: hace N min, hace N h y la fecha', () => {
  const ahora = new Date('2026-12-01T15:00:00Z');
  assert.equal(haceTexto('2026-12-01T14:59:40Z', ahora), 'hace menos de 1 min');
  assert.equal(haceTexto('2026-12-01T14:59:00Z', ahora), 'hace 1 min');
  assert.equal(haceTexto('2026-12-01T14:15:00Z', ahora), 'hace 45 min');
  assert.equal(haceTexto('2026-12-01T12:00:00Z', ahora), 'hace 3 h');
  assert.equal(haceTexto('2026-11-28T16:00:00Z', ahora), 'el sáb 28-nov');
});

test('textoGuardar, lineaCita y enlaceWhatsapp', () => {
  assert.equal(textoGuardar(0), 'Guardar');
  assert.equal(textoGuardar(1), 'Guardar y dejar 1 cita por reprogramar');
  assert.equal(textoGuardar(3), 'Guardar y dejar 3 citas por reprogramar');
  assert.equal(lineaCita({ hora: '17:00', modalidad: 'presencial', paciente: 'Paciente de ejemplo' }), '17:00 · presencial · Paciente de ejemplo');
  assert.equal(lineaCita({ hora: '9:00', modalidad: 'video', paciente: null }), '9:00 · video · Sin nombre');
  assert.equal(enlaceWhatsapp('+51 900-000-000'), 'https://wa.me/51900000000');
  assert.equal(enlaceWhatsapp('javascript:alert(1)'), 'https://wa.me/1');
  assert.equal(enlaceWhatsapp(''), null);
  assert.equal(enlaceWhatsapp(null), null);
  assert.equal(enlaceWhatsapp('abc'), null);
});

test('etiquetaSemana: «Todos los sábados» o «Sus sábados desde el sáb 5» para quien alterna', () => {
  assert.equal(etiquetaSemana('2026-12-05', null), 'Todos los sábados');
  assert.equal(etiquetaSemana('2026-12-05', porNutri.paola[0]), 'Todos los sábados');
  assert.equal(etiquetaSemana('2026-12-05', porNutri.nico[0]), 'Sus sábados desde el sáb 5');
  assert.equal(etiquetaSemana('2026-12-07', null), 'Todos los lunes');
});

test('fechasDelRango: las fechas después de la del cajón que trae el mes, sin pasadas ni sin datos', () => {
  const dias = ['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07'].map((fecha) => ({ fecha, pasado: false }));
  dias.push({ fecha: '2026-12-08', sinDatos: true });
  assert.deepEqual(fechasDelRango('2026-12-05', dias), ['2026-12-06', '2026-12-07']);
});

test('cambiosDeNutrisEnElDia: lo que el cierre anula, con su detalle', () => {
  const dia = sab5();
  dia.nutris[1] = { ...dia.nutris[1], tramos: [[h(10), h(16)]], modalidad: 'video', cambio: true };
  dia.ausentesPorCambio = ['paolo'];
  assert.deepEqual(cambiosDeNutrisEnElDia(dia, NUTRIS), ['Paola: 10–16, solo video', 'Paolo: no viene']);
  assert.deepEqual(cambiosDeNutrisEnElDia(sab5(), NUTRIS), []);
});

test('fechasDelRangoConMotivo: «Viene» marca solo los días en que le toca por su semana y el consultorio abre', () => {
  const dia = (fecha, o = {}) => ({ fecha, pasado: false, cerrado: false, clinica: [540, 1140], ...o });
  const dias = [dia('2026-12-05'), dia('2026-12-06', { clinica: null }), dia('2026-12-07'), dia('2026-12-12'), dia('2026-12-19'), dia('2026-12-26', { cerrado: true, clinica: null })];
  const porNutriNico = [...porNutri.nico, { id: 's-nico-1', dia: 1, valeDesde: '2026-01-01', tramos: [[660, 1200]], modalidad: 'ambas', cadaDosSemanas: null }];
  assert.deepEqual(fechasDelRangoConMotivo({ fecha: '2026-12-05', hasta: '2026-12-26', dias, porNutri: porNutriNico }), [
    { fecha: '2026-12-06', porDefecto: false, motivo: 'consultorio cerrado' },
    { fecha: '2026-12-07', porDefecto: true, motivo: null },
    { fecha: '2026-12-12', porDefecto: false, motivo: 'no le toca (va cada dos semanas)' },
    { fecha: '2026-12-19', porDefecto: true, motivo: null },
    { fecha: '2026-12-26', porDefecto: false, motivo: 'día cerrado' },
  ]);
  // Sin horario ese día de la semana.
  assert.equal(fechasDelRangoConMotivo({ fecha: '2026-12-05', hasta: '2026-12-07', dias, porNutri: [] }).find((x) => x.fecha === '2026-12-07').motivo, 'no viene los lunes');
  assert.deepEqual(fechasDelRangoConMotivo({ fecha: '2026-12-05', hasta: null, dias, porNutri: [] }), []);
});

test('cambiosDeNutri: un rango con «Viene» manda solo los días elegidos; con «No viene», todos', () => {
  const e = editorDeNutri(sab5(), 'paola', porNutri.paola);
  const ed = { ...e.ed, para: 'rango', hasta: '2026-12-08', elegidas: ['2026-12-07'] };
  assert.deepEqual(cambiosDeNutri('2026-12-05', 'paola', ed, e).map((c) => c.fecha), ['2026-12-05', '2026-12-07']);
  assert.deepEqual(cambiosDeNutri('2026-12-05', 'paola', { ...ed, viene: false }, e).map((c) => c.fecha), ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08']);
  // Una elegida fuera del rango (se acortó «hasta») no entra.
  assert.deepEqual(cambiosDeNutri('2026-12-05', 'paola', { ...ed, hasta: '2026-12-06' }, e).map((c) => c.fecha), ['2026-12-05']);
});

test('rangoIncompleto: «Del … al…» sin último día no se puede guardar', () => {
  const e = editorDeNutri(sab5(), 'paola', porNutri.paola);
  const m = new Map([['paola', { ...e, ed: { ...e.ed, para: 'rango', hasta: null } }]]);
  assert.equal(rangoIncompleto(m, NUTRIS), 'Elige el último día del rango de Paola.');
  assert.equal(rangoIncompleto(new Map([['paola', { ...e, ed: { ...e.ed, para: 'rango', hasta: '2026-12-07' } }]]), NUTRIS), null);
  assert.equal(rangoIncompleto(new Map([['paola', e]]), NUTRIS), null);
});

test('avisosGoogleDeNutri: lo que las palabras clave de Google dicen de ella ese día (dia.bloqueos)', () => {
  const dia = { ...sab5(), bloqueos: [
    { titulo: 'Paola no viene', todoElDia: true, desde: null, hasta: null, creador: 'Irene', nutris: ['paola'] },
    { titulo: 'bloqueo', todoElDia: false, desde: 570, hasta: 1200, creador: 'romi', nutris: null }] };
  assert.deepEqual(avisosGoogleDeNutri(dia, 'paola'), ['Google Calendar la saca este día («Paola no viene»): mientras siga en el calendario, la web no la ofrece aunque guardes.']);
  assert.deepEqual(avisosGoogleDeNutri(dia, 'nico'), []);
  const cierre = { ...sab5(), bloqueos: [{ titulo: 'Feriado', todoElDia: true, desde: null, hasta: null, creador: null, nutris: null }] };
  assert.deepEqual(avisosGoogleDeNutri(cierre, 'nico'), ['Google Calendar cierra este día («Feriado»): mientras siga en el calendario, la web no ofrece horas aunque guardes.']);
});
