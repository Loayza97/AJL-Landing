import { test } from 'node:test';
import assert from 'node:assert/strict';
import { horasLibres, ausenciasDelDia, reservaCabe } from './disponibilidad.mjs';
import { DESDE_DIAS, MARGEN_MIN } from './constantes.mjs';
import { NUTRIS_ANTES as nutricionistas, diaLegado } from './config-prueba.mjs';
import { inicioUtcMin } from './tiempo.mjs';

// Lunes 5-oct-2026, 10:00 en Lima.
const ahora = new Date('2026-10-05T15:00:00Z');
const base = { nutricionistas, eventos: [], reservas: [], ahora };
const horas = (r) => r.map((h) => h.hora);
const de = (r, nutri) => r.filter((h) => h.nutricionista_id === nutri);
const diaCompleto = (titulo, desde, hasta) => ({ titulo, todoElDia: true, desde, hasta, propio: false, bloquea: true });
const conHora = (titulo, desde, hasta, extra = {}) => ({ titulo, todoElDia: false, desde, hasta, propio: false, bloquea: true, ...extra });
const reserva = (o) => ({ modalidad: 'presencial', ...o });
// El día y el equipo salen de la configuración de antes (config-prueba.mjs);
// `legado` cambia los valores por defecto (topes, consultorio, cambios de un día…).
const hl = (a) => horasLibres({ dia: diaLegado(a.fecha, a.nutricionistas, a.legado), ...a });

test('martes presencial: de 10:00 a 19:00, recortado al consultorio', () => {
  const r = hl({ ...base, fecha: '2026-10-06', modalidad: 'presencial' });
  assert.deepEqual(horas(r), ['10:00', '11:00', '12:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00']);
  assert.equal(r[0].inicio, '2026-10-06T15:00:00Z');
});

test('Nico alterna (Romi, 2026-10-15): miércoles 14 sí, 21 no; sábado 10 sí de 9 a 18, 17 no', () => {
  const nico = (fecha) => hl({ ...base, fecha, modalidad: 'presencial', filtroNutricionista: 'nico' });
  assert.equal(horas(nico('2026-10-14'))[0], '11:00');
  assert.deepEqual(nico('2026-10-21'), []);
  assert.deepEqual(nico('2026-10-17'), []);
  assert.deepEqual(horas(nico('2026-10-10')), ['09:00', '10:00', '11:00', '12:00', '14:00', '15:00', '16:00', '17:00']);
});

test('Paolo (Romi, 2026-10-15; jueves 2026-10-23): lunes, jueves y viernes fijos de 14 a 20; alterna martes 20 y sábado 17 de 10 a 17', () => {
  const paolo = (fecha, modalidad = 'presencial') => horas(hl({ ...base, fecha, modalidad, filtroNutricionista: 'paolo' }));
  assert.deepEqual(paolo('2026-10-09'), ['14:00', '15:00', '16:00', '17:00', '18:00', '19:00']);
  assert.deepEqual(paolo('2026-10-17'), ['10:00', '11:00', '12:00', '14:00', '15:00', '16:00']);
  assert.deepEqual(paolo('2026-10-10'), []);
  assert.deepEqual(paolo('2026-10-24'), []);
  assert.deepEqual(paolo('2026-10-20'), ['14:00', '15:00', '16:00', '17:00', '18:00', '19:00']);
  assert.deepEqual(paolo('2026-10-13'), []);
  assert.deepEqual(paolo('2026-10-12'), ['14:00', '15:00', '16:00', '17:00', '18:00', '19:00']); // lunes fijo
  assert.deepEqual(paolo('2026-10-08'), ['14:00', '15:00', '16:00', '17:00', '18:00', '19:00']); // jueves fijo de 2 a 8 (2026-10-23)
  // Viernes y sábado son presenciales y, como toda ventana presencial, también por video.
  assert.deepEqual(paolo('2026-10-09', 'video'), ['14:00', '15:00', '16:00', '17:00', '18:00', '19:00']);
  assert.deepEqual(paolo('2026-10-17', 'video'), ['10:00', '11:00', '12:00', '14:00', '15:00', '16:00']);
});

test('modalidad sin definir se ofrece en ambas: Jussara también por video', () => {
  const v = hl({ ...base, fecha: '2026-10-06', modalidad: 'video', filtroNutricionista: 'jussara' });
  assert.deepEqual(horas(v), ['10:00', '11:00', '12:00', '14:00', '15:00', '16:00']);
});

test('viernes por video: Jussara desde las 10, Nico hasta las 19', () => {
  const r = hl({ ...base, fecha: '2026-10-09', modalidad: 'video' });
  assert.equal(r[0].hora, '10:00');
  assert.equal(r.at(-1).hora, '19:00');
});

