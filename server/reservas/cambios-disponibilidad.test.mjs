import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from './d1-prueba.mjs';
import { cargarConfig } from './repo-disponibilidad.mjs';
import { resolverDia } from './config-disponibilidad.mjs';
import {
  validarCambio, aplicarCambios, frasesDe, avisosDe, configResoluble, baseDe, fraseDeLote, claveVersion, baseDeVersiones,
} from './cambios-disponibilidad.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';

// La configuración sembrada por la migración 0023. 2026-12-05 es sábado y el 11 es viernes.
const RANGO = { desde: '2026-11-28', hasta: '2027-01-31' };
const siembra = () => cargarConfig(d1DePrueba(), RANGO);

const diaPaola = (otros = {}) => ({
  tipo: 'dia-nutri', fecha: '2026-12-05', nutricionistaId: 'paola', tramos: [[600, 960]], modalidad: 'video', ...otros,
});
const viernesNico = (otros = {}) => ({
  tipo: 'semana-nutri', nutricionistaId: 'nico', dia: 5, valeDesde: '2026-12-11', tramos: [[660, 1080]],
  modalidad: 'video', cadaDosSemanas: null, ...otros,
});

// ─── Frases y avisos ───

test('frase de un día de Paola', async () => {
  assert.deepStrictEqual(frasesDe([diaPaola()], await siembra(), nutricionistas),
    ['Al guardar, el sáb 5 la web ofrecerá a Paola solo por video, de 10:00 a 16:00.']);
});

test('frase de semana de Nico', async () => {
  assert.deepStrictEqual(frasesDe([viernesNico()], await siembra(), nutricionistas),
    ['Al guardar, desde el vie 11-dic la web ofrecerá a Nico los viernes de 11:00 a 18:00, solo por video.']);
});

test('aviso de cambio programado', async () => {
  const config = aplicarCambios(await siembra(), [viernesNico()]);
  assert.deepStrictEqual(avisosDe([viernesNico({ valeDesde: '2026-12-07' })], config, nutricionistas),
    ['Los viernes de Nico ya tienen un cambio desde el vie 11-dic. Este vale del 7 al 10-dic; desde el 11 manda el otro.']);
  // El cambio programado más lejano no avisa al que se guarda después de él.
  assert.deepStrictEqual(avisosDe([viernesNico({ valeDesde: '2026-12-18' })], config, nutricionistas), []);
});

test('aviso de consultorio', async () => {
  const config = await siembra();
  const temprano = diaPaola({ tramos: [[480, 780]], modalidad: 'ambas' });
  assert.deepStrictEqual(avisosDe([temprano], config, nutricionistas),
    ['El consultorio abre a las 9:00: ese día abrirá antes para Paola.']);
  // Solo por video no usa el consultorio.
  assert.deepStrictEqual(avisosDe([{ ...temprano, modalidad: 'video' }], config, nutricionistas), []);
  // Dentro del horario del consultorio, nada que avisar.
  assert.deepStrictEqual(avisosDe([diaPaola({ modalidad: 'ambas' })], config, nutricionistas), []);
});

test('frases de un rango, de «no viene», de volver a su horario y del equipo', async () => {
  const config = await siembra();
  const rango = ['2026-12-05', '2026-12-06', '2026-12-07'].map((fecha) => diaPaola({ fecha }));
  assert.deepStrictEqual(frasesDe(rango, config, nutricionistas),
    ['Al guardar, del sáb 5 al lun 7 la web ofrecerá a Paola solo por video, de 10:00 a 16:00.']);
  assert.deepStrictEqual(frasesDe([
    diaPaola({ tramos: [], modalidad: null }),
    { tipo: 'dia-nutri-quitar', fecha: '2026-12-05', nutricionistaId: 'nico' },
    diaPaola({ nutricionistaId: 'jussara', tramos: [[540, 660], [840, 1020]], modalidad: 'presencial' }),
  ], aplicarCambios(config, [diaPaola({ nutricionistaId: 'nico' })]), nutricionistas), [
    'Al guardar, el sáb 5 la web no ofrecerá horas de Paola: no viene.',
    'Al guardar, el sáb 5 Nico volverá a su horario de los sábados.',
    'Al guardar, el sáb 5 la web ofrecerá a Jussara solo presencial, de 9:00 a 11:00 y de 14:00 a 17:00.',
  ]);

  const conCambio = aplicarCambios(config, [diaPaola()]);
  assert.deepStrictEqual(frasesDe([{ tipo: 'dia-equipo', fecha: '2026-12-05', cerrado: true }], conCambio, nutricionistas),
    ['Al guardar, el sáb 5 quedará cerrado y la web no ofrecerá horas a nadie. Se anulará el cambio de Paola de ese día.']);
  assert.deepStrictEqual(frasesDe([{ tipo: 'dia-equipo', fecha: '2026-12-05', topeEquipoMin: 450, almuerzoAbierto: true }],
    config, nutricionistas), ['Al guardar, el sáb 5 el almuerzo quedará abierto y el tope del equipo será de 7,5 h.']);
});

