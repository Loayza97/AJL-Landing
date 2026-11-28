import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from './d1-prueba.mjs';
import { cargarConfig } from './repo-disponibilidad.mjs';
import { resolverDia } from './config-disponibilidad.mjs';
import {
  validarCambio, aplicarCambios, frasesDe, avisosDe, configResoluble, baseDe,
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
  ], config, nutricionistas), [
    'Al guardar, el sáb 5 la web no ofrecerá horas de Paola: no viene.',
    'Al guardar, el sáb 5 Nico vuelve a su horario de los sábados.',
    'Al guardar, el sáb 5 la web ofrecerá a Jussara solo presencial, de 9:00 a 11:00 y de 14:00 a 17:00.',
  ]);

  const conCambio = aplicarCambios(config, [diaPaola()]);
  assert.deepStrictEqual(frasesDe([{ tipo: 'dia-equipo', fecha: '2026-12-05', cerrado: true }], conCambio, nutricionistas),
    ['Al guardar, el sáb 5 queda cerrado y la web no ofrecerá horas a nadie. Se anula el cambio de Paola de ese día.']);
  assert.deepStrictEqual(frasesDe([{ tipo: 'dia-equipo', fecha: '2026-12-05', topeEquipoMin: 450, almuerzoAbierto: true }],
    config, nutricionistas), ['Al guardar, el sáb 5 el almuerzo queda abierto y el tope del equipo será de 7,5 h.']);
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
