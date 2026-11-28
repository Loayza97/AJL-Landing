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