test('frases del equipo en futuro', async () => {
  const config = aplicarCambios(await siembra(), [{ tipo: 'dia-equipo', fecha: '2026-12-05', cerrado: true, consultorio: [480, 1140],
    almuerzoAbierto: true, topeEquipoMin: 300, sinTope: true }]);
  assert.deepStrictEqual(frasesDe([{ tipo: 'dia-equipo', fecha: '2026-12-05', cerrado: false, consultorio: null,
    almuerzoAbierto: false, topeEquipoMin: null, sinTope: false }], config, nutricionistas), [
    'Al guardar, el sáb 5 volverá a abrir, el consultorio volverá a su horario de siempre, el almuerzo volverá a bloquearse, '
      + 'el tope del equipo volverá al de siempre y volverán los topes de siempre.',
  ]);
  const conPaola = aplicarCambios(config, [diaPaola(), diaPaola({ fecha: '2026-12-06' })]);
  assert.deepStrictEqual(frasesDe([{ tipo: 'dia-nutri-quitar', fecha: '2026-12-05', nutricionistaId: 'paola' },
    { tipo: 'dia-nutri-quitar', fecha: '2026-12-06', nutricionistaId: 'paola' }], conPaola, nutricionistas),
  ['Al guardar, del sáb 5 al dom 6 Paola volverá a su horario de siempre.']);
});

test('cerrar un rango dice «de esos días»', async () => {
  const config = aplicarCambios(await siembra(), [diaPaola(), diaPaola({ fecha: '2026-12-07' })]);
  const cierre = ['2026-12-05', '2026-12-06', '2026-12-07'].map((fecha) => ({ tipo: 'dia-equipo', fecha, cerrado: true }));
  assert.deepStrictEqual(frasesDe(cierre, config, nutricionistas), [
    'Al guardar, del sáb 5 al lun 7 quedará cerrado y la web no ofrecerá horas a nadie. Se anulará el cambio de Paola de esos días.',
  ]);
});

test('abrir a una nutri y cerrar el día en el mismo lote: la vista previa dice lo que se guarda', async () => {
  const config = await siembra();
  const cambios = [diaPaola(), { tipo: 'dia-equipo', fecha: '2026-12-05', cerrado: true }];
  // planear retira el cambio de Paola: el día queda cerrado y sin ella.
  assert.deepStrictEqual(resolverDia(aplicarCambios(config, cambios), '2026-12-05').nutris, {});
  assert.deepStrictEqual(frasesDe(cambios, config, nutricionistas), [
    'Al guardar, el sáb 5 quedará cerrado y la web no ofrecerá horas a nadie. Se anulará el cambio de Paola de ese día.',
  ]);
  // Al revés («Abrir solo para una nutri»), las dos frases valen: Paola manda sobre el cierre.
  assert.deepStrictEqual(frasesDe([...cambios].reverse(), config, nutricionistas), [
    'Al guardar, el sáb 5 quedará cerrado y la web no ofrecerá horas a nadie.',
    'Al guardar, el sáb 5 la web ofrecerá a Paola solo por video, de 10:00 a 16:00.',
  ]);
  // Un día que ya estaba cerrado no anula nada.
  const cerrado = aplicarCambios(config, [{ tipo: 'dia-equipo', fecha: '2026-12-05', cerrado: true }, diaPaola()]);
  assert.deepStrictEqual(frasesDe([{ tipo: 'dia-equipo', fecha: '2026-12-05', cerrado: true, topeEquipoMin: 300 }], cerrado,
    nutricionistas), ['Al guardar, el sáb 5 el tope del equipo será de 5 h.']);
});