test('consultorio único: una presencial ocupa la hora para todas, pero no el video', () => {
  const reservas = [reserva({ inicio_utc: '2026-10-09T20:00:00Z', fecha_lima: '2026-10-09', nutricionista_id: 'paola' })];
  const pres = hl({ ...base, reservas, fecha: '2026-10-09', modalidad: 'presencial' });
  assert.ok(!horas(pres).includes('15:00'));
  const video = hl({ ...base, reservas, fecha: '2026-10-09', modalidad: 'video' });
  assert.ok(horas(video).includes('15:00'));
});

test('nutricionista ocupada por video: la hora se le asigna a otra', () => {
  const reservas = [reserva({ inicio_utc: '2026-10-09T20:00:00Z', fecha_lima: '2026-10-09', nutricionista_id: 'nico', modalidad: 'video' })];
  const r = hl({ ...base, reservas, fecha: '2026-10-09', modalidad: 'video' });
  assert.notEqual(r.find((h) => h.hora === '15:00').nutricionista_id, 'nico');
});

test('ausencias: «vacas yuyu» saca a Jussara varios días; «nico viene» no saca a Nico', () => {
  const eventos = [diaCompleto('vacas yuyu', '2026-10-06', '2026-10-09'), diaCompleto('nico viene', '2026-10-06', '2026-10-07')];
  const r = hl({ ...base, eventos, fecha: '2026-10-06', modalidad: 'presencial' });
  assert.deepEqual(de(r, 'jussara'), []);
  assert.ok(!horas(r).includes('10:00'));
  assert.ok(horas(r).includes('11:00'));
  assert.equal(r.find((h) => h.hora === '11:00').nutricionista_id, 'nico');
});

test('ausencias: «Paola no viene» no saca a Paolo; tildes y mayúsculas no importan', () => {
  const eventos = [diaCompleto('PAOLA no viene', '2026-10-12', '2026-10-13'), diaCompleto('Nicó no viene', '2026-10-12', '2026-10-13')];
  const { ausentes } = ausenciasDelDia(eventos, '2026-10-12', nutricionistas);
  assert.deepEqual([...ausentes].sort(), ['nico', 'paola']);
});

test('feriado o cerrado cierra la clínica', () => {
  const eventos = [diaCompleto('Feriado', '2026-10-08', '2026-10-09')];
  assert.deepEqual(hl({ ...base, eventos, fecha: '2026-10-08', modalidad: 'presencial' }), []);
});

test('ventana: nada para hoy ni más allá de 21 días', () => {
  assert.deepEqual(hl({ ...base, fecha: '2026-10-05', modalidad: 'presencial' }), []);
  assert.deepEqual(hl({ ...base, fecha: '2026-10-27', modalidad: 'presencial' }), []);
  assert.ok(hl({ ...base, fecha: '2026-10-26', modalidad: 'presencial' }).length > 0);
});

test('mismo día (Alejandro, 2026-11-12): con DESDE_DIAS hoy se ofrece, solo las horas que aún no empiezan', () => {
  // ahora = lunes 5-oct a las 10:00 de Lima: la de las 10 ya empezó.
  const r = horas(hl({ ...base, fecha: '2026-10-05', modalidad: 'presencial', desdeDias: DESDE_DIAS }));
  assert.equal(DESDE_DIAS, 0);
  assert.ok(!r.includes('10:00'));
  assert.ok(r.includes('11:00'));
});

test('margen de 1 h (Alejandro, 2026-11-12): a las 10:00 no se ofrece las 10:30 y sí las 11:00; a las 10:01, las 11:00 tampoco', () => {
  assert.equal(MARGEN_MIN, 60);
  const r = horas(hl({ ...base, fecha: '2026-10-05', modalidad: 'presencial', desdeDias: 0, margenMin: MARGEN_MIN, duracionMin: 30, pasoMin: 30 }));
  assert.ok(!r.includes('10:30'));
  assert.ok(r.includes('11:00'));
  const a1059 = horas(hl({ ...base, ahora: new Date('2026-10-05T15:01:00Z'), fecha: '2026-10-05', modalidad: 'presencial', desdeDias: 0, margenMin: MARGEN_MIN }));
  assert.ok(!a1059.includes('11:00'));
  assert.ok(a1059.includes('12:00'));
});

test('asigna a la menos cargada del día, en el orden del equipo si empatan', () => {
  const reservas = [reserva({ inicio_utc: '2026-10-06T23:00:00Z', fecha_lima: '2026-10-06', nutricionista_id: 'nico' })];
  const r = hl({ ...base, reservas, fecha: '2026-10-06', modalidad: 'presencial' });
  assert.equal(r.find((h) => h.hora === '15:00').nutricionista_id, 'jussara');
  assert.equal(r.find((h) => h.hora === '17:00').nutricionista_id, 'paolo');
});

