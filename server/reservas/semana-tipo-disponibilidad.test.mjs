import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarCambio, claveVersion } from './cambios-disponibilidad.mjs';
import {
  versionEn, ajusteEn, programadas, originalDeNutri, filaCambiada, cambiosDeSemanaNutri, tramoNuevo, otroTramo,
  opcionesAlternancia, proximasFechas, textoProximas, fechasValeDesde, originalesConsultorio, cambiosDeConsultorio,
  topesDeLista, baseDeSemana, mezclarTramos, filaNutriEditada, editarFilaNutri, rebasarNutri, mezclarUno, editarUno,
  rebasarConsultorio,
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

// Un parche sobre lo que vale hoy, como lo arma el editor.
const parche = (filas, dia, fecha, campos, p = null) => editarFilaNutri(p, originalDeNutri(filas, dia, fecha), campos);

test('cambiosDeSemanaNutri: solo los días que cambiaron, válidos para la API (Éxito 2)', () => {
  const vie = parche(nico(), 5, HOY, { tramos: [[h(11), h(18)]] });
  assert.deepEqual(vie, { tramos: { base: [[h(11), h(20)]], valor: [[h(11), h(18)]], tocados: ['0,1'] } }, 'solo el campo tocado');
  // Tocar y volver a lo que vale no deja parche.
  assert.equal(parche(nico(), 1, HOY, { modalidad: 'ambas' }), null);
  const ediciones = new Map([[5, vie]]);
  const cambios = cambiosDeSemanaNutri({ id: 'nico', valeDesde: '2026-12-11', ediciones, filas: nico() });
  assert.deepEqual(cambios, [{ tipo: 'semana-nutri', nutricionistaId: 'nico', dia: 5, valeDesde: '2026-12-11',
    tramos: [[h(11), h(18)]], modalidad: 'video', cadaDosSemanas: null }]);
  assert.equal(validarCambio(cambios[0], NUTRIS), null);
  // «No viene» los martes, que ya no venía: nada. Los lunes, sí; sin alternancia.
  const no = cambiosDeSemanaNutri({ id: 'nico', valeDesde: HOY, filas: nico(), ediciones: new Map([
    [2, parche(nico(), 2, HOY, { tramos: [] })], [1, parche(nico(), 1, HOY, { tramos: [] })]].filter(([, p]) => p)) });
  assert.deepEqual(no.map((c) => [c.dia, c.tramos, c.cadaDosSemanas]), [[1, [], null]]);
  assert.equal(validarCambio(no[0], NUTRIS), null);
  // Otra semana de alternancia del sábado (una fecha de sábado): válida.
  const sab = cambiosDeSemanaNutri({ id: 'nico', valeDesde: HOY, filas: nico(), ediciones: new Map([[6, parche(nico(), 6, HOY, { cadaDosSemanas: '2026-12-12' })]]) });
  assert.deepEqual(sab.map((c) => [c.tramos, c.modalidad, c.cadaDosSemanas]), [[[[h(9), h(18)]], 'ambas', '2026-12-12']]);
  assert.equal(validarCambio(sab[0], NUTRIS), null);
});

// La revisión: el sábado vale «ambas, cada dos semanas»; desde el 12-dic hay uno programado
// «solo presencial, cada semana». Se toca solo «hasta» hoy y se elige el 12-dic.
const conSabProgramado = () => [...nico(), { id: 'v-nico-6', claveBase: 'semana|nutri|nico|6|2026-12-12', dia: 6, valeDesde: '2026-12-12',
  vigente: false, tramos: [[h(9), h(18)]], modalidad: 'presencial', cadaDosSemanas: null }];

test('cambiar «Vale desde» después de editar: lo no tocado sale de la versión de esa fecha', () => {
  const filas = conSabProgramado();
  const p = parche(filas, 6, HOY, { tramos: [[h(9), h(17)]] });
  const [c] = cambiosDeSemanaNutri({ id: 'nico', valeDesde: '2026-12-12', ediciones: new Map([[6, p]]), filas });
  assert.deepEqual([c.tramos, c.modalidad, c.cadaDosSemanas], [[[h(9), h(17)]], 'presencial', null], 'modalidad y alternancia de la programada');
  assert.equal(baseDeSemana([c], { porNutri: { nico: filas } })['semana|nutri|nico|6|2026-12-12'], 'v-nico-6');
  // Volver a hoy: otra vez «ambas, cada dos semanas», con el «hasta» tocado.
  const [hoy] = cambiosDeSemanaNutri({ id: 'nico', valeDesde: HOY, ediciones: new Map([[6, p]]), filas });
  assert.deepEqual([hoy.tramos, hoy.modalidad, hoy.cadaDosSemanas], [[[h(9), h(17)]], 'ambas', '2026-11-07']);
  // Solo la modalidad tocada: los tramos y la alternancia siguen a la versión de la fecha.
  const m = parche(filas, 6, HOY, { modalidad: 'video' });
  const [cm] = cambiosDeSemanaNutri({ id: 'nico', valeDesde: '2026-12-12', ediciones: new Map([[6, m]]), filas });
  assert.deepEqual([cm.tramos, cm.modalidad, cm.cadaDosSemanas], [[[h(9), h(18)]], 'video', null]);
});

test('mezclarTramos: cada hora tocada sobre la versión de la fecha; si no se puede, se descarta', () => {
  // El viernes vale 11–20; desde el 18-dic, 12–18 programado. Se toca solo «desde» (10:00) hoy.
  const p = parche(nico(), 5, HOY, { tramos: [[h(10), h(20)]] });
  assert.deepEqual(filaNutriEditada(p, originalDeNutri(nico(), 5, '2026-12-18')).fila.tramos, [[h(10), h(18)]], 'el «hasta 18:00» programado no se pierde');
  // Con un tramo de más: si la otra fecha tiene otro horario, no se puede mezclar.
  const dos = parche(nico(), 5, HOY, { tramos: [[h(11), h(13)], [h(15), h(20)]] });
  const r = filaNutriEditada(dos, originalDeNutri(nico(), 5, '2026-12-18'));
  assert.equal(r.ok, false);
  assert.deepEqual(r.fila.tramos, [[h(12), h(18)]]);
  // «No viene» sigue siendo «no viene» en cualquier fecha.
  assert.deepEqual(mezclarTramos({ base: [[h(11), h(20)]], valor: [] }, [[h(12), h(18)]]), { tramos: [], ok: true });
  // rebasarNutri descarta solo los tramos que no se pueden mezclar, y deja el resto del parche.
  const ediciones = new Map([[5, { ...dos, modalidad: 'ambas' }], [1, parche(nico(), 1, HOY, { tramos: [[h(10), h(20)]] })]]);
  const rb = rebasarNutri(ediciones, nico(), '2026-12-18');
  assert.deepEqual(rb.descartados, [5]);
  assert.deepEqual(rb.ediciones.get(5), { modalidad: 'ambas' });
  assert.deepEqual(rb.ediciones.get(1), ediciones.get(1));
});

// Ola final (T13): lo que el editor hace al cambiar «Vale desde» y volver.
test('una hora tocada no se pierde al volver a una fecha anterior, aunque coincida con la de otra fecha', () => {
  // Viernes: hoy 11–20; desde el 18-dic, 12–18. Hoy se toca «desde 12:00» (igual a la del 18).
  const o = (f) => originalDeNutri(nico(), 5, f);
  let p = editarFilaNutri(null, o(HOY), { tramos: [[h(12), h(20)]] }, { tocado: [0, 0] });
  // En el 18-dic la fila queda 12–18 y ahí se toca «hasta 17:00».
  const fila18 = filaNutriEditada(p, o('2026-12-18')).fila.tramos;
  assert.deepEqual(fila18, [[h(12), h(18)]]);
  p = editarFilaNutri(p, o('2026-12-18'), { tramos: [[h(12), h(17)]] }, { tocado: [0, 1] });
  assert.deepEqual(p.tramos.tocados, ['0,0', '0,1']);
  // De vuelta a hoy: las dos horas tocadas (12:00 y 17:00), no las 11:00 de hoy.
  assert.deepEqual(filaNutriEditada(p, o(HOY)).fila.tramos, [[h(12), h(17)]]);
  const [c] = cambiosDeSemanaNutri({ id: 'nico', valeDesde: HOY, ediciones: new Map([[5, p]]), filas: nico() });
  assert.deepEqual(c.tramos, [[h(12), h(17)]]);
});

// Miércoles con dos tramos: hoy 9–12 y 14–18; desde el 16-dic, 10–13 y 15–19.
const conDosTramos = () => [...nico(),
  { id: 's-nico-3', claveBase: 'semana|nutri|nico|3|2026-01-01', dia: 3, valeDesde: '2026-01-01', vigente: true, tramos: [[h(9), h(12)], [h(14), h(18)]], modalidad: 'ambas', cadaDosSemanas: null },
  { id: 'v-nico-3', claveBase: 'semana|nutri|nico|3|2026-12-16', dia: 3, valeDesde: '2026-12-16', vigente: false, tramos: [[h(10), h(13)], [h(15), h(19)]], modalidad: 'ambas', cadaDosSemanas: null }];

test('quitar un tramo y agregar otro en un día de dos tramos no se mezcla en otra fecha: se descarta y se dice', () => {
  const filas = conDosTramos();
  const o = (f) => originalDeNutri(filas, 3, f);
  // Quitar el de la mañana y agregar uno a la noche: siguen siendo dos.
  let p = editarFilaNutri(null, o(HOY), { tramos: [[h(14), h(18)]] }, { estructura: true });
  p = editarFilaNutri(p, o(HOY), { tramos: [[h(14), h(18)], [h(19), h(21)]] }, { estructura: true });
  assert.equal(p.tramos.estructura, true);
  assert.deepEqual(filaNutriEditada(p, o(HOY)).fila.tramos, [[h(14), h(18)], [h(19), h(21)]], 'en su fecha, lo editado');
  const r = filaNutriEditada(p, o('2026-12-16'));
  assert.equal(r.ok, false);
  assert.deepEqual(r.fila.tramos, [[h(10), h(13)], [h(15), h(19)]]);
  const rb = rebasarNutri(new Map([[3, p]]), filas, '2026-12-16');
  assert.deepEqual(rb.descartados, [3]);
  assert.equal(rb.ediciones.has(3), false);
  // Solo cambiar horas (sin quitar ni agregar) sí se mezcla.
  const horas = editarFilaNutri(null, o(HOY), { tramos: [[h(9), h(11)], [h(14), h(18)]] }, { tocado: [0, 1] });
  assert.deepEqual(filaNutriEditada(horas, o('2026-12-16')), { fila: { tramos: [[h(10), h(11)], [h(15), h(19)]], modalidad: 'ambas', cadaDosSemanas: null }, ok: true });
});

test('modalidad o «se repite» tocados en una fecha en que no viene: el parche queda y se avisa', () => {
  // Lunes: hoy 11–20; desde el 14-dic, no viene.
  const filas = [...nico(), { id: 'v-nico-1', claveBase: 'semana|nutri|nico|1|2026-12-14', dia: 1, valeDesde: '2026-12-14', vigente: false, tramos: [], modalidad: 'ambas', cadaDosSemanas: null }];
  const p = editarFilaNutri(null, originalDeNutri(filas, 1, HOY), { modalidad: 'video' });
  const sab = editarFilaNutri(null, originalDeNutri(filas, 6, HOY), { cadaDosSemanas: '2026-12-05' });
  const rb = rebasarNutri(new Map([[1, p], [6, sab]]), filas, '2026-12-14');
  assert.deepEqual(rb.sinEfecto, [1]);
  assert.deepEqual(rb.descartados, []);
  assert.deepEqual(rb.ediciones.get(1), { modalidad: 'video' });
  assert.deepEqual(cambiosDeSemanaNutri({ id: 'nico', valeDesde: '2026-12-14', ediciones: rb.ediciones, filas }).map((c) => c.dia), [6]);
  // De vuelta a hoy, vuelve a contar.
  const hoy = rebasarNutri(rb.ediciones, filas, HOY);
  assert.deepEqual(hoy.sinEfecto, []);
  assert.deepEqual(cambiosDeSemanaNutri({ id: 'nico', valeDesde: HOY, ediciones: hoy.ediciones, filas }).map((c) => [c.dia, c.modalidad]), [[1, 'video'], [6, 'ambas']]);
  // Si ella puso «no viene» (tramos tocados), no hay aviso: lo eligió.
  const no = editarFilaNutri(p, originalDeNutri(filas, 1, HOY), { tramos: [] }, { estructura: true });
  assert.deepEqual(rebasarNutri(new Map([[1, no]]), filas, '2026-12-14').sinEfecto, []);
});

test('tramoNuevo y otroTramo', () => {
  assert.deepEqual(tramoNuevo(semana().consultorio, 6, HOY), [h(9), h(19)]);
  assert.deepEqual(tramoNuevo(semana().consultorio, 0, HOY), [h(9), h(18)]);
  assert.deepEqual(otroTramo([[h(9), h(13)]]), [h(14), h(16)]);
  assert.deepEqual(otroTramo([[h(9), h(22)]]), [h(23), h(24)]);
  assert.equal(otroTramo([[h(9), h(23)]]), null, 'ya no cabe ninguno: el botón no se muestra');
  assert.deepEqual(otroTramo([]), [h(15), h(17)]);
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
  const oh = originalesConsultorio(s, HOY);
  const ed = { dias: new Map([[1, editarUno(oh.dias[1], [h(9), h(20)])], [0, editarUno(oh.dias[0], null)]].filter(([, p]) => p)),
    almuerzo: editarUno(oh.almuerzo, null), topes: { tope_equipo_semana: 420 } };
  assert.equal(ed.dias.size, 1, 'cerrar el domingo, que ya está cerrado, no deja parche');
  const cambios = cambiosDeConsultorio({ valeDesde: '2026-12-07', semana: s, ed });
  assert.deepEqual(cambios, [
    { tipo: 'semana-consultorio', dia: 1, valeDesde: '2026-12-07', tramos: [[h(9), h(20)]] },
    { tipo: 'ajuste', clave: 'almuerzo', valor: null, valeDesde: '2026-12-07' },
    { tipo: 'ajuste', clave: 'tope_equipo_semana', valor: 420, valeDesde: '2026-12-07' },
  ]);
  for (const c of cambios) assert.equal(validarCambio(c), null);
  const cierra = cambiosDeConsultorio({ valeDesde: HOY, semana: s, ed: { dias: new Map([[3, editarUno(oh.dias[3], null)]]), topes: {} } });
  assert.deepEqual(cierra, [{ tipo: 'semana-consultorio', dia: 3, valeDesde: HOY, tramos: [] }]);
  assert.equal(validarCambio(cierra[0]), null);
  assert.deepEqual(cambiosDeConsultorio({ valeDesde: HOY, semana: s, ed: { dias: new Map(), topes: {} } }), []);
});

// Lo programado del consultorio para la revisión: desde el 14-dic los lunes 11–19 y el almuerzo 12–13.
const conProgramado = () => {
  const s = semana();
  s.consultorio.push({ id: 'v-consultorio-1', claveBase: 'semana|consultorio||1|2026-12-14', dia: 1, valeDesde: '2026-12-14', vigente: false, tramos: [[h(11), h(19)]] });
  s.consultorio.push({ id: 'v-consultorio-3', claveBase: 'semana|consultorio||3|2026-12-14', dia: 3, valeDesde: '2026-12-14', vigente: false, tramos: [] });
  s.ajustes.push({ id: 'v-almuerzo', claveBase: 'ajuste|almuerzo|2026-12-14', clave: 'almuerzo', valor: [h(12), h(13)], valeDesde: '2026-12-14', vigente: false });
  return s;
};

test('consultorio y almuerzo: lo tocado sobre la versión de la fecha; lo que no se puede mezclar se descarta', () => {
  const s = conProgramado();
  const oh = originalesConsultorio(s, HOY);
  // Lunes: se toca solo «abre» (9:00) hoy; desde el 14 vale 11–19: queda 9–19, no 9–20.
  const lun = editarUno(oh.dias[1], [h(9), h(20)]);
  assert.deepEqual(mezclarUno(lun, [h(11), h(19)]), { valor: [h(9), h(19)], ok: true });
  // Almuerzo: se toca solo «hasta» (14:30); desde el 14 vale 12–13: queda 12–14:30.
  const alm = editarUno(oh.almuerzo, [h(13), h(14, 30)]);
  // Miércoles: se toca «cierra» hoy, pero desde el 14 los miércoles cierra: no se puede mezclar.
  const mie = editarUno(oh.dias[3], [h(10), h(19)]);
  assert.equal(mezclarUno(mie, null).ok, false);
  // Cerrar (o no bloquear) se mantiene en cualquier fecha.
  assert.deepEqual(mezclarUno(editarUno(oh.dias[2], null), [h(11), h(19)]), { valor: null, ok: true });
  const ed = { dias: new Map([[1, lun], [3, mie]]), almuerzo: alm, topes: {} };
  const rb = rebasarConsultorio(ed, s, '2026-12-14');
  assert.deepEqual(rb.descartados, [3]);
  const cambios = cambiosDeConsultorio({ valeDesde: '2026-12-14', semana: s, ed: { ...ed, dias: rb.dias, almuerzo: rb.almuerzo } });
  assert.deepEqual(cambios, [
    { tipo: 'semana-consultorio', dia: 1, valeDesde: '2026-12-14', tramos: [[h(9), h(19)]] },
    { tipo: 'ajuste', clave: 'almuerzo', valor: [h(12), h(14, 30)], valeDesde: '2026-12-14' },
  ]);
  // Un almuerzo bloqueado donde no lo había, y en la otra fecha hay otro: se descarta.
  const s2 = semana();
  s2.ajustes.find((a) => a.clave === 'almuerzo').valor = null;
  s2.ajustes.push({ id: 'v-a', claveBase: 'ajuste|almuerzo|2026-12-14', clave: 'almuerzo', valor: [h(12), h(13)], valeDesde: '2026-12-14', vigente: false });
  const rb2 = rebasarConsultorio({ dias: new Map(), almuerzo: editarUno(null, [h(13), h(14)]), topes: {} }, s2, '2026-12-14');
  assert.deepEqual([rb2.almuerzo, rb2.descartados], [undefined, ['almuerzo']]);
});

test('consultorio: una hora tocada no se pierde al volver a una fecha anterior, aunque coincida con la de otra fecha', () => {
  // Lunes: hoy 10–20; desde el 14-dic, 9–19 programado.
  const s = { ...semana(), consultorio: [...semana().consultorio,
    { id: 'v-consultorio-1', claveBase: 'semana|consultorio||1|2026-12-14', dia: 1, valeDesde: '2026-12-14', vigente: false, tramos: [[h(9), h(19)]] }] };
  const o = (f) => originalesConsultorio(s, f).dias[1];
  let p = editarUno(o(HOY), [h(9), h(20)], { tocado: 0 }); // hoy: abre 9:00 (igual que el 14-dic)
  assert.deepEqual(mezclarUno(p, o('2026-12-14')).valor, [h(9), h(19)]);
  p = editarUno(o('2026-12-14'), [h(9), h(18)], { antes: p, tocado: 1 }); // en el 14-dic: cierra 18:00
  assert.deepEqual(p.tocados, [0, 1]);
  assert.deepEqual(mezclarUno(p, o(HOY)).valor, [h(9), h(18)], 'las dos horas tocadas, no las 10:00 de hoy');
  const [c] = cambiosDeConsultorio({ valeDesde: HOY, semana: s, ed: { dias: new Map([[1, p]]), topes: {} } });
  assert.deepEqual(c.tramos, [[h(9), h(18)]]);
});

test('topes: solo el tocado va, con el valor elegido; los otros siguen a la versión de la fecha', () => {
  const s = semana();
  // Tocar el tope del equipo L–V (7 h); el de los sábados cambia por su cuenta el 12-dic y no se manda.
  const cambios = cambiosDeConsultorio({ valeDesde: '2026-12-14', semana: s, ed: { dias: new Map(), topes: { tope_equipo_semana: 420 } } });
  assert.deepEqual(cambios, [{ tipo: 'ajuste', clave: 'tope_equipo_semana', valor: 420, valeDesde: '2026-12-14' }]);
  // El tope elegido igual al que vale en esa fecha no se manda.
  assert.deepEqual(cambiosDeConsultorio({ valeDesde: '2026-12-14', semana: s, ed: { dias: new Map(), topes: { tope_equipo_sabado: 420 } } }), []);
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