test('un cambio que no cambia nada no tiene frase; de un cambio del equipo solo sale lo que cambia', async () => {
  const config = await siembra();
  assert.deepStrictEqual(frasesDe([{ tipo: 'dia-equipo', fecha: '2026-12-05', cerrado: false }], config, nutricionistas), []);
  assert.deepStrictEqual(frasesDe([{ tipo: 'dia-nutri-quitar', fecha: '2026-12-05', nutricionistaId: 'paola' }], config,
    nutricionistas), []);
  assert.deepStrictEqual(frasesDe([{ tipo: 'dia-equipo', fecha: '2026-12-05', cerrado: false, topeEquipoMin: 300, consultorio: null }],
    config, nutricionistas), ['Al guardar, el sáb 5 el tope del equipo será de 5 h.']);
});

test('avisosDe mira también las versiones del mismo lote', async () => {
  const config = await siembra();
  assert.deepStrictEqual(avisosDe([viernesNico({ valeDesde: '2026-12-07' }), viernesNico()], config, nutricionistas),
    ['Los viernes de Nico ya tienen un cambio desde el vie 11-dic. Este vale del 7 al 10-dic; desde el 11 manda el otro.']);
  assert.deepStrictEqual(avisosDe([
    { tipo: 'ajuste', clave: 'tope_equipo_sabado', valor: 420, valeDesde: '2026-12-05' },
    { tipo: 'ajuste', clave: 'tope_equipo_sabado', valor: 360, valeDesde: '2026-12-19' },
  ], config, nutricionistas), [
    'El tope del equipo de los sábados ya tiene un cambio desde el sáb 19-dic. Este vale del 5 al 18-dic; desde el 19 manda el otro.',
  ]);
});

test('avisosDe no avisa de un cambio de un día que el mismo lote retira', async () => {
  const config = await siembra();
  const temprano = diaPaola({ tramos: [[480, 960]], modalidad: 'ambas' });
  const cierre = { tipo: 'dia-equipo', fecha: '2026-12-05', cerrado: true };
  // Abrir a Paola a las 8 y después cerrar el día: el cierre la retira, no abre nada.
  assert.deepStrictEqual(avisosDe([temprano, cierre], config, nutricionistas), []);
  // Paola 8–16 reemplazada por 10–16 en el mismo lote: vale la de 10, dentro del horario.
  assert.deepStrictEqual(avisosDe([temprano, diaPaola({ modalidad: 'ambas' })], config, nutricionistas), []);
  // Cerrar y después «Abrir solo para Paola» sí avisa.
  assert.deepStrictEqual(avisosDe([cierre, temprano], config, nutricionistas),
    ['El consultorio está cerrado ese día: abrirá solo para Paola.']);
});

test('claveVersion y baseDeVersiones: las claves de base de la semana y de los ajustes', async () => {
  assert.equal(claveVersion(viernesNico()), 'semana|nutri|nico|5|2026-12-11');
  assert.equal(claveVersion({ tipo: 'semana-consultorio', dia: 1, valeDesde: '2026-12-07', tramos: [] }),
    'semana|consultorio||1|2026-12-07');
  assert.equal(claveVersion({ tipo: 'ajuste', clave: 'almuerzo', valor: null, valeDesde: '2026-12-07' }), 'ajuste|almuerzo|2026-12-07');
  assert.equal(claveVersion(diaPaola()), null);
  const config = aplicarCambios(await siembra(), [viernesNico()]);
  const id = config.semana.find((s) => s.vale_desde === '2026-12-11').id;
  assert.deepStrictEqual(baseDeVersiones(config, [viernesNico(), viernesNico({ valeDesde: '2026-12-18' }), diaPaola(),
    { tipo: 'ajuste', clave: 'tope_nutri_semana', valor: 300, valeDesde: '2026-01-01' }]), {
    'semana|nutri|nico|5|2026-12-11': id, 'semana|nutri|nico|5|2026-12-18': null, 'ajuste|tope_nutri_semana|2026-01-01': 's-tope_nutri_semana',
  });
});