test('de 1 a 2 es almuerzo: nunca se ofrece la hora de las 13:00, ni presencial ni por video', () => {
  for (const fecha of ['2026-10-06', '2026-10-07', '2026-10-09', '2026-10-17']) {
    for (const modalidad of ['presencial', 'video']) {
      assert.ok(!horas(hl({ ...base, fecha, modalidad })).includes('13:00'), `${fecha} ${modalidad}`);
    }
  }
});

const media = { duracionMin: 30, pasoMin: 30 };

test('30 min cada 30: martes presencial de 10:00 a 19:30, sin la hora del almuerzo', () => {
  const r = hl({ ...base, ...media, fecha: '2026-10-06', modalidad: 'presencial' });
  assert.deepEqual(horas(r), ['10:00', '10:30', '11:00', '11:30', '12:00', '12:30', '14:00', '14:30', '15:00', '15:30', '16:00', '16:30',
    '17:00', '17:30', '18:00', '18:30', '19:00', '19:30']);
  assert.equal(r[1].inicio, '2026-10-06T15:30:00Z');
});

test('60 min cada 30: no se ofrece 12:30 (pisa el almuerzo) ni 19:30 (pasa el cierre)', () => {
  const r = horas(hl({ ...base, duracionMin: 60, pasoMin: 30, fecha: '2026-10-06', modalidad: 'presencial' }));
  assert.ok(r.includes('12:00'));
  assert.ok(!r.includes('12:30'));
  assert.ok(r.includes('19:00'));
  assert.ok(!r.includes('19:30'));
});

test('una reserva de 60 a las 10:00 tapa 10:00 y 10:30 de esa nutricionista; una de 30 a las 10:00 solo 10:00', () => {
  const de60 = [reserva({ inicio_utc: '2026-10-06T15:00:00Z', fin_utc: '2026-10-06T16:00:00Z', fecha_lima: '2026-10-06', nutricionista_id: 'jussara', modalidad: 'video' })];
  const r60 = horas(hl({ ...base, ...media, reservas: de60, fecha: '2026-10-06', modalidad: 'video', filtroNutricionista: 'jussara' }));
  assert.ok(!r60.includes('10:00') && !r60.includes('10:30') && r60.includes('11:00'));
  const de30 = [reserva({ inicio_utc: '2026-10-06T15:00:00Z', fin_utc: '2026-10-06T15:30:00Z', fecha_lima: '2026-10-06', nutricionista_id: 'jussara', modalidad: 'video' })];
  const r30 = horas(hl({ ...base, ...media, reservas: de30, fecha: '2026-10-06', modalidad: 'video', filtroNutricionista: 'jussara' }));
  assert.ok(!r30.includes('10:00') && r30.includes('10:30'));
});

test('una reserva vieja sin fin_utc cuenta como 60 min', () => {
  const reservas = [reserva({ inicio_utc: '2026-10-06T15:00:00Z', fecha_lima: '2026-10-06', nutricionista_id: 'jussara', modalidad: 'video' })];
  const r = horas(hl({ ...base, ...media, reservas, fecha: '2026-10-06', modalidad: 'video', filtroNutricionista: 'jussara' }));
  assert.ok(!r.includes('10:30'));
});

test('la web sigue igual: una cita de 30 a las 10:30 tapa la hora de 10:00 a 11:00', () => {
  const reservas = [reserva({ inicio_utc: '2026-10-06T15:30:00Z', fin_utc: '2026-10-06T16:00:00Z', fecha_lima: '2026-10-06', nutricionista_id: 'jussara', modalidad: 'video' })];
  const r = horas(hl({ ...base, reservas, fecha: '2026-10-06', modalidad: 'video', filtroNutricionista: 'jussara' }));
  assert.ok(!r.includes('10:00'));
  assert.ok(r.includes('11:00'));
});

test('una reserva de 30 min ocupa solo esa media hora de su nutricionista', () => {
  const reservas = [reserva({ inicio_utc: '2026-10-06T15:00:00Z', fecha_lima: '2026-10-06', nutricionista_id: 'jussara', duracion_min: 30, fin_utc: '2026-10-06T15:30:00Z' })];
  const r = horas(hl({ ...base, ...media, reservas, fecha: '2026-10-06', modalidad: 'video', filtroNutricionista: 'jussara' }));
  assert.ok(!r.includes('10:00'));
  assert.ok(r.includes('10:30'));
});

test('presencial también se ofrece por video; una ventana solo virtual no se vuelve presencial', () => {
  // Lunes: Nico es presencial de 11 a 20 y Paola solo virtual de 14 a 20.
  const nico = horas(hl({ ...base, fecha: '2026-10-12', modalidad: 'video', filtroNutricionista: 'nico' }));
  assert.deepEqual(nico, ['11:00', '12:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00']);
  assert.deepEqual(hl({ ...base, fecha: '2026-10-12', modalidad: 'presencial', filtroNutricionista: 'paola' }), []);
});

