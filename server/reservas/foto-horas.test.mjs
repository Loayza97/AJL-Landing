import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calcularFoto, escenarioFoto, diasDeLaSiembra, RUTA_FOTO } from '../../scripts/foto-horas.mjs';

// La foto es lo que vendía el motor de antes, con las constantes del código.
const foto = JSON.parse(readFileSync(RUTA_FOTO, 'utf8'));
// El motor de hoy lee la disponibilidad de la siembra SQL de D1 (migración 0023).
const diaDe = await diasDeLaSiembra();

// Prueba de oro del spec (2026-11-27, «Puesta en marcha»): con la siembra, la
// web vende exactamente las mismas horas que antes.
test('prueba de oro: con la siembra de D1 el motor vende lo mismo que la foto', () => {
  assert.equal(Object.keys(foto).length, 42 * 2 * 5 * 2);
  assert.deepStrictEqual(calcularFoto({ ...escenarioFoto(), diaDe }), foto);
});

test('la foto no se puede calcular sin la disponibilidad de cada día', () => {
  assert.throws(() => calcularFoto(escenarioFoto()), /falta diaDe/);
});

// Lo que sigue comprueba que el escenario hace actuar cada tope y cada ausencia.
// Se compara la foto con el mismo escenario sin reservas o sin eventos.
const sinReservas = calcularFoto({ ...escenarioFoto(), reservas: [], diaDe });
const sinEventos = calcularFoto({ ...escenarioFoto(), eventos: [], diaDe });

const horas = (f, fecha, modalidad, filtro, dur) => f[`${fecha}|${modalidad}|${filtro}|${dur}`].map((h) => h.hora);
const delDia = (f, fecha, parte = () => true) => Object.entries(f)
  .filter(([clave]) => clave.startsWith(`${fecha}|`) && parte(...clave.split('|').slice(1)))
  .flatMap(([, libres]) => libres);
const de60 = (modalidad, filtro, dur) => dur === '60';
const de30 = (modalidad, filtro, dur) => dur === '30';
const minutos = (fecha, nutri) => escenarioFoto().reservas
  .filter((r) => r.fecha_lima === fecha && (!nutri || r.nutricionista_id === nutri))
  .reduce((s, r) => s + r.duracion_min, 0);
// A esa hora no hay ninguna cita: si falta en la foto, es por un tope.
const faltaPorTope = (fecha, modalidad, filtro, dur, hora) => {
  assert.ok(horas(sinReservas, fecha, modalidad, filtro, dur).includes(hora), `${fecha} ${hora} se vendería sin citas`);
  assert.ok(!horas(foto, fecha, modalidad, filtro, dur).includes(hora), `${fecha} ${hora} no se vende`);
};
const sigue = (fecha, modalidad, filtro, dur, hora) => {
  assert.ok(horas(foto, fecha, modalidad, filtro, dur).includes(hora), `${fecha} ${hora} (${dur} min) se vende`);
};

test('tope del equipo entre semana: con 330 quedan solo las de 30; con 360 no queda nada', () => {
  assert.equal(minutos('2026-12-14'), 330);
  assert.deepEqual(delDia(foto, '2026-12-14', de60), []);
  faltaPorTope('2026-12-14', 'presencial', null, 60, '19:00');
  sigue('2026-12-14', 'presencial', null, 30, '19:00');

  assert.equal(minutos('2026-12-17'), 360);
  assert.deepEqual(delDia(foto, '2026-12-17'), []);
  faltaPorTope('2026-12-17', 'presencial', null, 60, '19:00');
  faltaPorTope('2026-12-17', 'video', null, 30, '19:00');
});

test('tope por nutri entre semana: con 210 solo de 30; con 240 nada, y las demás siguen', () => {
  assert.equal(minutos('2026-12-18', 'jussara'), 210);
  assert.equal(minutos('2026-12-18'), 210);
  for (const modalidad of ['presencial', 'video']) {
    assert.deepEqual(horas(foto, '2026-12-18', modalidad, 'jussara', 60), []);
    faltaPorTope('2026-12-18', modalidad, 'jussara', 60, '16:00');
    sigue('2026-12-18', modalidad, 'jussara', 30, '16:00');
  }

  assert.equal(minutos('2026-12-21', 'nico'), 240);
  assert.equal(minutos('2026-12-21'), 240);
  for (const modalidad of ['presencial', 'video']) {
    for (const dur of [60, 30]) {
      assert.deepEqual(horas(foto, '2026-12-21', modalidad, 'nico', dur), []);
      faltaPorTope('2026-12-21', modalidad, 'nico', dur, '19:00');
      sigue('2026-12-21', modalidad, null, dur, '19:00');
    }
  }
});

test('topes del sábado: Nico en 270 solo de 30 y equipo en 420; equipo en 450 solo de 30', () => {
  assert.equal(minutos('2026-12-19', 'nico'), 270);
  assert.equal(minutos('2026-12-19'), 420);
  assert.deepEqual(horas(foto, '2026-12-19', 'presencial', 'nico', 60), []);
  faltaPorTope('2026-12-19', 'presencial', 'nico', 60, '17:00');
  sigue('2026-12-19', 'presencial', 'nico', 30, '17:00');
  sigue('2026-12-19', 'presencial', null, 60, '17:00');

  assert.equal(minutos('2026-12-12'), 450);
  assert.deepEqual(delDia(foto, '2026-12-12', de60), []);
  faltaPorTope('2026-12-12', 'presencial', null, 60, '18:00');
  sigue('2026-12-12', 'presencial', null, 30, '18:00');
  assert.ok(delDia(foto, '2026-12-12', de30).length > 0);
});

test('día completo «cerrado»: no se vende nada', () => {
  assert.ok(delDia(sinEventos, '2026-12-23').length > 0);
  assert.deepEqual(delDia(foto, '2026-12-23'), []);
});

test('día completo «Paola no viene»: Paola sale y las demás siguen', () => {
  const dePaola = (f) => delDia(f, '2026-12-16').filter((h) => h.nutricionista_id === 'paola');
  assert.ok(dePaola(sinEventos).length > 0);
  assert.deepEqual(dePaola(foto), []);
  sigue('2026-12-16', 'video', null, 60, '15:00');
});

test('día completo «Nico viene»: no saca a Nico', () => {
  sigue('2026-12-09', 'presencial', 'nico', 60, '11:00');
  for (const modalidad of ['presencial', 'video']) {
    assert.deepEqual(horas(foto, '2026-12-09', modalidad, 'nico', 60), horas(sinEventos, '2026-12-09', modalidad, 'nico', 60));
  }
});

test('día completo «solo virtual» sin nombre: nada presencial, el video sigue', () => {
  const presencial = (modalidad) => modalidad === 'presencial';
  assert.ok(delDia(sinEventos, '2026-12-28', presencial).length > 0);
  assert.deepEqual(delDia(foto, '2026-12-28', presencial), []);
  assert.deepStrictEqual(delDia(foto, '2026-12-28', (m) => m === 'video'), delDia(sinEventos, '2026-12-28', (m) => m === 'video'));
});

test('«Paolo solo virtual» con hora: sale de lo presencial solo en ese tramo', () => {
  assert.deepEqual(horas(sinEventos, '2026-12-29', 'presencial', 'paolo', 60), ['14:00', '15:00', '16:00', '17:00', '18:00', '19:00']);
  assert.deepEqual(horas(foto, '2026-12-29', 'presencial', 'paolo', 60), ['17:00', '18:00', '19:00']);
  sigue('2026-12-29', 'video', 'paolo', 60, '14:00');
});