test('validarCambio no se cae con tipos raros: siempre devuelve un texto', () => {
  const raro = { toString: 1, valueOf: 1 };
  const casos = [
    diaPaola({ fecha: raro }), diaPaola({ nutricionistaId: raro }), diaPaola({ modalidad: raro }), diaPaola({ tramos: raro }),
    diaPaola({ tramos: [raro] }), diaPaola({ tramos: [[raro, raro]] }), { tipo: raro }, raro, [],
    { tipo: 'dia-nutri-quitar', fecha: '2026-12-05', nutricionistaId: raro },
    { tipo: 'dia-equipo', fecha: '2026-12-05', cerrado: raro }, { tipo: 'dia-equipo', fecha: '2026-12-05', consultorio: raro },
    { tipo: 'dia-equipo', fecha: '2026-12-05', consultorio: [raro, raro] }, { tipo: 'dia-equipo', fecha: '2026-12-05', topeEquipoMin: raro },
    viernesNico({ dia: raro }), viernesNico({ valeDesde: raro }), viernesNico({ cadaDosSemanas: raro }), viernesNico({ cadaDosSemanas: 5 }),
    { tipo: 'semana-consultorio', dia: 1, valeDesde: '2026-12-07', tramos: raro },
    { tipo: 'ajuste', clave: raro, valor: 1, valeDesde: '2026-12-07' }, { tipo: 'ajuste', clave: ['almuerzo'], valor: 1, valeDesde: '2026-12-07' },
    { tipo: 'ajuste', clave: 'almuerzo', valor: raro, valeDesde: '2026-12-07' }, { tipo: 'ajuste', clave: 'almuerzo', valor: [raro, raro], valeDesde: '2026-12-07' },
    { tipo: 'ajuste', clave: 'tope_nutri_semana', valor: raro, valeDesde: raro },
  ];
  for (const c of casos) {
    const e = validarCambio(c, nutricionistas);
    assert.equal(typeof e, 'string', JSON.stringify(c));
    assert.doesNotMatch(e, /object|undefined/, e);
  }
});

// ─── Frase del historial ───

const fila = (tabla, rol, campos) => ({ tabla, rol, ...campos });
const dia = (rol, fecha, campos) => fila('dias', rol, {
  fecha, alcance: 'nutri', nutricionista_id: null, tramos: null, modalidad: null, cerrado: false, consultorio: null,
  almuerzo_abierto: false, tope_equipo_min: null, sin_tope: false, ...campos,
});

test('frase del historial: un día de una nutri, un rango y volver a su horario', () => {
  assert.equal(fraseDeLote([dia('creada', '2026-12-05', { nutricionista_id: 'paola', tramos: [[600, 960]], modalidad: 'video' })],
    nutricionistas), 'Paola el sáb 5-dic: solo por video, de 10:00 a 16:00.');
  assert.equal(fraseDeLote(['2026-12-07', '2026-12-05', '2026-12-06'].map((fecha) => dia('creada', fecha,
    { nutricionista_id: 'nico', tramos: [] })), nutricionistas), 'Nico no viene del sáb 5 al lun 7-dic.');
  assert.equal(fraseDeLote([dia('anulada', '2026-12-31', { nutricionista_id: 'paola', tramos: [] }),
    dia('anulada', '2027-01-01', { nutricionista_id: 'paola', tramos: [] })], nutricionistas),
  'Paola volvió a su horario del jue 31-dic al vie 1-ene.');
  // Reemplazar un cambio de un día solo describe el nuevo.
  assert.equal(fraseDeLote([dia('creada', '2026-12-05', { nutricionista_id: 'paola', tramos: [[660, 720]], modalidad: 'ambas' }),
    dia('anulada', '2026-12-05', { nutricionista_id: 'paola', tramos: [[600, 960]], modalidad: 'video' })], nutricionistas),
  'Paola el sáb 5-dic: presencial y por video, de 11:00 a 12:00.');
});