test('Paola los miércoles atiende de 14 a 19 (a las 7 p. m. da la clase), presencial o virtual', () => {
  for (const modalidad of ['presencial', 'video']) {
    const r = horas(hl({ ...base, fecha: '2026-10-14', modalidad, filtroNutricionista: 'paola' }));
    assert.deepEqual(r, ['14:00', '15:00', '16:00', '17:00', '18:00'], modalidad);
  }
});

// Martes 6-oct a las horas dadas (Lima), cada una de otra nutricionista ficticia.
const delMartes = (horasLima, extra = {}) => horasLima.map((h, i) => reserva({
  inicio_utc: `2026-10-06T${String(h + 5).padStart(2, '0')}:00:00Z`, fecha_lima: '2026-10-06', nutricionista_id: `n${i}`, ...extra }));

test('tope: 6 citas de una hora llenan un martes, sean de la web o de links', () => {
  const llenas = delMartes([10, 11, 12, 14, 15, 16]);
  assert.deepEqual(hl({ ...base, reservas: llenas, fecha: '2026-10-06', modalidad: 'video' }), []);
  assert.deepEqual(hl({ ...base, reservas: llenas, fecha: '2026-10-06', modalidad: 'video', duracionMin: 30, pasoMin: 30 }), []);
  assert.ok(hl({ ...base, reservas: llenas.slice(1), fecha: '2026-10-06', modalidad: 'video' }).length > 0);
});

test('tope: se combinan citas de 30 y de 60; con 30 minutos libres entra un link de 30 pero no una cita de una hora', () => {
  const reservas = [...delMartes([10, 11, 12, 14, 15]), ...delMartes([16], { duracion_min: 30, nutricionista_id: 'n9' })];
  assert.deepEqual(hl({ ...base, reservas, fecha: '2026-10-06', modalidad: 'video' }), []);
  assert.ok(hl({ ...base, reservas, fecha: '2026-10-06', modalidad: 'video', duracionMin: 30, pasoMin: 30 }).length > 0);
  const doce = delMartes([9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20], { duracion_min: 30 });
  assert.deepEqual(hl({ ...base, reservas: doce, fecha: '2026-10-06', modalidad: 'video', duracionMin: 30, pasoMin: 30 }), []);
});

test('tope: el sábado caben 8 horas', () => {
  const sabado = (horasLima) => horasLima.map((h, i) => reserva({
    inicio_utc: `2026-10-10T${h + 5}:00:00Z`, fecha_lima: '2026-10-10', nutricionista_id: `n${i}` }));
  assert.ok(hl({ ...base, reservas: sabado([9, 10, 11, 12, 14]), fecha: '2026-10-10', modalidad: 'video' }).length > 0);
  assert.deepEqual(hl({ ...base, reservas: sabado([9, 10, 11, 12, 14, 15, 16, 17]), fecha: '2026-10-10', modalidad: 'video' }), []);
});

test('tope: los eventos puestos a mano no suman', () => {
  const eventos = ['16', '17', '18'].map((h) => conHora(`Control ${h}`, `2026-10-06T${h}:00:00-05:00`, `2026-10-06T${h}:30:00-05:00`));
  const r = hl({ ...base, reservas: delMartes([10, 11, 12, 14, 15]), eventos, fecha: '2026-10-06', modalidad: 'video' });
  assert.ok(r.length > 0);
});

test('evento manual con hora que nombra a una nutricionista: la bloquea solo a ella', () => {
  const eventos = [conHora('Juan Pérez · Yuyu', '2026-10-06T11:00:00-05:00', '2026-10-06T12:00:00-05:00')];
  const r = hl({ ...base, eventos, fecha: '2026-10-06', modalidad: 'presencial' });
  assert.equal(r.find((h) => h.hora === '11:00').nutricionista_id, 'nico');
  assert.ok(horas(r).includes('10:00'));
  const jussara = hl({ ...base, eventos, fecha: '2026-10-06', modalidad: 'presencial', filtroNutricionista: 'jussara' });
  assert.ok(!horas(jussara).includes('11:00'));
  assert.ok(horas(jussara).includes('12:00'));
});

test('evento manual con hora que no nombra a nadie: bloquea esa hora para todas, en ambas modalidades', () => {
  const eventos = [conHora('Reunión equipo', '2026-10-06T11:30:00-05:00', '2026-10-06T12:00:00-05:00')];
  for (const modalidad of ['presencial', 'video']) {
    const r = horas(hl({ ...base, eventos, fecha: '2026-10-06', modalidad }));
    assert.ok(!r.includes('11:00'), modalidad);
    assert.ok(r.includes('10:00') && r.includes('12:00'), modalidad);
  }
});

