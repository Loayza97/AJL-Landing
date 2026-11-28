import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nutricionistas } from '../../src/data/nutricionistas.js';
import { avisosPalabrasClave } from './aviso-palabras-clave.mjs';

const todoElDia = (titulo, desde, hasta) => ({ titulo, todoElDia: true, desde, hasta, creador: 'Irene', propio: false, bloquea: true, panel: false });
const conPalabras = (fecha) => ({ fecha, palabrasClave: true });
const sinPalabras = (fecha) => ({ fecha, palabrasClave: false });
const paola = (fecha, o = {}) => ({ tipo: 'dia-nutri', fecha, nutricionistaId: 'paola', tramos: [[600, 960]], modalidad: 'ambas', ...o });

test('una palabra clave que saca a la nutri: el panel no la puede volver a ofrecer mientras siga en Google', () => {
  const eventos = [todoElDia('Paola no viene', '2026-12-05', '2026-12-06')];
  assert.deepEqual(avisosPalabrasClave({ cambios: [paola('2026-12-05')], eventos, diaDe: conPalabras, nutricionistas }), [
    'Google Calendar saca a Paola el sáb 5 («Paola no viene»): mientras siga en el calendario, la web no la ofrece ese día aunque guardes.']);
  // Con las palabras clave apagadas, nada.
  assert.deepEqual(avisosPalabrasClave({ cambios: [paola('2026-12-05')], eventos, diaDe: sinPalabras, nutricionistas }), []);
  // Un «no viene» del panel no choca con nada.
  assert.deepEqual(avisosPalabrasClave({ cambios: [paola('2026-12-05', { tramos: [] })], eventos, diaDe: conPalabras, nutricionistas }), []);
  // Otro día, o los avisos del propio panel, no cuentan.
  assert.deepEqual(avisosPalabrasClave({ cambios: [paola('2026-12-07')], eventos, diaDe: conPalabras, nutricionistas }), []);
  assert.deepEqual(avisosPalabrasClave({ cambios: [paola('2026-12-05')], eventos: [{ ...eventos[0], panel: true }], diaDe: conPalabras, nutricionistas }), []);
});

test('varias fechas del mismo evento van en una sola línea', () => {
  const eventos = [todoElDia('Paola no viene', '2026-12-05', '2026-12-08')];
  const cambios = ['2026-12-05', '2026-12-06', '2026-12-07'].map((f) => paola(f));
  assert.deepEqual(avisosPalabrasClave({ cambios, eventos, diaDe: conPalabras, nutricionistas }), [
    'Google Calendar saca a Paola el sáb 5, dom 6 y lun 7 («Paola no viene»): mientras siga en el calendario, la web no la ofrece esos días aunque guardes.']);
});

test('«solo virtual»: avisa solo si el cambio ofrece presencial', () => {
  const eventos = [todoElDia('Paola solo virtual', '2026-12-05', '2026-12-06')];
  assert.deepEqual(avisosPalabrasClave({ cambios: [paola('2026-12-05')], eventos, diaDe: conPalabras, nutricionistas }), [
    'Google Calendar deja a Paola solo por video el sáb 5 («Paola solo virtual»): mientras siga en el calendario, la web no la ofrece en presencial ese día aunque guardes.']);
  assert.deepEqual(avisosPalabrasClave({ cambios: [paola('2026-12-05', { modalidad: 'video' })], eventos, diaDe: conPalabras, nutricionistas }), []);
});

test('«cerrado» o «feriado»: cierra para todas; también al volver a abrir desde el panel', () => {
  const eventos = [todoElDia('Feriado', '2026-12-25', '2026-12-26')];
  const linea = 'Google Calendar cierra el vie 25 («Feriado»): mientras siga en el calendario, la web no ofrece horas ese día aunque guardes.';
  assert.deepEqual(avisosPalabrasClave({ cambios: [paola('2026-12-25')], eventos, diaDe: conPalabras, nutricionistas }), [linea]);
  assert.deepEqual(avisosPalabrasClave({ cambios: [{ tipo: 'dia-equipo', fecha: '2026-12-25', cerrado: false }], eventos, diaDe: conPalabras, nutricionistas }), [linea]);
  // Cerrar desde el panel un día que Google ya cierra no necesita aviso.
  assert.deepEqual(avisosPalabrasClave({ cambios: [{ tipo: 'dia-equipo', fecha: '2026-12-25', cerrado: true }], eventos, diaDe: conPalabras, nutricionistas }), []);
});