test('frase del historial: cierre del equipo, otros cambios del día y la semana', () => {
  assert.equal(fraseDeLote([
    dia('creada', '2026-12-24', { alcance: 'equipo', cerrado: true }),
    dia('anulada', '2026-12-24', { nutricionista_id: 'jussara', tramos: [[540, 660]], modalidad: 'ambas' }),
  ], nutricionistas), 'Se cerró el jue 24-dic; se anuló el cambio de Jussara del jue 24-dic.');
  assert.equal(fraseDeLote([dia('creada', '2026-12-05', { alcance: 'equipo', consultorio: [480, 1140], almuerzo_abierto: true,
    tope_equipo_min: 450, sin_tope: true })], nutricionistas),
  'El sáb 5-dic, todo el equipo: consultorio de 8:00 a 19:00, almuerzo abierto, tope del equipo de 7,5 h y sin tope.');
  assert.equal(fraseDeLote([dia('anulada', '2026-12-24', { alcance: 'equipo', cerrado: true })], nutricionistas),
    'Se volvió a abrir el jue 24-dic.');
  // Con la fila de antes, solo lo que cambió: abrir un día cerrado que ya tenía otro tope.
  assert.equal(fraseDeLote([dia('creada', '2026-12-24', { alcance: 'equipo', tope_equipo_min: 300 }),
    dia('anulada', '2026-12-24', { alcance: 'equipo', cerrado: true, tope_equipo_min: 300 })], nutricionistas),
  'Se volvió a abrir el jue 24-dic.');
  // Cambiar el tope de un día que ya estaba cerrado no es «se cerró».
  assert.equal(fraseDeLote([dia('creada', '2026-12-24', { alcance: 'equipo', cerrado: true, tope_equipo_min: 300 }),
    dia('anulada', '2026-12-24', { alcance: 'equipo', cerrado: true })], nutricionistas),
  'El jue 24-dic, todo el equipo: sigue cerrado, tope del equipo de 5 h.');
  assert.equal(fraseDeLote([dia('creada', '2026-12-05', { alcance: 'equipo', almuerzo_abierto: true }),
    dia('anulada', '2026-12-05', { alcance: 'equipo', almuerzo_abierto: true, tope_equipo_min: 300, consultorio: [480, 1140] })],
  nutricionistas), 'El sáb 5-dic, todo el equipo: consultorio de siempre y tope del equipo de siempre.');
  assert.equal(fraseDeLote([dia('anulada', '2026-11-28', { alcance: 'equipo', sin_tope: true })], nutricionistas),
    'El sáb 28-nov volvió al horario y los topes de siempre.');
  assert.equal(fraseDeLote([
    fila('semana', 'creada', { alcance: 'nutri', nutricionista_id: 'nico', dia: 5, vale_desde: '2026-12-11', tramos: [[660, 1080]],
      modalidad: 'video', cada_dos_semanas: null }),
    fila('semana', 'creada', { alcance: 'nutri', nutricionista_id: 'nico', dia: 6, vale_desde: '2026-12-12', tramos: [[540, 1080]],
      modalidad: 'ambas', cada_dos_semanas: '2026-12-19' }),
    fila('semana', 'creada', { alcance: 'nutri', nutricionista_id: 'paolo', dia: 2, vale_desde: '2026-12-08', tramos: [],
      modalidad: 'ambas', cada_dos_semanas: null }),
    fila('semana', 'creada', { alcance: 'consultorio', nutricionista_id: null, dia: 1, vale_desde: '2026-12-07', tramos: [[600, 1140]],
      modalidad: null, cada_dos_semanas: null }),
    fila('ajustes', 'creada', { clave: 'tope_equipo_sabado', valor: 420, vale_desde: '2026-12-05' }),
    fila('ajustes', 'anulada', { clave: 'tope_equipo_sabado', valor: 480, vale_desde: '2026-12-05' }),
    fila('ajustes', 'creada', { clave: 'almuerzo', valor: null, vale_desde: '2026-12-07' }),
  ], nutricionistas), 'Nico, desde el vie 11-dic: los viernes de 11:00 a 18:00, solo por video; '
    + 'Nico, desde el sáb 12-dic: cada dos sábados de 9:00 a 18:00, presencial y por video; '
    + 'Paolo no viene los martes desde el mar 8-dic; '
    + 'el consultorio, desde el lun 7-dic: los lunes de 10:00 a 19:00; '
    + 'desde el sáb 5-dic, el tope del equipo de los sábados: 7 h; '
    + 'desde el lun 7-dic, sin almuerzo bloqueado.');
});