test('no bloquean: eventos marcados como libres en Google ni los que creó el sistema', () => {
  const eventos = [
    conHora('Reunión equipo', '2026-10-06T11:00:00-05:00', '2026-10-06T12:00:00-05:00', { bloquea: false }),
    conHora('Cecilia · 1 de 1', '2026-10-06T12:00:00-05:00', '2026-10-06T13:00:00-05:00', { propio: true }),
  ];
  assert.deepEqual(hl({ ...base, eventos, fecha: '2026-10-06', modalidad: 'presencial' }),
    hl({ ...base, fecha: '2026-10-06', modalidad: 'presencial' }));
});

test('sinTope (editar desde el panel): un día lleno sigue ofreciendo horas libres', () => {
  const llenas = delMartes([10, 11, 12, 14, 15, 16]);
  assert.deepEqual(hl({ ...base, reservas: llenas, fecha: '2026-10-06', modalidad: 'video' }), []);
  const r = hl({ ...base, reservas: llenas, fecha: '2026-10-06', modalidad: 'video', sinTope: true });
  assert.ok(horas(r).includes('17:00'));
});

test('tope por nutri: con 4 horas ese día, a Jussara no se le ofrece nada más; las otras siguen', () => {
  const tres = [10, 11, 12, 14].map((h) => reserva({ inicio_utc: `2026-10-06T${h + 5}:00:00Z`, fecha_lima: '2026-10-06', nutricionista_id: 'jussara', modalidad: 'video' }));
  assert.deepEqual(hl({ ...base, reservas: tres, fecha: '2026-10-06', modalidad: 'video', filtroNutricionista: 'jussara' }), []);
  const r = hl({ ...base, reservas: tres, fecha: '2026-10-06', modalidad: 'video' });
  assert.ok(r.length > 0);
  assert.ok(r.every((h) => h.nutricionista_id !== 'jussara'));
  // Con 3 horas y media le entra una de 30 pero no una de 60.
  const dosYMedia = [...tres.slice(0, 3), reserva({ inicio_utc: '2026-10-06T19:00:00Z', fecha_lima: '2026-10-06', nutricionista_id: 'jussara', modalidad: 'video', duracion_min: 30 })];
  assert.deepEqual(hl({ ...base, reservas: dosYMedia, fecha: '2026-10-06', modalidad: 'video', filtroNutricionista: 'jussara' }), []);
  assert.ok(hl({ ...base, reservas: dosYMedia, fecha: '2026-10-06', modalidad: 'video', filtroNutricionista: 'jussara', duracionMin: 30, pasoMin: 30 }).length > 0);
  // Editar desde el panel (sinTope) lo puede pasar.
  assert.ok(hl({ ...base, reservas: tres, fecha: '2026-10-06', modalidad: 'video', filtroNutricionista: 'jussara', sinTope: true }).length > 0);
});

test('tope por nutri: el sábado caben 5 horas por nutricionista', () => {
  const sab = (horasLima) => horasLima.map((h) => reserva({ inicio_utc: `2026-10-10T${h + 5}:00:00Z`, fecha_lima: '2026-10-10', nutricionista_id: 'nico', modalidad: 'video' }));
  assert.ok(hl({ ...base, reservas: sab([9, 10, 11, 12]), fecha: '2026-10-10', modalidad: 'video', filtroNutricionista: 'nico' }).length > 0);
  assert.deepEqual(hl({ ...base, reservas: sab([9, 10, 11, 12, 14]), fecha: '2026-10-10', modalidad: 'video', filtroNutricionista: 'nico' }), []);
});

test('«Nico solo virtual» de día completo: ese día Nico solo se ofrece por video; las demás siguen presencial', () => {
  const eventos = [diaCompleto('Nico solo virtual', '2026-10-06', '2026-10-07')];
  const q = { ...base, eventos, fecha: '2026-10-06' };
  assert.deepEqual(hl({ ...q, modalidad: 'presencial', filtroNutricionista: 'nico' }), []);
  assert.ok(hl({ ...q, modalidad: 'video', filtroNutricionista: 'nico' }).length > 0);
  assert.ok(hl({ ...q, modalidad: 'presencial', filtroNutricionista: 'jussara' }).length > 0);
  assert.ok(!hl({ ...q, modalidad: 'presencial' }).some((h) => h.nutricionista_id === 'nico'));
});

