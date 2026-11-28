import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarCambio, claveVersion } from './cambios-disponibilidad.mjs';
import {
  versionEn, ajusteEn, programadas, originalDeNutri, filaCambiada, cambiosDeSemanaNutri, tramoNuevo, otroTramo,
  opcionesAlternancia, proximasFechas, textoProximas, fechasValeDesde, originalesConsultorio, cambiosDeConsultorio,
  topesDeLista, baseDeSemana,
} from './semana-tipo-disponibilidad.mjs';

const h = (hora, min = 0) => hora * 60 + min;
const HOY = '2026-11-28'; // sábado
const NUTRIS = [{ id: 'nico', nombre: 'Nico' }];

// La semana de Nico como la manda el GET del mes: lo vigente y un cambio programado del viernes.
const nico = () => [
  { id: 's-nico-1', claveBase: 'semana|nutri|nico|1|2026-01-01', dia: 1, valeDesde: '2026-01-01', vigente: true, tramos: [[h(11), h(20)]], modalidad: 'ambas', cadaDosSemanas: null },
  { id: 's-nico-5', claveBase: 'semana|nutri|nico|5|2026-01-01', dia: 5, valeDesde: '2026-01-01', vigente: true, tramos: [[h(11), h(20)]], modalidad: 'video', cadaDosSemanas: null },
  { id: 'v-nico-5', claveBase: 'semana|nutri|nico|5|2026-12-18', dia: 5, valeDesde: '2026-12-18', vigente: false, tramos: [[h(12), h(18)]], modalidad: 'video', cadaDosSemanas: null },
  { id: 's-nico-6', claveBase: 'semana|nutri|nico|6|2026-01-01', dia: 6, valeDesde: '2026-01-01', vigente: true, tramos: [[h(9), h(18)]], modalidad: 'ambas', cadaDosSemanas: '2026-11-07' },
];
const semana = () => ({
  consultorio: [
    ...[1, 2, 3, 4, 5].map((dia) => ({ id: `s-consultorio-${dia}`, claveBase: `semana|consultorio||${dia}|2026-01-01`, dia, valeDesde: '2026-01-01', vigente: true, tramos: [[h(10), h(20)]] })),
    { id: 's-consultorio-6', claveBase: 'semana|consultorio||6|2026-01-01', dia: 6, valeDesde: '2026-01-01', vigente: true, tramos: [[h(9), h(19)]] },
    { id: 's-consultorio-0', claveBase: 'semana|consultorio||0|2026-01-01', dia: 0, valeDesde: '2026-01-01', vigente: true, tramos: [] },
  ],
  ajustes: [
    { id: 's-tope_equipo_semana', claveBase: 'ajuste|tope_equipo_semana|2026-01-01', clave: 'tope_equipo_semana', valor: 360, valeDesde: '2026-01-01', vigente: true },
    { id: 's-tope_equipo_sabado', claveBase: 'ajuste|tope_equipo_sabado|2026-01-01', clave: 'tope_equipo_sabado', valor: 480, valeDesde: '2026-01-01', vigente: true },
    { id: 'v-tope_equipo_sabado', claveBase: 'ajuste|tope_equipo_sabado|2026-12-12', clave: 'tope_equipo_sabado', valor: 420, valeDesde: '2026-12-12', vigente: false },
    { id: 's-tope_nutri_semana', claveBase: 'ajuste|tope_nutri_semana|2026-01-01', clave: 'tope_nutri_semana', valor: 240, valeDesde: '2026-01-01', vigente: true },
    { id: 's-tope_nutri_sabado', claveBase: 'ajuste|tope_nutri_sabado|2026-01-01', clave: 'tope_nutri_sabado', valor: 300, valeDesde: '2026-01-01', vigente: true },
    { id: 's-almuerzo', claveBase: 'ajuste|almuerzo|2026-01-01', clave: 'almuerzo', valor: [h(13), h(14)], valeDesde: '2026-01-01', vigente: true },
  ],
  porNutri: { nico: nico() },
});