test('frases de la semana del consultorio y de los ajustes', async () => {
  const config = await siembra();
  assert.deepStrictEqual(frasesDe([
    { tipo: 'semana-consultorio', dia: 1, valeDesde: '2026-12-07', tramos: [[600, 1140]] },
    { tipo: 'ajuste', clave: 'tope_equipo_sabado', valor: 420, valeDesde: '2026-12-05' },
    viernesNico({ tramos: [] }),
  ], config, nutricionistas), [
    'Al guardar, desde el lun 7-dic el consultorio abrirá los lunes de 10:00 a 19:00.',
    'Al guardar, desde el sáb 5-dic el tope del equipo de los sábados será de 7 h.',
    'Al guardar, desde el vie 11-dic la web no ofrecerá a Nico los viernes.',
  ]);
});

// ─── Validación ───

test('valida tramos', () => {
  const error = (tramos) => validarCambio(diaPaola({ tramos }), nutricionistas);
  assert.match(error([[960, 600]]), /16:00 a 10:00/);
  assert.match(error([[600, 600]]), /10:00 a 10:00/);
  assert.match(error([[600, 720], [690, 810]]), /se pisan/);
  assert.match(error([[-30, 600]]), /dentro del día/);
  assert.match(error([[600, 1470]]), /dentro del día/);
  assert.match(error([[615, 720]]), /30 en 30/);
  assert.match(error([[600]]), /inicio y una de fin/);
  assert.match(error('10-16'), /inicio y una de fin/);
  assert.equal(error([[600, 720], [720, 840]]), null);
  assert.equal(error([[840, 960], [600, 720]]), null);
  assert.equal(error([]), null);
});

test('valida fechas, nutris, modalidad y alternancia', () => {
  const v = (c) => validarCambio(c, nutricionistas);
  assert.equal(v(diaPaola()), null);
  assert.match(v(diaPaola({ fecha: '2026-02-30' })), /no existe/);
  assert.match(v(diaPaola({ fecha: '5-dic' })), /no existe/);
  assert.match(v(diaPaola({ fecha: '2025-12-31' })), /1 de enero de 2026/);
  assert.match(v(diaPaola({ nutricionistaId: 'otra' })), /«otra»/);
  assert.match(v(diaPaola({ modalidad: null })), /modalidad/);
  assert.match(v(diaPaola({ modalidad: 'presencial-y-video' })), /modalidad/);
  assert.equal(v(diaPaola({ tramos: [], modalidad: undefined })), null);
  assert.match(v({ tipo: 'dia-nutri-quitar', fecha: '2026-12-05' }), /nutri/);
  assert.match(v({ tipo: 'otra-cosa' }), /No entiendo/);
  assert.match(v(null), /No entiendo/);

  assert.equal(v(viernesNico({ cadaDosSemanas: '2026-12-11' })), null);
  assert.match(v(viernesNico({ cadaDosSemanas: '2026-12-12' })), /viernes/);
  assert.match(v(viernesNico({ valeDesde: '2025-12-01' })), /1 de enero de 2026/);
  assert.match(v(viernesNico({ valeDesde: '2026-13-01' })), /no existe/);
  assert.match(v(viernesNico({ dia: 7 })), /día de la semana/);
  assert.match(v(viernesNico({ modalidad: undefined })), /modalidad/);
  assert.equal(v(viernesNico({ tramos: [], modalidad: undefined })), null);
});