test('«Nico solo virtual» con hora: en ese tramo Nico no va presencial pero sí por video', () => {
  const eventos = [conHora('Nico solo virtual', '2026-10-06T14:00:00-05:00', '2026-10-06T16:00:00-05:00')];
  const q = { ...base, eventos, fecha: '2026-10-06', filtroNutricionista: 'nico' };
  const pres = horas(hl({ ...q, modalidad: 'presencial' }));
  assert.ok(!pres.includes('14:00') && !pres.includes('15:00'));
  assert.ok(pres.includes('12:00') && pres.includes('16:00'));
  const video = horas(hl({ ...q, modalidad: 'video' }));
  assert.ok(video.includes('14:00') && video.includes('15:00'));
});

test('«Solo virtual» sin nombre: ese día nadie presencial; tildes y mayúsculas no importan', () => {
  const eventos = [diaCompleto('SÓLO VIRTUAL', '2026-10-06', '2026-10-07')];
  const q = { ...base, eventos, fecha: '2026-10-06' };
  assert.deepEqual(hl({ ...q, modalidad: 'presencial' }), []);
  assert.ok(hl({ ...q, modalidad: 'video' }).length > 0);
});

test('una cita a mano que dice «virtual» (sin «solo») sigue bloqueando a esa nutricionista', () => {
  const eventos = [conHora('Juan Pérez virtual · Nico', '2026-10-06T14:00:00-05:00', '2026-10-06T15:00:00-05:00')];
  const video = horas(hl({ ...base, eventos, fecha: '2026-10-06', modalidad: 'video', filtroNutricionista: 'nico' }));
  assert.ok(!video.includes('14:00'));
});

test('apertura puntual (Alejandro, 2026-11-10): abre esa hora solo a esa nutricionista y solo en esa fecha, también presencial', () => {
  const ahoraNov = new Date('2026-11-10T15:00:00Z'); // martes 10-nov-2026, 10:00 en Lima
  const x = { id: 'x', apodos: ['equis'], ventanas: [{ dia: 'jueves', modalidad: null, desde: 10, hasta: 12 }],
    aperturas: [{ fecha: '2026-11-12', desde: 9, hasta: 10 }] };
  const y = { id: 'y', apodos: ['ye'], ventanas: [{ dia: 'jueves', modalidad: null, desde: 8, hasta: 12 }] };
  const libres = (fecha, modalidad) => hl({ ...base, nutricionistas: [x, y], ahora: ahoraNov, fecha, modalidad })
    .map((h) => [h.hora, h.nutricionista_id]);
  // Presencial a las 9 solo ella: a la otra el consultorio la sigue recortando a las 10.
  assert.deepEqual(libres('2026-11-12', 'presencial'), [['09:00', 'x'], ['10:00', 'x'], ['11:00', 'x']]);
  assert.deepEqual(libres('2026-11-12', 'video'), [['08:00', 'y'], ['09:00', 'x'], ['10:00', 'x'], ['11:00', 'x']]);
  // El jueves siguiente ya no hay apertura.
  assert.deepEqual(libres('2026-11-19', 'presencial'), [['10:00', 'x'], ['11:00', 'x']]);
});

test('día sin tope (el sábado 28-nov-2026 de la siembra): ni tope del equipo ni por nutricionista', () => {
  const ahoraNov = new Date('2026-11-23T15:00:00Z');
  // Paola con 6 horas y 9 horas del equipo en total: un sábado normal ya no tendría nada.
  const citas = [10, 11, 12, 14, 15, 16].map((h) => reserva({ inicio_utc: `2026-11-28T${h + 5}:00:00Z`, fecha_lima: '2026-11-28',
    nutricionista_id: 'paola', modalidad: 'video' }))
    .concat([9, 10, 11].map((h) => reserva({ inicio_utc: `2026-11-28T${h + 5}:00:00Z`, fecha_lima: '2026-11-28',
      nutricionista_id: `n${h}`, modalidad: 'video' })));
  const paola = (fecha, reservas) => hl({ ...base, ahora: ahoraNov, reservas, fecha, modalidad: 'video', filtroNutricionista: 'paola' });
  assert.deepEqual(horas(paola('2026-11-28', citas)), ['17:00', '18:00']);
  const otroSabado = citas.map((r) => ({ ...r, fecha_lima: '2026-12-12', inicio_utc: r.inicio_utc.replace('2026-11-28', '2026-12-12') }));
  assert.deepEqual(paola('2026-12-12', otroSabado), []);
});

// ─── El día viene de la configuración (Tarea 4) ──────────────────────────────
const ahoraDic = new Date('2026-11-30T15:00:00Z'); // lunes 30-nov-2026, 10:00 en Lima
const dic = { ...base, ahora: ahoraDic, hastaDias: 42 };
const cambio = (fecha, nutricionista_id, tramos, modalidad = 'ambas') => ({ fecha, alcance: 'nutri', nutricionista_id, tramos, modalidad });

test('sin dia lanza', () => {
  assert.throws(() => horasLibres({ ...dic, fecha: '2026-12-05', modalidad: 'video' }), /^Error: horasLibres: falta dia$/);
});