test('versionEn, ajusteEn y programadas: la versión que manda en una fecha y las que ya vienen', () => {
  assert.equal(versionEn(nico(), 5, '2026-12-11').id, 's-nico-5');
  assert.equal(versionEn(nico(), 5, '2026-12-18').id, 'v-nico-5');
  assert.equal(versionEn(nico(), 2, '2026-12-18'), null);
  assert.equal(ajusteEn(semana().ajustes, 'tope_equipo_sabado', '2026-12-11').valor, 480);
  assert.equal(ajusteEn(semana().ajustes, 'tope_equipo_sabado', '2026-12-12').valor, 420);
  assert.deepEqual(programadas(nico(), 5, HOY).map((v) => v.id), ['v-nico-5']);
  assert.deepEqual(programadas(nico(), 1, HOY), []);
});

test('originalDeNutri y filaCambiada: lo que vale desde esa fecha y si la fila dice otra cosa', () => {
  const vie = originalDeNutri(nico(), 5, '2026-12-11');
  assert.deepEqual(vie, { tramos: [[h(11), h(20)]], modalidad: 'video', cadaDosSemanas: null });
  assert.deepEqual(originalDeNutri(nico(), 2, '2026-12-11'), { tramos: [], modalidad: 'ambas', cadaDosSemanas: null });
  assert.equal(originalDeNutri(nico(), 6, '2026-12-11').cadaDosSemanas, '2026-11-07');
  assert.equal(filaCambiada(undefined, vie), false);
  assert.equal(filaCambiada({ ...vie }, vie), false);
  assert.equal(filaCambiada({ ...vie, tramos: [[h(11), h(18)]] }, vie), true);
  assert.equal(filaCambiada({ ...vie, modalidad: 'ambas' }, vie), true);
  assert.equal(filaCambiada({ ...vie, cadaDosSemanas: '2026-12-11' }, vie), true);
  // Dos tramos en otro orden son lo mismo; «no viene» con otra modalidad sigue siendo «no viene».
  const dos = { tramos: [[h(9), h(11)], [h(15), h(18)]], modalidad: 'ambas', cadaDosSemanas: null };
  assert.equal(filaCambiada({ ...dos, tramos: [[h(15), h(18)], [h(9), h(11)]] }, dos), false);
  assert.equal(filaCambiada({ tramos: [], modalidad: 'video', cadaDosSemanas: null }, { tramos: [], modalidad: 'ambas', cadaDosSemanas: null }), false);
});

test('cambiosDeSemanaNutri: solo los días que cambiaron, válidos para la API (Éxito 2)', () => {
  const ediciones = new Map([
    [5, { tramos: [[h(11), h(18)]], modalidad: 'video', cadaDosSemanas: null }],
    [1, { tramos: [[h(11), h(20)]], modalidad: 'ambas', cadaDosSemanas: null }], // tocado pero igual: no va
  ]);
  const cambios = cambiosDeSemanaNutri({ id: 'nico', valeDesde: '2026-12-11', ediciones, filas: nico() });
  assert.deepEqual(cambios, [{ tipo: 'semana-nutri', nutricionistaId: 'nico', dia: 5, valeDesde: '2026-12-11',
    tramos: [[h(11), h(18)]], modalidad: 'video', cadaDosSemanas: null }]);
  assert.equal(validarCambio(cambios[0], NUTRIS), null);
  // Lo mismo desde el 18: el original es la versión programada (12–18), así que también cambia.
  assert.equal(cambiosDeSemanaNutri({ id: 'nico', valeDesde: '2026-12-18', ediciones, filas: nico() }).length, 1);
  // «No viene» los martes, que ya no venía: nada. Los lunes, sí; sin alternancia.
  const no = cambiosDeSemanaNutri({ id: 'nico', valeDesde: HOY, filas: nico(), ediciones: new Map([
    [2, { tramos: [], modalidad: 'ambas', cadaDosSemanas: null }], [1, { tramos: [], modalidad: 'ambas', cadaDosSemanas: '2026-11-30' }]]) });
  assert.deepEqual(no.map((c) => [c.dia, c.tramos, c.cadaDosSemanas]), [[1, [], null]]);
  assert.equal(validarCambio(no[0], NUTRIS), null);
  // La alternancia del sábado se conserva y es válida; cambiarla a otra fecha de sábado también.
  const sab = cambiosDeSemanaNutri({ id: 'nico', valeDesde: HOY, filas: nico(), ediciones: new Map([
    [6, { tramos: [[h(9), h(18)]], modalidad: 'ambas', cadaDosSemanas: '2026-12-12' }]]) });
  assert.equal(sab[0].cadaDosSemanas, '2026-12-12');
  assert.equal(validarCambio(sab[0], NUTRIS), null);
});