test('valida el consultorio, el día del equipo y los ajustes', () => {
  const v = (c) => validarCambio(c, nutricionistas);
  const clinica = (tramos) => ({ tipo: 'semana-consultorio', dia: 1, valeDesde: '2026-12-07', tramos });
  assert.equal(v(clinica([[600, 1140]])), null);
  assert.equal(v(clinica([])), null);
  assert.match(v(clinica([[600, 780], [840, 1140]])), /un solo horario/);

  const equipo = (otros) => ({ tipo: 'dia-equipo', fecha: '2026-12-05', ...otros });
  assert.equal(v(equipo({ cerrado: true })), null);
  assert.equal(v(equipo({ consultorio: [480, 1140], topeEquipoMin: null })), null);
  assert.match(v(equipo({})), /no cambia nada/);
  assert.match(v(equipo({ consultorio: [[480, 1140]] })), /apertura y una de cierre/);
  assert.match(v(equipo({ consultorio: [1140, 480] })), /19:00 a 8:00/);
  assert.match(v(equipo({ cerrado: 'sí' })), /sí o no/);
  assert.match(v(equipo({ topeEquipoMin: 45 })), /30 en 30/);
  assert.match(v(equipo({ topeEquipoMin: -30 })), /30 en 30/);

  const ajuste = (clave, valor) => ({ tipo: 'ajuste', clave, valor, valeDesde: '2026-12-07' });
  assert.equal(v(ajuste('tope_nutri_semana', 270)), null);
  assert.equal(v(ajuste('tope_equipo_semana', 0)), null);
  assert.match(v(ajuste('tope_nutri_semana', 275)), /30 en 30/);
  assert.match(v(ajuste('tope_nutri_semana', '270')), /30 en 30/);
  assert.match(v(ajuste('tope_nutri_semana', null)), /30 en 30/);
  assert.equal(v(ajuste('almuerzo', [780, 840])), null);
  // Sin almuerzo: el motor lo lee como «nada bloqueado» (dia.almuerzo null).
  assert.equal(v(ajuste('almuerzo', null)), null);
  assert.match(v(ajuste('almuerzo', [790, 840])), /30 en 30/);
  assert.match(v(ajuste('almuerzo', [[780, 840]])), /almuerzo/);
  assert.equal(v(ajuste('palabras_clave', false)), null);
  assert.match(v(ajuste('palabras_clave', 'no')), /sí o no/);
  assert.match(v(ajuste('otro', 1)), /«otro»/);
  assert.match(v({ ...ajuste('almuerzo', null), valeDesde: '2025-06-01' }), /1 de enero de 2026/);
});

// ─── Simular ───

test('aplicarCambios no toca la configuración que recibe', async () => {
  const config = await siembra();
  const copia = structuredClone(config);
  aplicarCambios(config, [diaPaola(), { tipo: 'dia-equipo', fecha: '2026-12-05', cerrado: true }, viernesNico()]);
  assert.deepStrictEqual(config, copia);
});

test('un día de una nutri reemplaza el anterior de esa fecha', async () => {
  const una = aplicarCambios(await siembra(), [diaPaola()]);
  const dos = aplicarCambios(una, [diaPaola({ tramos: [[660, 720]], modalidad: 'ambas' })]);
  assert.equal(dos.dias.filter((d) => d.nutricionista_id === 'paola').length, 1);
  assert.deepStrictEqual(resolverDia(dos, '2026-12-05').nutris.paola,
    { tramos: [[660, 720]], modalidad: 'ambas', cambio: true });
  const quitado = aplicarCambios(dos, [{ tipo: 'dia-nutri-quitar', fecha: '2026-12-05', nutricionistaId: 'paola' }]);
  assert.deepStrictEqual(resolverDia(quitado, '2026-12-05').nutris.paola,
    { tramos: [[600, 1140]], modalidad: 'ambas', cambio: false });
});