test('un dia de otra fecha lanza', () => {
  assert.throws(() => horasLibres({ ...dic, fecha: '2026-12-05', modalidad: 'video', dia: diaLegado('2026-12-12', nutricionistas) }),
    /horasLibres/);
});

test('los eventos del panel no cuentan', () => {
  const eventos = [{ ...diaCompleto('Paola no viene (panel)', '2026-12-05', '2026-12-06'), panel: true },
    { ...conHora('cerrado (panel)', '2026-12-05T09:00:00-05:00', '2026-12-05T20:00:00-05:00'), panel: true }];
  const q = { ...dic, fecha: '2026-12-05', modalidad: 'video', filtroNutricionista: 'paola' };
  assert.deepEqual(hl({ ...q, eventos }), hl(q));
  assert.ok(hl(q).length > 0);
  const { ausentes, cerrada } = ausenciasDelDia(eventos, '2026-12-05', nutricionistas);
  assert.deepEqual([[...ausentes], cerrada], [[], false]);
});

test('palabras clave apagadas: «Nico solo virtual» de día completo no lo saca de presencial', () => {
  const eventos = [diaCompleto('Nico solo virtual', '2026-12-03', '2026-12-04')];
  const q = { ...dic, eventos, fecha: '2026-12-03', modalidad: 'presencial', filtroNutricionista: 'nico' };
  assert.deepEqual(hl(q), []);
  assert.ok(hl({ ...q, legado: { palabrasClave: false } }).length > 0);
  assert.deepEqual(ausenciasDelDia(eventos, '2026-12-03', nutricionistas, { palabrasClave: false }).soloVirtual, new Set());
  // Los eventos con hora siguen contando aunque estén apagadas.
  const conHoraSolo = [conHora('Nico solo virtual', '2026-12-03T14:00:00-05:00', '2026-12-03T16:00:00-05:00')];
  const r = horas(hl({ ...q, eventos: conHoraSolo, legado: { palabrasClave: false } }));
  assert.ok(!r.includes('14:00') && r.includes('16:00'));
});

test('cambio de un día abre el consultorio; la misma ventana como semana tipo empieza a las 9', () => {
  const q = { ...dic, fecha: '2026-12-05', modalidad: 'presencial', filtroNutricionista: 'paola' };
  const conCambio = horas(hl({ ...q, legado: { dias: [cambio('2026-12-05', 'paola', [[480, 960]], 'presencial')] } }));
  assert.equal(conCambio[0], '08:00');
  const semana = nutricionistas.map((n) => (n.id === 'paola'
    ? { ...n, ventanas: [{ dia: 'sabado', modalidad: 'presencial', desde: 8, hasta: 16 }] } : n));
  assert.equal(horas(hl({ ...q, nutricionistas: semana }))[0], '09:00');
});

test('tramo con media hora: con 30/30 la primera es 10:30; con 60/60 también 10:30 y no 10:00', () => {
  const q = { ...dic, fecha: '2026-12-05', modalidad: 'video', filtroNutricionista: 'paola',
    legado: { dias: [cambio('2026-12-05', 'paola', [[630, 960]])] } };
  assert.equal(horas(hl({ ...q, duracionMin: 30, pasoMin: 30 }))[0], '10:30');
  const de60 = horas(hl(q));
  assert.equal(de60[0], '10:30');
  assert.ok(!de60.includes('10:00'));
});

test('solo presencial no se ofrece por video', () => {
  const q = { ...dic, fecha: '2026-12-05', filtroNutricionista: 'paola',
    legado: { dias: [cambio('2026-12-05', 'paola', [[600, 960]], 'presencial')] } };
  assert.deepEqual(hl({ ...q, modalidad: 'video' }), []);
  assert.ok(hl({ ...q, modalidad: 'presencial' }).length > 0);
});

test('solo video no se ofrece presencial', () => {
  const q = { ...dic, fecha: '2026-12-05', filtroNutricionista: 'paola',
    legado: { dias: [cambio('2026-12-05', 'paola', [[600, 960]], 'video')] } };
  assert.deepEqual(hl({ ...q, modalidad: 'presencial' }), []);
  assert.deepEqual(horas(hl({ ...q, modalidad: 'video' })), ['10:00', '11:00', '12:00', '14:00', '15:00']);
});

test('día cerrado: nadie, salvo la nutri con su propio cambio ese día', () => {
  const cerrado = { fecha: '2026-12-05', alcance: 'equipo', cerrado: true };
  const q = { ...dic, fecha: '2026-12-05', modalidad: 'presencial' };
  assert.deepEqual(hl({ ...q, legado: { dias: [cerrado] } }), []);
  const r = hl({ ...q, legado: { dias: [cerrado, cambio('2026-12-05', 'nico', [[600, 720]])] } });
  assert.deepEqual(r.map((h) => [h.hora, h.nutricionista_id]), [['10:00', 'nico'], ['11:00', 'nico']]);
});