test('tramoNuevo y otroTramo', () => {
  assert.deepEqual(tramoNuevo(semana().consultorio, 6, HOY), [h(9), h(19)]);
  assert.deepEqual(tramoNuevo(semana().consultorio, 0, HOY), [h(9), h(18)]);
  assert.deepEqual(otroTramo([[h(9), h(13)]]), [h(14), h(16)]);
  assert.deepEqual(otroTramo([[h(9), h(23)]]), [h(23), h(24)]);
});

test('opcionesAlternancia: cada semana, la que tiene y la otra semana; todas ese día de la semana', () => {
  const sab = opcionesAlternancia({ dia: 6, actual: '2026-11-07', desde: '2026-12-11' });
  assert.deepEqual(sab.map((o) => o.valor), ['cada', '2026-11-07', '2026-12-12']);
  assert.deepEqual(sab.map((o) => o.texto), ['Cada semana', 'Cada dos semanas, desde el sáb 7-nov', 'Cada dos semanas, desde el sáb 12-dic']);
  const vie = opcionesAlternancia({ dia: 5, desde: '2026-12-11' });
  assert.deepEqual(vie.map((o) => o.valor), ['cada', '2026-12-11', '2026-12-18']);
  for (const o of [...sab, ...vie].filter((x) => x.valor !== 'cada')) {
    const c = { tipo: 'semana-nutri', nutricionistaId: 'nico', dia: o.valor === '2026-11-07' || o.valor === '2026-12-12' ? 6 : 5,
      valeDesde: '2026-12-11', tramos: [[h(9), h(18)]], modalidad: 'ambas', cadaDosSemanas: o.valor };
    assert.equal(validarCambio(c, NUTRIS), null, o.texto);
  }
});

test('proximasFechas y textoProximas: las dos próximas fechas en que le toca', () => {
  assert.deepEqual(proximasFechas({ dia: 6, cadaDosSemanas: '2026-11-07', desde: HOY }), ['2026-12-05', '2026-12-19']);
  assert.deepEqual(proximasFechas({ dia: 6, cadaDosSemanas: '2026-11-07', desde: '2026-12-06' }), ['2026-12-19', '2027-01-02']);
  assert.deepEqual(proximasFechas({ dia: 3, cadaDosSemanas: '2026-10-28', desde: HOY }), ['2026-12-09', '2026-12-23']);
  assert.deepEqual(proximasFechas({ dia: 5, desde: '2026-12-11' }), ['2026-12-11', '2026-12-18']);
  assert.equal(textoProximas(['2026-12-09', '2026-12-23']), 'próximas: 9 y 23-dic');
  assert.equal(textoProximas(['2026-12-19', '2027-01-02']), 'próximas: 19-dic y 2-ene');
});