test('cerrar anula los cambios de nutri; cambiar el tope de un día cerrado los conserva', async () => {
  const cerrado = aplicarCambios(await siembra(), [diaPaola(), { tipo: 'dia-equipo', fecha: '2026-12-05', cerrado: true }]);
  assert.deepStrictEqual(resolverDia(cerrado, '2026-12-05').nutris, {});
  // «Abrir solo para una nutri»: manda sobre el cierre.
  const abierto = aplicarCambios(cerrado, [diaPaola()]);
  assert.deepStrictEqual(Object.keys(resolverDia(abierto, '2026-12-05').nutris), ['paola']);
  const conTope = aplicarCambios(abierto, [{ tipo: 'dia-equipo', fecha: '2026-12-05', topeEquipoMin: 300 }]);
  const dia = resolverDia(conTope, '2026-12-05');
  assert.deepStrictEqual([dia.cerrado, dia.topeEquipoMin, Object.keys(dia.nutris)], [true, 300, ['paola']]);
});

test('el día del equipo hereda lo que no viene y, si queda por defecto, solo anula', async () => {
  const config = aplicarCambios(await siembra(), [{ tipo: 'dia-equipo', fecha: '2026-12-05', consultorio: [480, 1140] }]);
  const conAlmuerzo = aplicarCambios(config, [{ tipo: 'dia-equipo', fecha: '2026-12-05', almuerzoAbierto: true }]);
  const dia = resolverDia(conAlmuerzo, '2026-12-05');
  assert.deepStrictEqual([dia.clinica, dia.almuerzo], [[480, 1140], null]);
  assert.equal(conAlmuerzo.dias.filter((d) => d.fecha === '2026-12-05').length, 1);

  // La siembra trae «sin tope» el 28-nov: quitarlo deja el día sin fila.
  const sinFila = aplicarCambios(await siembra(), [{ tipo: 'dia-equipo', fecha: '2026-11-28', sinTope: false }]);
  assert.deepStrictEqual(sinFila.dias.filter((d) => d.fecha === '2026-11-28'), []);
});

test('la semana y los ajustes reemplazan la versión con el mismo «vale desde» y conviven con las demás', async () => {
  const config = aplicarCambios(await siembra(), [viernesNico(), viernesNico({ tramos: [[600, 1200]] }),
    viernesNico({ valeDesde: '2026-12-18', tramos: [[720, 780]] })]);
  const viernes = config.semana.filter((s) => s.nutricionista_id === 'nico' && s.dia === 5);
  assert.deepStrictEqual(viernes.map((s) => [s.vale_desde, s.tramos]).sort(),
    [['2026-01-01', [[660, 1200]]], ['2026-12-11', [[600, 1200]]], ['2026-12-18', [[720, 780]]]]);
  assert.deepStrictEqual(resolverDia(config, '2026-12-11').nutris.nico.tramos, [[600, 1200]]);

  const conAjuste = aplicarCambios(config, [{ tipo: 'ajuste', clave: 'tope_nutri_sabado', valor: 360, valeDesde: '2026-01-01' }]);
  assert.equal(conAjuste.ajustes.filter((a) => a.clave === 'tope_nutri_sabado').length, 1);
  assert.equal(resolverDia(conAjuste, '2026-12-05').topeNutriMin, 360);
});

test('configResoluble y baseDe', async () => {
  const config = await siembra();
  assert.equal(configResoluble(config), null);
  assert.match(configResoluble({ ...config, ajustes: config.ajustes.filter((a) => a.clave !== 'almuerzo') }), /almuerzo/);
  assert.match(configResoluble({ ...config, semana: config.semana.filter((s) => s.id !== 's-consultorio-3') }),
    /consultorio.*miércoles/);
  const conCambio = aplicarCambios(config, [diaPaola()]);
  const id = conCambio.dias.find((d) => d.nutricionista_id === 'paola').id;
  assert.deepStrictEqual(baseDe(conCambio.dias, ['2026-12-05', '2026-11-28']),
    { '2026-12-05|nutri|paola': id, '2026-11-28|equipo|': 's-sin-tope-2026-11-28' });
});