test('almuerzo abierto y topes del día salen del dia', () => {
  const q = { ...dic, fecha: '2026-12-07', modalidad: 'video', filtroNutricionista: 'jussara' };
  assert.ok(!horas(hl(q)).includes('13:00'));
  assert.ok(horas(hl({ ...q, legado: { dias: [{ fecha: '2026-12-07', alcance: 'equipo', almuerzo_abierto: true }] } })).includes('13:00'));
  const una = [reserva({ inicio_utc: '2026-12-07T15:00:00Z', fecha_lima: '2026-12-07', nutricionista_id: 'nico', modalidad: 'video' })];
  const tope60 = { dias: [{ fecha: '2026-12-07', alcance: 'equipo', tope_equipo_min: 60 }] };
  assert.deepEqual(hl({ ...q, reservas: una, legado: tope60 }), []);
  assert.ok(hl({ ...q, reservas: una }).length > 0);
});

test('reservaCabe: cabe, fuera por un cambio y fuera por un bloqueo de Google', () => {
  const cita = (nutricionista_id, fecha, min, modalidad = 'presencial') => ({ id: 'x', nutricionista_id, modalidad, fecha_lima: fecha,
    inicio_utc: inicioUtcMin(fecha, min), duracion_min: 60 });
  const paola = cita('paola', '2026-12-05', 17 * 60);
  assert.equal(reservaCabe({ dia: diaLegado('2026-12-05', nutricionistas), nutricionistas, eventos: [], reserva: paola }), null);
  const corto = diaLegado('2026-12-05', nutricionistas, { dias: [cambio('2026-12-05', 'paola', [[600, 960]])] });
  assert.equal(reservaCabe({ dia: corto, nutricionistas, eventos: [], reserva: paola }), 'cambio');

  const jussara = cita('jussara', '2026-12-09', 10 * 60);
  const dia9 = diaLegado('2026-12-09', nutricionistas);
  assert.equal(reservaCabe({ dia: dia9, nutricionistas, eventos: [], reserva: jussara }), null);
  const bloqueo = [conHora('BLOQUEO', '2026-12-09T08:00:00-05:00', '2026-12-09T20:00:00-05:00')];
  assert.equal(reservaCabe({ dia: dia9, nutricionistas, eventos: bloqueo, reserva: jussara }), 'bloqueo');
  // Su propio evento (creado por el sistema) no la saca.
  const propio = [conHora('Paciente de ejemplo', '2026-12-09T10:00:00-05:00', '2026-12-09T11:00:00-05:00', { propio: true })];
  assert.equal(reservaCabe({ dia: dia9, nutricionistas, eventos: propio, reserva: jussara }), null);
});

test('un mismo objeto de evento que vuelve con otra hora cuenta con la hora nueva (no queda guardada la vieja)', () => {
  const ev = conHora('Reunión equipo', '2026-10-06T11:00:00-05:00', '2026-10-06T12:00:00-05:00');
  const a = horas(hl({ ...base, eventos: [ev], fecha: '2026-10-06', modalidad: 'presencial' }));
  assert.ok(!a.includes('11:00') && a.includes('15:00'));
  ev.desde = '2026-10-06T15:00:00-05:00';
  ev.hasta = '2026-10-06T16:00:00-05:00';
  const b = horas(hl({ ...base, eventos: [ev], fecha: '2026-10-06', modalidad: 'presencial' }));
  assert.ok(b.includes('11:00') && !b.includes('15:00'));
  // Y pasado a otro día ya no toca este.
  ev.desde = '2026-10-07T15:00:00-05:00';
  ev.hasta = '2026-10-07T16:00:00-05:00';
  assert.deepEqual(hl({ ...base, eventos: [ev], fecha: '2026-10-06', modalidad: 'presencial' }), hl({ ...base, fecha: '2026-10-06', modalidad: 'presencial' }));
});

test('un evento que solo toca el borde del día (termina justo al empezar la primera hora) no bloquea', () => {
  const ev = conHora('Reunión equipo', '2026-10-06T08:00:00-05:00', '2026-10-06T10:00:00-05:00');
  const r = horas(hl({ ...base, eventos: [ev], fecha: '2026-10-06', modalidad: 'presencial' }));
  assert.equal(r[0], '10:00');
  const tarde = conHora('Reunión equipo', '2026-10-06T19:30:00-05:00', '2026-10-06T21:00:00-05:00');
  assert.ok(!horas(hl({ ...base, eventos: [tarde], fecha: '2026-10-06', modalidad: 'presencial' })).includes('19:00'));
});