test('«Volver a su horario» también choca si Google la saca ese día', () => {
  const eventos = [todoElDia('Paola no viene', '2026-12-05', '2026-12-06')];
  assert.equal(avisosPalabrasClave({ cambios: [{ tipo: 'dia-nutri-quitar', fecha: '2026-12-05', nutricionistaId: 'paola' }], eventos, diaDe: conPalabras, nutricionistas }).length, 1);
});

// La semana tipo: se mira cada fecha de ese día de la semana desde «vale desde» hasta lo leído
// (`hasta`) o la versión siguiente, solo donde la web la ofrecería por esa versión.
const semanaNico = (o = {}) => ({ tipo: 'semana-nutri', nutricionistaId: 'nico', dia: 5, valeDesde: '2026-12-11', tramos: [[660, 1080]], modalidad: 'ambas', cadaDosSemanas: null, ...o });
// Nico viene los viernes por la semana (sin cambio de ese día), salvo el 25 (cambio del día) y el 1-ene (no viene).
const diaConNico = (fecha) => ({ fecha, palabrasClave: true,
  nutris: fecha === '2027-01-01' ? {} : { nico: { tramos: [[660, 1080]], modalidad: 'ambas', cambio: fecha === '2026-12-25' } } });

test('semana tipo: avisa en las fechas siguientes de ese día en que Google la saca o la deja solo por video', () => {
  const eventos = [todoElDia('Nico no viene', '2026-12-18', '2026-12-19'), todoElDia('Nico no viene', '2026-12-04', '2026-12-05'),
    todoElDia('Nico solo virtual', '2027-01-08', '2027-01-09'), todoElDia('Nico no viene', '2026-12-25', '2026-12-26'),
    todoElDia('Nico no viene', '2027-01-01', '2027-01-02'), todoElDia('Nico no viene', '2026-12-17', '2026-12-18')];
  const config = { semana: [] };
  const avisos = avisosPalabrasClave({ cambios: [semanaNico()], eventos, diaDe: diaConNico, nutricionistas, hasta: '2027-01-09', config });
  assert.deepEqual(avisos, [
    'Google Calendar saca a Nico el vie 18 («Nico no viene»): mientras siga en el calendario, la web no la ofrece ese día aunque guardes.',
    'Google Calendar deja a Nico solo por video el vie 8 («Nico solo virtual»): mientras siga en el calendario, la web no la ofrece en presencial ese día aunque guardes.',
  ]);
  // Solo por video: «solo virtual» no choca. «No viene» desde la semana: nada que avisar.
  assert.equal(avisosPalabrasClave({ cambios: [semanaNico({ modalidad: 'video' })], eventos, diaDe: diaConNico, nutricionistas, hasta: '2027-01-09', config }).length, 1);
  assert.deepEqual(avisosPalabrasClave({ cambios: [semanaNico({ tramos: [] })], eventos, diaDe: diaConNico, nutricionistas, hasta: '2027-01-09', config }), []);
  // Una versión siguiente (desde el 18) corta: el 18 y el 8-ene ya no son de este cambio.
  const otra = { semana: [{ alcance: 'nutri', nutricionista_id: 'nico', dia: 5, vale_desde: '2026-12-18' }] };
  assert.deepEqual(avisosPalabrasClave({ cambios: [semanaNico()], eventos, diaDe: diaConNico, nutricionistas, hasta: '2027-01-09', config: otra }), []);
  // Sin lo leído (hasta), no se mira; con las palabras clave apagadas, tampoco.
  assert.deepEqual(avisosPalabrasClave({ cambios: [semanaNico()], eventos, diaDe: diaConNico, nutricionistas }), []);
  assert.deepEqual(avisosPalabrasClave({ cambios: [semanaNico()], eventos, diaDe: (f) => ({ ...diaConNico(f), palabrasClave: false }), nutricionistas, hasta: '2027-01-09', config }), []);
});

test('semana tipo: un feriado de Google no se avisa (manda sobre la semana tipo, como siempre)', () => {
  const eventos = [todoElDia('Feriado', '2026-12-18', '2026-12-19')];
  assert.deepEqual(avisosPalabrasClave({ cambios: [semanaNico()], eventos, diaDe: diaConNico, nutricionistas, hasta: '2026-12-31', config: { semana: [] } }), []);
});