test('fechasValeDesde: desde hoy, nunca antes, con lo programado más adelante', () => {
  const f = fechasValeDesde(HOY, { dias: 10, extra: ['2027-03-01', '2026-11-01', null] });
  assert.equal(f[0], HOY);
  assert.equal(f.length, 11);
  assert.equal(f.at(-1), '2027-03-01');
  assert.ok(!f.includes('2026-11-01'));
});

test('originalesConsultorio y cambiosDeConsultorio: días, almuerzo y topes que cambiaron', () => {
  const s = semana();
  const o = originalesConsultorio(s, '2026-12-12');
  assert.deepEqual(o.dias[1], [h(10), h(20)]);
  assert.equal(o.dias[0], null);
  assert.deepEqual(o.almuerzo, [h(13), h(14)]);
  assert.equal(o.topes.tope_equipo_sabado, 420);
  const ed = { dias: new Map([[1, [h(9), h(20)]], [2, [h(10), h(20)]], [0, null]]), almuerzo: null, topes: { tope_equipo_semana: 420, tope_nutri_semana: 240 } };
  const cambios = cambiosDeConsultorio({ valeDesde: '2026-12-07', semana: s, ed });
  assert.deepEqual(cambios, [
    { tipo: 'semana-consultorio', dia: 1, valeDesde: '2026-12-07', tramos: [[h(9), h(20)]] },
    { tipo: 'ajuste', clave: 'almuerzo', valor: null, valeDesde: '2026-12-07' },
    { tipo: 'ajuste', clave: 'tope_equipo_semana', valor: 420, valeDesde: '2026-12-07' },
  ]);
  for (const c of cambios) assert.equal(validarCambio(c), null);
  // Cerrar un día abierto: un tramo vacío (la API no acepta más de un tramo por día).
  const cierra = cambiosDeConsultorio({ valeDesde: HOY, semana: s, ed: { dias: new Map([[3, null]]), topes: {} } });
  assert.deepEqual(cierra, [{ tipo: 'semana-consultorio', dia: 3, valeDesde: HOY, tramos: [] }]);
  assert.equal(validarCambio(cierra[0]), null);
  // Sin tocar nada, ningún cambio.
  assert.deepEqual(cambiosDeConsultorio({ valeDesde: HOY, semana: s, ed: { dias: new Map(), topes: {} } }), []);
});

test('topesDeLista: de 0,5 a 12 h, con el valor que tiene aunque no esté', () => {
  const l = topesDeLista(480);
  assert.equal(l[0], 30);
  assert.equal(l.at(-1), 720);
  assert.equal(l.length, 24);
  assert.ok(topesDeLista(750).includes(750));
  assert.ok(topesDeLista(0).includes(0));
});

test('baseDeSemana: la id de la versión con la misma clave, o null si es nueva', () => {
  const s = semana();
  const cambios = [
    { tipo: 'semana-nutri', nutricionistaId: 'nico', dia: 5, valeDesde: '2026-12-18', tramos: [[h(11), h(18)]], modalidad: 'video', cadaDosSemanas: null },
    { tipo: 'semana-nutri', nutricionistaId: 'nico', dia: 5, valeDesde: '2026-12-11', tramos: [[h(11), h(18)]], modalidad: 'video', cadaDosSemanas: null },
    { tipo: 'semana-consultorio', dia: 1, valeDesde: '2026-01-01', tramos: [] },
    { tipo: 'ajuste', clave: 'tope_equipo_sabado', valor: 360, valeDesde: '2026-12-12' },
    { tipo: 'ajuste', clave: 'almuerzo', valor: null, valeDesde: '2026-12-07' },
  ];
  assert.deepEqual(baseDeSemana(cambios, s), {
    [claveVersion(cambios[0])]: 'v-nico-5',
    [claveVersion(cambios[1])]: null,
    'semana|consultorio||1|2026-01-01': 's-consultorio-1',
    'ajuste|tope_equipo_sabado|2026-12-12': 'v-tope_equipo_sabado',
    'ajuste|almuerzo|2026-12-07': null,
  });
});
