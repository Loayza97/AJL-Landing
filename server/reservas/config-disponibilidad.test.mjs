import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolverDia, TOPE_LIBRE } from './config-disponibilidad.mjs';

// Filas como las entrega cargarConfig: columnas de D1, JSON decodificado y
// booleanos. Fechas de referencia: 2026-12-05 es sábado y el 07 es lunes.
const nutri = (id, dia, tramos, otros = {}) => ({
  id: `s-${id}-${dia}-${otros.vale_desde ?? '2026-01-01'}`, alcance: 'nutri', nutricionista_id: id, dia, tramos,
  modalidad: 'ambas', cada_dos_semanas: null, vale_desde: '2026-01-01', ...otros,
});
const clinica = (dia, tramos, otros = {}) => nutri(null, dia, tramos,
  { alcance: 'consultorio', modalidad: null, ...otros });
const ajuste = (clave, valor, vale_desde = '2026-01-01') => ({ id: `s-${clave}-${vale_desde}`, clave, valor, vale_desde });
const diaEquipo = (fecha, otros = {}) => ({
  id: `d-equipo-${fecha}`, fecha, alcance: 'equipo', nutricionista_id: null, tramos: null, modalidad: null,
  cerrado: false, consultorio: null, almuerzo_abierto: false, tope_equipo_min: null, sin_tope: false, ...otros,
});
const diaNutri = (fecha, id, tramos, modalidad = 'ambas') => diaEquipo(fecha,
  { id: `d-${id}-${fecha}`, alcance: 'nutri', nutricionista_id: id, tramos, modalidad });

const AJUSTES = [
  ajuste('tope_equipo_semana', 360), ajuste('tope_equipo_sabado', 480),
  ajuste('tope_nutri_semana', 240), ajuste('tope_nutri_sabado', 300),
  ajuste('almuerzo', [780, 840]), ajuste('palabras_clave', true),
];
const SEMANA = [
  clinica(0, []), clinica(1, [[600, 1200]]), clinica(3, [[540, 1200]]), clinica(4, [[600, 1200]]),
  clinica(5, [[600, 1200]]), clinica(6, [[540, 1140]]),
  nutri('nico', 1, [[660, 1200]]),
  nutri('nico', 3, [[660, 1200]], { cada_dos_semanas: '2026-10-28' }),
  nutri('nico', 4, [[660, 1200]]),
  nutri('nico', 5, [[660, 1200]], { modalidad: 'video' }),
  nutri('nico', 6, [[540, 1080]], { cada_dos_semanas: '2026-11-07' }),
  nutri('paola', 6, [[600, 1140]]),
  nutri('jussara', 6, [[540, 780]]),
  nutri('paolo', 6, [[600, 1020]], { cada_dos_semanas: '2026-10-17' }),
];
const config = ({ semana = [], ajustes = [], dias = [] } = {}) => ({
  semana: [...semana, ...SEMANA], ajustes: [...ajustes, ...AJUSTES], dias,
});

test('un sábado sin cambios: la forma completa del día', () => {
  assert.deepStrictEqual(resolverDia(config(), '2026-12-05'), {
    fecha: '2026-12-05', cerrado: false, clinica: [540, 1140], almuerzo: [780, 840],
    topeEquipoMin: 480, topeNutriMin: 300, sinTope: false, palabrasClave: true, ausentesPorCambio: [],
    nutris: {
      nico: { tramos: [[540, 1080]], modalidad: 'ambas', cambio: false },
      paola: { tramos: [[600, 1140]], modalidad: 'ambas', cambio: false },
      jussara: { tramos: [[540, 780]], modalidad: 'ambas', cambio: false },
    },
  });
});

test('de lunes a viernes valen los topes de semana', () => {
  const dia = resolverDia(config(), '2026-12-07');
  assert.deepStrictEqual([dia.topeEquipoMin, dia.topeNutriMin], [360, 240]);
});

test('semana tipo: Nico miércoles alterno', () => {
  assert.deepStrictEqual(resolverDia(config(), '2026-12-09').nutris.nico.tramos, [[660, 1200]]);
  assert.equal('nico' in resolverDia(config(), '2026-12-02').nutris, false);
});

test('la alternancia también vale antes de la fecha de referencia', () => {
  assert.equal('nico' in resolverDia(config(), '2026-10-14').nutris, true);
  assert.equal('nico' in resolverDia(config(), '2026-10-21').nutris, false);
});

test('vale desde gana por fecha, no por orden de guardado', () => {
  const c = config({
    semana: [
      nutri('nico', 5, [[660, 1080]], { vale_desde: '2026-12-11', modalidad: 'video' }),
      nutri('nico', 1, [[720, 1140]], { vale_desde: '2026-12-07' }),
    ],
  });
  assert.deepStrictEqual(resolverDia(c, '2026-12-10').nutris.nico.tramos, [[660, 1200]]);
  assert.deepStrictEqual(resolverDia(c, '2026-12-11').nutris.nico.tramos, [[660, 1080]]);
  assert.deepStrictEqual(resolverDia(c, '2026-12-14').nutris.nico.tramos, [[720, 1140]]);
});

test('entre dos versiones del mismo día manda la más reciente, vengan en el orden que vengan', () => {
  const versiones = [
    nutri('nico', 5, [[660, 1080]], { vale_desde: '2026-12-18' }),
    nutri('nico', 5, [[600, 900]], { vale_desde: '2026-12-11' }),
  ];
  for (const semana of [versiones, [...versiones].reverse()]) {
    const c = config({ semana });
    assert.deepStrictEqual(resolverDia(c, '2026-12-11').nutris.nico.tramos, [[600, 900]]);
    assert.deepStrictEqual(resolverDia(c, '2026-12-18').nutris.nico.tramos, [[660, 1080]]);
  }
});

test('vale desde aplica ese mismo día', () => {
  const c = config({ semana: [nutri('nico', 5, [[660, 1080]], { vale_desde: '2026-12-11' })] });
  assert.deepStrictEqual(resolverDia(c, '2026-12-11').nutris.nico.tramos, [[660, 1080]]);
  assert.deepStrictEqual(resolverDia(c, '2026-12-10').nutris.nico.tramos, [[660, 1200]]);
});

test('el consultorio y los ajustes también van por vale desde', () => {
  const c = config({
    semana: [clinica(6, [[600, 900]], { vale_desde: '2026-12-12' })],
    ajustes: [
      ajuste('tope_equipo_sabado', 420, '2026-12-12'), ajuste('tope_nutri_sabado', 240, '2026-12-12'),
      ajuste('almuerzo', [720, 780], '2026-12-12'), ajuste('palabras_clave', false, '2026-12-12'),
    ],
  });
  const resumen = (d) => [d.clinica, d.topeEquipoMin, d.topeNutriMin, d.almuerzo, d.palabrasClave];
  assert.deepStrictEqual(resumen(resolverDia(c, '2026-12-05')), [[540, 1140], 480, 300, [780, 840], true]);
  assert.deepStrictEqual(resumen(resolverDia(c, '2026-12-12')), [[600, 900], 420, 240, [720, 780], false]);
});

test('una semana tipo sin tramos: ese día no viene', () => {
  const c = config({ semana: [nutri('paola', 6, [], { vale_desde: '2026-12-01' })] });
  assert.equal('paola' in resolverDia(c, '2026-12-05').nutris, false);
});

test('cambio de un día de la nutri reemplaza sus tramos y marca cambio', () => {
  const c = config({ dias: [diaNutri('2026-12-05', 'paola', [[600, 960]], 'video')] });
  assert.deepStrictEqual(resolverDia(c, '2026-12-05').nutris.paola,
    { tramos: [[600, 960]], modalidad: 'video', cambio: true });
  assert.deepStrictEqual(resolverDia(c, '2026-12-12').nutris.paola,
    { tramos: [[600, 1140]], modalidad: 'ambas', cambio: false });
});

test('el cambio de un día vale aunque ese día no le toque por alternancia ni semana tipo', () => {
  const c = config({
    dias: [
      diaNutri('2026-12-05', 'paolo', [[600, 720]]),
      diaNutri('2026-12-05', 'invitada', [[600, 720], [840, 900]], 'presencial'),
    ],
  });
  const { nutris } = resolverDia(c, '2026-12-05');
  assert.deepStrictEqual(nutris.paolo, { tramos: [[600, 720]], modalidad: 'ambas', cambio: true });
  assert.deepStrictEqual(nutris.invitada,
    { tramos: [[600, 720], [840, 900]], modalidad: 'presencial', cambio: true });
});

test('no viene', () => {
  const c = config({ dias: [diaNutri('2026-12-05', 'paola', [], null)] });
  assert.deepStrictEqual(Object.keys(resolverDia(c, '2026-12-05').nutris).sort(), ['jussara', 'nico']);
});

test('ausentesPorCambio: solo quien tiene un cambio de ese día que dice «no viene»', () => {
  // A Paolo no le toca ese sábado (alternancia): sin cambio, no es una ausencia por cambio.
  const c = config({
    dias: [diaNutri('2026-12-05', 'paola', [], null), diaNutri('2026-12-05', 'nico', [[600, 720]])],
  });
  assert.deepStrictEqual(resolverDia(c, '2026-12-05').ausentesPorCambio, ['paola']);
  assert.deepStrictEqual(resolverDia(c, '2026-12-12').ausentesPorCambio, []);
});

test('cerrar el día deja solo los cambios de nutri de ese día', () => {
  const c = config({
    dias: [diaEquipo('2026-12-05', { cerrado: true }), diaNutri('2026-12-05', 'nico', [[600, 720]])],
  });
  const dia = resolverDia(c, '2026-12-05');
  assert.equal(dia.cerrado, true);
  assert.equal(dia.clinica, null);
  assert.deepStrictEqual(dia.nutris, { nico: { tramos: [[600, 720]], modalidad: 'ambas', cambio: true } });
});

test('el cambio del equipo reemplaza el horario del consultorio solo ese día', () => {
  const c = config({ dias: [diaEquipo('2026-12-05', { consultorio: [480, 720] })] });
  assert.deepStrictEqual(resolverDia(c, '2026-12-05').clinica, [480, 720]);
  assert.deepStrictEqual(resolverDia(c, '2026-12-12').clinica, [540, 1140]);
});

test('sin tope quita los dos topes', () => {
  const c = config({ dias: [diaEquipo('2026-12-05', { sin_tope: true, tope_equipo_min: 420 })] });
  const dia = resolverDia(c, '2026-12-05');
  assert.equal(TOPE_LIBRE, 100000);
  assert.equal(dia.sinTope, true);
  assert.deepStrictEqual([dia.topeEquipoMin, dia.topeNutriMin], [TOPE_LIBRE, TOPE_LIBRE]);
});

test('tope del equipo de un día', () => {
  const c = config({ dias: [diaEquipo('2026-12-05', { tope_equipo_min: 420 })] });
  const dia = resolverDia(c, '2026-12-05');
  assert.deepStrictEqual([dia.topeEquipoMin, dia.topeNutriMin], [420, 300]);
});

test('almuerzo abierto', () => {
  const c = config({ dias: [diaEquipo('2026-12-05', { almuerzo_abierto: true })] });
  assert.equal(resolverDia(c, '2026-12-05').almuerzo, null);
  assert.deepStrictEqual(resolverDia(c, '2026-12-12').almuerzo, [780, 840]);
});

test('domingo', () => {
  const dia = resolverDia(config(), '2026-12-06');
  assert.equal(dia.clinica, null);
  assert.deepStrictEqual(dia.nutris, {});
});

test('si falta un ajuste vigente, lanza y dice cuál', () => {
  const c = config();
  c.ajustes = c.ajustes.filter((a) => a.clave !== 'tope_nutri_sabado');
  // Se exigen los seis en cualquier fecha, también en una que no use el que falta.
  assert.throws(() => resolverDia(c, '2026-12-07'), /falta el ajuste «tope_nutri_sabado» para el 2026-12-07/);
});

test('un ajuste que aún no vale no cuenta como presente', () => {
  assert.throws(() => resolverDia(config(), '2025-12-31'), /falta el ajuste/);
});

test('sin fila del consultorio para ese día de la semana, lanza', () => {
  const c = config({ dias: [diaEquipo('2026-12-05', { consultorio: [480, 720] })] });
  c.semana = c.semana.filter((s) => !(s.alcance === 'consultorio' && s.dia === 6));
  // Tampoco lo salva un cambio de un día del equipo con horario propio.
  assert.throws(() => resolverDia(c, '2026-12-05'),
    /^Error: configuración de disponibilidad: falta el horario del consultorio para el 2026-12-05$/);
  assert.deepStrictEqual(resolverDia(c, '2026-12-07').clinica, [600, 1200]);
});

test('con la semana vacía lanza en vez de dar el día por cerrado', () => {
  const c = config();
  c.semana = [];
  assert.throws(() => resolverDia(c, '2026-12-05'), /^Error: configuración de disponibilidad.*consultorio.*2026-12-05/);
});

test('una fila del consultorio que aún no vale no cuenta como presente', () => {
  const c = config();
  c.semana = c.semana.map((s) => (s.alcance === 'consultorio' ? { ...s, vale_desde: '2026-12-12' } : s));
  assert.throws(() => resolverDia(c, '2026-12-05'), /consultorio.*2026-12-05/);
  assert.deepStrictEqual(resolverDia(c, '2026-12-12').clinica, [540, 1140]);
});

test('sin fila de una nutri, simplemente no viene', () => {
  const c = config();
  c.semana = c.semana.filter((s) => s.alcance === 'consultorio');
  const dia = resolverDia(c, '2026-12-05');
  assert.deepStrictEqual([dia.clinica, dia.nutris], [[540, 1140], {}]);
});
