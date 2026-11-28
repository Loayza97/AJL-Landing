import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';
import * as repo from '../reservas/repo.mjs';
import { inicioUtcMin, sumarDias } from '../reservas/tiempo.mjs';
import { validarCambio, fechaConMes } from '../reservas/cambios-disponibilidad.mjs';
import {
  handleDisponibilidad, handleSimular, handleGuardar, handleDeshacer, handleHistorial, MAX_CAMBIOS,
} from './equipo-disponibilidad.mjs';

// Lunes 30-nov-2026, 7:00 en Lima. El sáb 5-dic está dentro de la ventana de venta.
const AHORA = new Date('2026-11-30T12:00:00Z');
const env = {};
const ROMI = 'romi@ejemplo.pe';
const dentro = (email = ROMI) => async () => ({ ok: true, email, admin: false });
const fuera = async () => ({ ok: false });
const URL_BASE = 'https://x.test/api/equipo/disponibilidad';
const get = (ruta = '') => new Request(`${URL_BASE}${ruta}`);
const post = (ruta, cuerpo) => new Request(`${URL_BASE}${ruta}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo),
});

function deps(o = {}) {
  return {
    db: d1DePrueba(), ahora: () => AHORA, nutricionistas, acceso: dentro(),
    google: { listarEventos: async () => o.eventos ?? [] }, calendarioAvisos: true, ...o,
  };
}

// Una cita confirmada de un paciente de ejemplo (repo público: ningún dato real).
let n = 0;
async function cita(db, nutri, fecha, desdeMin, { duracion = 60, modalidad = 'video' } = {}) {
  const id = `c${++n}`;
  await repo.crearRetencion(db, {
    id, token: `t${id}`, producto: 'constancia', duracion_meses: 3, monto_centimos: 108000, peso_tope: 1,
    nutricionista_id: nutri, inicio_utc: inicioUtcMin(fecha, desdeMin), fecha_lima: fecha, modalidad,
    duracion_min: duracion, tope: 99999, topeNutri: 99999, ahora: AHORA,
  });
  await repo.guardarDatosYPagar(db, {
    reserva: await repo.reservaPorId(db, id),
    cliente: { nombre: 'Paciente de ejemplo', nombres: 'Paciente', apellido_paterno: 'De', apellido_materno: 'Ejemplo',
      fecha_nacimiento: '1990-01-01', tipo_documento: 'dni', dni: '00000000', whatsapp: '+51900000000', email: 'paciente@ejemplo.pe' },
    condicionesVersion: 'v', novedades: false, ahora: AHORA,
  });
  await db.prepare("UPDATE reservas SET estado = 'confirmada', retencion_hasta = NULL WHERE id = ?1").bind(id).run();
  return id;
}

const h = (hora, min = 0) => hora * 60 + min;
const SAB = '2026-12-05';
// Sábado 5-dic: Jussara 150, Nico 180 y Paola 90 minutos (420 de 480).
async function sabadoLleno(db) {
  for (const [nutri, hora, duracion] of [['jussara', 9, 60], ['jussara', 10, 60], ['jussara', 11, 30],
    ['nico', 9, 60], ['nico', 14, 60], ['nico', 15, 60], ['paola', 17, 60], ['paola', 18, 30]]) {
    await cita(db, nutri, SAB, h(hora), { duracion });
  }
}
// El mismo sábado, con una sola cita de Paola: la de 17:00, presencial.
async function sabadoConPaola(db) {
  for (const [nutri, hora] of [['jussara', 9], ['nico', 9], ['nico', 14]]) await cita(db, nutri, SAB, h(hora));
  return cita(db, 'paola', SAB, h(17), { modalidad: 'presencial' });
}

const PAOLA = { tipo: 'dia-nutri', fecha: SAB, nutricionistaId: 'paola', tramos: [[600, 960]], modalidad: 'video' };
const leer = async (res) => ({ status: res.status, body: await res.json() });
const mes = async (d, m = '2026-12') => leer(await handleDisponibilidad(get(`?mes=${m}`), env, d));
const diaDe = (body, fecha) => body.dias.find((x) => x.fecha === fecha);
const baseDelMes = async (d, fechas) => {
  const { body } = await mes(d);
  return Object.assign({}, ...fechas.map((f) => diaDe(body, f).base));
};

// ─── Acceso y validación ───

test('401 sin acceso en las cinco rutas', async () => {
  const d = deps({ acceso: fuera });
  const respuestas = [
    await handleDisponibilidad(get('?mes=2026-12'), env, d),
    await handleSimular(post('/simular', { cambios: [PAOLA] }), env, d),
    await handleGuardar(post('/guardar', { cambios: [PAOLA], base: {} }), env, d),
    await handleDeshacer(post('/deshacer', { lote: 'x' }), env, d),
    await handleHistorial(get('/historial'), env, d),
  ];
  for (const r of respuestas) {
    assert.equal(r.status, 401);
    assert.deepStrictEqual(await r.json(), { ok: false, error: 'Necesitas entrar con un correo autorizado del equipo.' });
  }
});

test('405 con el método equivocado', async () => {
  const d = deps();
  assert.equal((await handleDisponibilidad(post('', {}), env, d)).status, 405);
  assert.equal((await handleSimular(get('/simular'), env, d)).status, 405);
  assert.equal((await handleGuardar(get('/guardar'), env, d)).status, 405);
  assert.equal((await handleDeshacer(get('/deshacer'), env, d)).status, 405);
  assert.equal((await handleHistorial(post('/historial', {}), env, d)).status, 405);
});

test('400 con un cambio inválido, con el texto de validarCambio', async () => {
  const d = deps();
  const malo = { ...PAOLA, nutricionistaId: 'otra' };
  for (const [ruta, handler, extra] of [['/simular', handleSimular, {}], ['/guardar', handleGuardar, { base: {} }]]) {
    const r = await leer(await handler(post(ruta, { cambios: [PAOLA, malo], ...extra }), env, d));
    assert.deepStrictEqual(r, { status: 400, body: { ok: false, error: validarCambio(malo, nutricionistas) } });
    assert.match(r.body.error, /«otra»/);
  }
  const error = async (cambios, handler = handleSimular) => (await leer(await handler(post('/x', { cambios, base: {} }), env, d))).body.error;
  assert.equal(await error([]), 'No hay cambios que guardar.');
  assert.equal(await error('nada'), 'No hay cambios que guardar.');
  // Las palabras clave solo las apaga la migración (R14), ni en simular ni en guardar.
  const palabras = { tipo: 'ajuste', clave: 'palabras_clave', valor: false, valeDesde: '2026-12-01' };
  assert.match(await error([palabras]), /palabras clave/);
  assert.match(await error([palabras], handleGuardar), /palabras clave/);
  // Nada en el pasado (R18): ni un día ni un «vale desde» antes de hoy.
  assert.equal(await error([{ ...PAOLA, fecha: '2026-11-29' }]), 'El dom 29-nov ya pasó: no se puede cambiar.');
  assert.equal(await error([{ tipo: 'ajuste', clave: 'tope_equipo_sabado', valor: 420, valeDesde: '2026-11-29' }]),
    '«Vale desde» no puede ser antes de hoy.');
  // Hoy sí se puede.
  assert.equal((await handleSimular(post('/simular', { cambios: [{ ...PAOLA, fecha: '2026-11-30' }] }), env, d)).status, 200);
  assert.match(await error([{ ...PAOLA, fecha: '2028-02-01' }]), /^Solo se puede cambiar hasta el mar 4-ene-2028\.$/);
  assert.equal(await error(Array.from({ length: MAX_CAMBIOS + 1 }, (_, i) => ({ ...PAOLA, fecha: sumarDias('2026-12-01', i) }))),
    `Son demasiados cambios a la vez (más de ${MAX_CAMBIOS}). Guárdalos por partes.`);
  // La base tiene que ser { clave: id | null }.
  assert.equal((await handleGuardar(post('/guardar', { cambios: [PAOLA], base: ['x'] }), env, d)).status, 400);
  assert.equal((await handleGuardar(post('/guardar', { cambios: [PAOLA], base: { [`${SAB}|nutri|paola`]: 3 } }), env, d)).status, 400);
});

test('400 y no 500 con tipos raros en cualquier campo, en simular y en guardar', async () => {
  const d = deps();
  const raro = { toString: 1, valueOf: 1 };
  const casos = [
    { ...PAOLA, fecha: raro }, { ...PAOLA, nutricionistaId: raro }, { ...PAOLA, modalidad: raro }, { ...PAOLA, tramos: [[raro, raro]] },
    { tipo: raro }, raro, null, 5,
    { tipo: 'dia-equipo', fecha: SAB, topeEquipoMin: raro }, { tipo: 'dia-equipo', fecha: SAB, consultorio: [raro, raro] },
    { tipo: 'semana-nutri', nutricionistaId: 'nico', dia: raro, valeDesde: '2026-12-11', tramos: [], modalidad: null },
    { tipo: 'semana-nutri', nutricionistaId: 'nico', dia: 5, valeDesde: raro, tramos: [], modalidad: null },
    { tipo: 'semana-nutri', nutricionistaId: 'nico', dia: 5, valeDesde: '2026-12-11', tramos: [[660, 1080]], modalidad: 'video', cadaDosSemanas: raro },
    { tipo: 'ajuste', clave: raro, valor: 300, valeDesde: '2026-12-07' },
    { tipo: 'ajuste', clave: 'almuerzo', valor: [raro, raro], valeDesde: '2026-12-07' },
  ];
  for (const c of casos) {
    for (const [handler, ruta] of [[handleSimular, '/simular'], [handleGuardar, '/guardar']]) {
      const r = await leer(await handler(post(ruta, { cambios: [c], base: {} }), env, d));
      assert.equal(r.status, 400, `${ruta} ${JSON.stringify(c)}`);
      assert.equal(typeof r.body.error, 'string');
    }
  }
  // Un base con valores raros tampoco tumba guardar.
  for (const base of [raro, { [`${SAB}|nutri|paola`]: raro }, { toString: 'x' }, 'x']) {
    assert.equal((await handleGuardar(post('/guardar', { cambios: [PAOLA], base }), env, d)).status, 400, JSON.stringify(base));
  }
  assert.equal((await handleDeshacer(post('/deshacer', { lote: raro }), env, d)).status, 400);
});

// ─── El mes ───

test('GET mes de diciembre: 35 días del 2026-11-30 al 2027-01-03; el sáb 5 trae quedanMin 60', async () => {
  const d = deps();
  await sabadoLleno(d.db);
  const { status, body } = await mes(d);
  assert.equal(status, 200);
  assert.deepStrictEqual([body.ok, body.mes, body.desde, body.hasta, body.dias.length], [true, '2026-12', '2026-11-30', '2027-01-03', 35]);
  assert.deepStrictEqual(body.dias.map((x) => x.fecha).slice(0, 2), ['2026-11-30', '2026-12-01']);
  assert.equal(body.dias.at(-1).fecha, '2027-01-03');
  const sab = diaDe(body, SAB);
  assert.deepStrictEqual([sab.quedanMin, sab.agendadoMin, sab.topeEquipoMin, sab.fuera, sab.base, sab.seVendeDesde],
    [60, 420, 480, [], {}, null]);
  assert.deepStrictEqual(sab.nutris.map((x) => x.id), ['nico', 'paola', 'jussara']);
  assert.deepStrictEqual(body.nutricionistas, [
    { id: 'nico', nombre: 'Nico', color: '#2F6FB0' }, { id: 'paola', nombre: 'Paola', color: '#B0487A' },
    { id: 'jussara', nombre: 'Jussara', color: '#3F8F5A' }, { id: 'paolo', nombre: 'Paolo', color: '#C9822B' },
  ]);
  assert.equal(body.ultimoCambio, null);
  // Dentro de los 42 días de venta: se vende ya.
  assert.equal(diaDe(body, '2027-01-03').seVendeDesde, null);
});

test('GET mes: seVendeDesde, la semana tipo y los ajustes vigentes y programados', async () => {
  const d = deps();
  // Un ajuste que ya rige desde el 15-nov deja fuera al de la siembra (ya no vuelve a regir).
  await d.db.prepare(`INSERT INTO disp_ajustes (id, clave, valor, vale_desde, lote, creado_por, creado_en)
    VALUES ('a-nov', 'tope_nutri_semana', '270', '2026-11-15', 'l0', 'prueba', '2026-11-14T00:00:00.000Z')`).run();
  const viernes = { tipo: 'semana-nutri', nutricionistaId: 'nico', dia: 5, valeDesde: '2026-12-11', tramos: [[660, 1080]],
    modalidad: 'video', cadaDosSemanas: null };
  assert.equal((await handleGuardar(post('/guardar', { cambios: [viernes], base: {} }), env, d)).status, 200);

  const { body } = await mes(d, '2027-02');
  assert.deepStrictEqual([body.desde, body.hasta, body.dias.length], ['2027-02-01', '2027-02-28', 28]);
  // Hoy + 42 = 11-ene: el 15-feb se empieza a vender el 4-ene.
  assert.equal(diaDe(body, '2027-02-15').seVendeDesde, '2027-01-04');
  assert.equal(diaDe(body, '2027-02-15').quedanMin > 0, true);

  const { semana } = body;
  assert.deepStrictEqual(semana.porNutri.nico.filter((s) => s.dia === 5), [
    { id: 's-nico-5', claveBase: 'semana|nutri|nico|5|2026-01-01', dia: 5, valeDesde: '2026-01-01', vigente: true, tramos: [[660, 1200]],
      modalidad: 'video', cadaDosSemanas: null },
    { id: semana.porNutri.nico.find((s) => s.valeDesde === '2026-12-11').id, claveBase: 'semana|nutri|nico|5|2026-12-11', dia: 5,
      valeDesde: '2026-12-11', vigente: false, tramos: [[660, 1080]], modalidad: 'video', cadaDosSemanas: null },
  ]);
  assert.deepStrictEqual(semana.porNutri.nico.find((s) => s.dia === 6),
    { id: 's-nico-6', claveBase: 'semana|nutri|nico|6|2026-01-01', dia: 6, valeDesde: '2026-01-01', vigente: true, tramos: [[540, 1080]],
      modalidad: 'ambas', cadaDosSemanas: '2026-11-07' });
  assert.deepStrictEqual(semana.consultorio[1], { id: 's-consultorio-1', claveBase: 'semana|consultorio||1|2026-01-01', dia: 1,
    valeDesde: '2026-01-01', vigente: true, tramos: [[600, 1200]] });
  assert.deepStrictEqual(semana.ajustes[0], { id: 's-tope_equipo_semana', claveBase: 'ajuste|tope_equipo_semana|2026-01-01',
    clave: 'tope_equipo_semana', valor: 360, valeDesde: '2026-01-01', vigente: true });
  assert.deepStrictEqual(Object.keys(semana.porNutri), ['nico', 'paola', 'jussara', 'paolo']);
  assert.deepStrictEqual(semana.porNutri.paola.map((s) => s.dia), [1, 3, 5, 6]);
  assert.deepStrictEqual(semana.consultorio.map((s) => [s.dia, s.valeDesde, s.vigente, s.tramos]), [
    [0, '2026-01-01', true, []], [1, '2026-01-01', true, [[600, 1200]]], [2, '2026-01-01', true, [[600, 1200]]],
    [3, '2026-01-01', true, [[540, 1200]]], [4, '2026-01-01', true, [[600, 1200]]], [5, '2026-01-01', true, [[600, 1200]]],
    [6, '2026-01-01', true, [[540, 1140]]],
  ]);
  assert.deepStrictEqual(semana.ajustes.map((a) => [a.clave, a.valor, a.valeDesde, a.vigente]), [
    ['tope_equipo_semana', 360, '2026-01-01', true], ['tope_equipo_sabado', 480, '2026-01-01', true],
    ['tope_nutri_semana', 270, '2026-11-15', true], ['tope_nutri_sabado', 300, '2026-01-01', true],
    ['almuerzo', [780, 840], '2026-01-01', true], ['palabras_clave', true, '2026-01-01', true],
  ]);
  assert.deepStrictEqual(body.ultimoCambio, { por: ROMI, en: AHORA.toISOString(), nombre: 'Romi' });
});

test('GET mes: enero de 2026 no rompe con los días de diciembre de 2025', async () => {
  const d = deps();
  const { status, body } = await mes(d, '2026-01');
  assert.equal(status, 200);
  assert.deepStrictEqual([body.desde, body.hasta, body.dias.length], ['2025-12-29', '2026-02-01', 35]);
  assert.deepStrictEqual(body.dias[0], { fecha: '2025-12-29', sinDatos: true, pasado: true, base: {}, seVendeDesde: null, fuera: [] });
  assert.deepStrictEqual([body.dias[3].fecha, body.dias[3].sinDatos, body.dias[3].pasado], ['2026-01-01', undefined, true]);
  // Antes de la siembra no hay nada que mostrar; un mes mal escrito tampoco.
  assert.equal((await mes(d, '2025-12')).status, 400);
  for (const m of ['2026-13', '12-2026', '', '9999-12']) assert.equal((await mes(d, m)).status, 400, m);
  // Hasta el mes del último día que se puede cambiar (hoy + 400 días: 4-ene-2028).
  assert.equal((await mes(d, '2028-01')).status, 200);
  assert.deepStrictEqual(await mes(d, '2028-02'), { status: 400, body: { ok: false, error: 'Ese mes está demasiado lejos.' } });
});

test('GET mes: sin configuración o sin Google responde 503, nunca valores por defecto', async () => {
  const sinConfig = deps();
  await sinConfig.db.prepare('DELETE FROM disp_ajustes').run();
  const r = await mes(sinConfig);
  assert.deepStrictEqual(r, { status: 503, body: { ok: false, error: 'No pudimos leer la disponibilidad. Intenta en un momento.' } });
  const sinGoogle = deps({ google: { listarEventos: async () => { throw new Error('Google 500'); } } });
  assert.equal((await mes(sinGoogle)).status, 503);
  assert.equal((await handleSimular(post('/simular', { cambios: [PAOLA] }), env, sinConfig)).status, 503);
  assert.equal((await handleGuardar(post('/guardar', { cambios: [PAOLA], base: {} }), env, sinGoogle)).status, 503);
  // Nada se escribió.
  assert.equal((await sinGoogle.db.prepare('SELECT COUNT(*) n FROM disp_lotes').first()).n, 0);
});

// ─── Simular y guardar ───

test('simular el cambio de Paola: frases exactas y una cita fuera, la de 17:00', async () => {
  const d = deps();
  const id = await sabadoConPaola(d.db);
  const r = await leer(await handleSimular(post('/simular', { cambios: [PAOLA] }), env, d));
  assert.deepStrictEqual(r, { status: 200, body: {
    ok: true,
    frases: ['Al guardar, el sáb 5 la web ofrecerá a Paola solo por video, de 10:00 a 16:00.'],
    avisos: [],
    fuera: [{ reservaId: id, inicio: '2026-12-05T22:00:00Z', hora: '17:00', modalidad: 'presencial', paciente: 'Paciente de ejemplo',
      nutricionista: 'paola', whatsapp: '+51900000000', pasarAVideo: false }],
  } });
  // Simular no escribe nada.
  assert.equal((await d.db.prepare('SELECT COUNT(*) n FROM disp_dia WHERE fecha = ?1').bind(SAB).first()).n, 0);
});

test('simular: «Pasar a video» solo si la nutri sigue por video a esa hora', async () => {
  const d = deps();
  const id = await sabadoConPaola(d.db);
  // Paola en su horario de siempre, pero solo por video: la de 17:00 presencial queda fuera y cabe por video.
  const r = await leer(await handleSimular(post('/simular', { cambios: [{ ...PAOLA, tramos: [[600, 1140]] }] }), env, d));
  assert.deepStrictEqual(r.body.fuera.map((f) => [f.reservaId, f.pasarAVideo]), [[id, true]]);
  // Con un bloqueo suyo en Google a esa hora, ya no.
  const eventos = [{ titulo: 'Paola dentista', todoElDia: false, desde: inicioUtcMin(SAB, h(17)), hasta: inicioUtcMin(SAB, h(18)),
    propio: false, panel: false, bloquea: true, creador: null }];
  const conBloqueo = deps({ db: d.db, eventos });
  const r2 = await leer(await handleSimular(post('/simular', { cambios: [{ ...PAOLA, tramos: [[600, 1140]] }] }), env, conBloqueo));
  // Ya estaba fuera por el bloqueo: no la deja fuera este cambio.
  assert.deepStrictEqual(r2.body.fuera, []);
});

test('simular: las que ya estaban fuera no cuentan, y avisos del consultorio', async () => {
  const d = deps();
  await sabadoConPaola(d.db);
  const fueraYa = { tipo: 'dia-nutri', fecha: SAB, nutricionistaId: 'paola', tramos: [[480, 960]], modalidad: 'ambas' };
  const r = await leer(await handleSimular(post('/simular', { cambios: [fueraYa] }), env, d));
  assert.deepStrictEqual(r.body.avisos, ['El consultorio abre a las 9:00: ese día abrirá antes para Paola.']);
  assert.equal(r.body.fuera.length, 1);
  await handleGuardar(post('/guardar', { cambios: [fueraYa], base: {} }), env, d);
  // Sobre ese cambio, otro que también la deja fuera no la vuelve a contar.
  const base = await baseDelMes(d, [SAB]);
  const r2 = await leer(await handleSimular(post('/simular', { cambios: [{ ...PAOLA }], base }), env, d));
  assert.deepStrictEqual(r2.body.fuera, []);
});

test('guardar recalcula fuera: entre simular y guardar se confirma otra cita de Paola a las 18:00', async () => {
  const d = deps();
  await sabadoConPaola(d.db);
  assert.equal((await leer(await handleSimular(post('/simular', { cambios: [PAOLA] }), env, d))).body.fuera.length, 1);
  const base = await baseDelMes(d, [SAB]);
  const otra = await cita(d.db, 'paola', SAB, h(18), { modalidad: 'presencial' });
  const r = await leer(await handleGuardar(post('/guardar', { cambios: [PAOLA], base }), env, d));
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.match(r.body.lote, /^2026-11-30T12:00:00\.000Z-[0-9a-f]{8}$/);
  assert.deepStrictEqual(r.body.fuera.map((f) => [f.hora, f.modalidad, f.paciente]),
    [['17:00', 'presencial', 'Paciente de ejemplo'], ['18:00', 'presencial', 'Paciente de ejemplo']]);
  assert.equal(r.body.fuera[1].reservaId, otra);

  // Ya está en la web: el mes lo muestra con las dos por reprogramar.
  const sab = diaDe((await mes(d)).body, SAB);
  assert.deepStrictEqual(sab.nutris.find((x) => x.id === 'paola'),
    { id: 'paola', tramos: [[600, 960]], modalidad: 'video', cambio: true, agendadoMin: 120, libresMin: 300 });
  assert.deepStrictEqual(sab.fuera.map((f) => [f.motivo, f.nutricionistaId, f.hora, f.paciente, f.whatsapp, f.pasarAVideo]), [
    ['cambio', 'paola', '17:00', 'Paciente de ejemplo', '+51900000000', false],
    ['cambio', 'paola', '18:00', 'Paciente de ejemplo', '+51900000000', false]]);
  assert.deepStrictEqual(Object.keys(sab.base), [`${SAB}|nutri|paola`]);
});

test('guardar sin nada que cambiar no escribe un lote', async () => {
  const d = deps();
  const r = await leer(await handleGuardar(post('/guardar', {
    cambios: [{ tipo: 'dia-nutri-quitar', fecha: SAB, nutricionistaId: 'paola' }], base: {},
  }), env, d));
  assert.deepStrictEqual(r, { status: 200, body: { ok: true, lote: null, fuera: [] } });
});

test('409 con base vieja', async () => {
  const d = deps();
  const base = await baseDelMes(d, [SAB]);
  assert.equal((await handleGuardar(post('/guardar', { cambios: [PAOLA], base }), env, d)).status, 200);
  // Otra persona, con el mes que abrió antes, cambia a Nico ese mismo día.
  const nico = { tipo: 'dia-nutri', fecha: SAB, nutricionistaId: 'nico', tramos: [], modalidad: null };
  const r = await leer(await handleGuardar(post('/guardar', { cambios: [nico], base }), env, deps({ db: d.db, acceso: dentro('irene@ejemplo.pe') })));
  assert.deepStrictEqual(r, { status: 409, body: { ok: false, error: 'Alguien acaba de cambiar este día. Vuelve a abrirlo.' } });
  // Con la base nueva, sí.
  const nueva = await baseDelMes(d, [SAB]);
  assert.equal((await handleGuardar(post('/guardar', { cambios: [nico], base: nueva }), env, d)).status, 200);
});

test('semana tipo con la pantalla vieja: 409; con la base del mes, guarda', async () => {
  const d = deps();
  const viernes = { tipo: 'semana-nutri', nutricionistaId: 'nico', dia: 5, valeDesde: '2026-12-11', tramos: [[660, 1080]],
    modalidad: 'video', cadaDosSemanas: null };
  // Romi abre el mes antes de que Irene guarde.
  const vieja = (await mes(d)).body.semana;
  const irene = deps({ db: d.db, acceso: dentro('irene@ejemplo.pe') });
  assert.equal((await handleGuardar(post('/guardar', { cambios: [viernes], base: {} }), env, irene)).status, 200);
  // Con la pantalla vieja, la clave de esa versión no existía: no hay base para ella.
  const deVieja = Object.fromEntries(vieja.porNutri.nico.map((v) => [v.claveBase, v.id]));
  assert.equal(deVieja['semana|nutri|nico|5|2026-12-11'], undefined);
  const r = await leer(await handleGuardar(post('/guardar', { cambios: [{ ...viernes, tramos: [[600, 720]] }], base: deVieja }), env, d));
  assert.deepStrictEqual(r, { status: 409, body: { ok: false, error: 'Alguien acaba de cambiar este día. Vuelve a abrirlo.' } });
  // Con el mes recargado, la versión de Irene trae su clave y se reemplaza.
  const nueva = (await mes(d)).body.semana.porNutri.nico.find((v) => v.valeDesde === '2026-12-11');
  const ok = await leer(await handleGuardar(post('/guardar', { cambios: [{ ...viernes, tramos: [[600, 720]] }],
    base: { [nueva.claveBase]: nueva.id } }), env, d));
  assert.equal(ok.status, 200);
  // Las claves de la semana y de los ajustes pasan la validación de base; una mal escrita no.
  assert.equal((await handleGuardar(post('/guardar', { cambios: [viernes], base: { 'semana|nutri|nico|9|2026-12-11': null } }), env, d)).status, 400);
  assert.equal((await handleGuardar(post('/guardar', { cambios: [{ tipo: 'ajuste', clave: 'almuerzo', valor: null, valeDesde: '2026-12-07' }],
    base: { 'ajuste|almuerzo|2026-12-07': null } }), env, d)).status, 200);
});

test('semana tipo: fuera son las citas futuras desde «vale desde», no las de antes', async () => {
  const d = deps();
  const antes = await cita(d.db, 'nico', '2026-12-04', h(18)); // vie 4: todavía con su horario de siempre
  const despues = await cita(d.db, 'nico', '2026-12-11', h(18)); // vie 11: el cambio la deja fuera
  const lejos = await cita(d.db, 'nico', '2027-01-08', h(19)); // un viernes de enero, también
  await cita(d.db, 'nico', '2026-12-11', h(12)); // dentro del horario nuevo
  const viernes = { tipo: 'semana-nutri', nutricionistaId: 'nico', dia: 5, valeDesde: '2026-12-11', tramos: [[660, 1080]],
    modalidad: 'video', cadaDosSemanas: null };
  const r = await leer(await handleSimular(post('/simular', { cambios: [viernes] }), env, d));
  assert.deepStrictEqual(r.body.frases, ['Al guardar, desde el vie 11-dic la web ofrecerá a Nico los viernes de 11:00 a 18:00, solo por video.']);
  assert.deepStrictEqual(r.body.fuera.map((f) => f.reservaId), [despues, lejos]);
  assert.equal(r.body.fuera.some((f) => f.reservaId === antes), false);
  // El aviso exacto del spec cuando ya hay una versión programada después.
  await handleGuardar(post('/guardar', { cambios: [viernes], base: {} }), env, d);
  const r2 = await leer(await handleSimular(post('/simular', { cambios: [{ ...viernes, valeDesde: '2026-12-07' }] }), env, d));
  assert.deepStrictEqual(r2.body.avisos,
    ['Los viernes de Nico ya tienen un cambio desde el vie 11-dic. Este vale del 7 al 10-dic; desde el 11 manda el otro.']);
  // Un tope más bajo no deja citas fuera (las citas ya agendadas no se miran contra el tope).
  const tope = { tipo: 'ajuste', clave: 'tope_nutri_semana', valor: 60, valeDesde: '2026-12-01' };
  assert.deepStrictEqual((await leer(await handleGuardar(post('/guardar', { cambios: [tope], base: {} }), env, d))).body.fuera, []);
});

test('un rango largo «del … al …» se guarda en un solo lote y se deshace entero', async () => {
  const d = deps();
  const fechas = Array.from({ length: MAX_CAMBIOS }, (_, i) => sumarDias('2026-12-01', i));
  const cambios = fechas.map((fecha) => ({ ...PAOLA, fecha }));
  const r = await leer(await handleGuardar(post('/guardar', { cambios, base: {} }), env, d));
  assert.equal(r.status, 200);
  const { n } = await d.db.prepare('SELECT COUNT(*) n FROM disp_dia WHERE lote = ?1 AND anulado_en IS NULL').bind(r.body.lote).first();
  assert.equal(n, MAX_CAMBIOS);
  const [h0] = (await leer(await handleHistorial(get('/historial'), env, d))).body.cambios;
  assert.equal(h0.frase, `Paola del mar 1-dic al ${fechaConMes(fechas.at(-1))}: solo por video, de 10:00 a 16:00.`);
  assert.deepStrictEqual(await leer(await handleDeshacer(post('/deshacer', { lote: r.body.lote }), env, d)), { status: 200, body: { ok: true } });
  assert.equal((await d.db.prepare('SELECT COUNT(*) n FROM disp_dia WHERE anulado_en IS NULL AND lote = ?1').bind(r.body.lote).first()).n, 0);
});

// ─── Deshacer e historial ───

test('deshacer', async () => {
  const d = deps();
  const { body } = await leer(await handleGuardar(post('/guardar', { cambios: [PAOLA], base: {} }), env, d));
  const irene = deps({ db: d.db, acceso: dentro('irene@ejemplo.pe'), ahora: () => new Date('2026-11-30T12:05:00Z') });
  assert.deepStrictEqual(await leer(await handleDeshacer(post('/deshacer', { lote: body.lote }), env, irene)), { status: 200, body: { ok: true } });
  const sab = diaDe((await mes(d)).body, SAB);
  assert.deepStrictEqual([sab.base, sab.nutris.find((x) => x.id === 'paola').cambio], [{}, false]);
  // El último cambio es el deshacer, de quien deshizo.
  assert.deepStrictEqual((await mes(d)).body.ultimoCambio, { por: 'irene@ejemplo.pe', en: '2026-11-30T12:05:00.000Z', nombre: 'Irene' });
  // Con su nombre en /panel/usuarios/, sale ese nombre.
  await d.db.prepare("INSERT INTO equipo_usuarios (email, nombre, creado_por, creado_en) VALUES ('irene@ejemplo.pe', 'Irene Q.', 'x', 'y')").run();
  assert.equal((await mes(d)).body.ultimoCambio.nombre, 'Irene Q.');
  // Dos veces, o un lote que no existe: 404.
  assert.deepStrictEqual(await leer(await handleDeshacer(post('/deshacer', { lote: body.lote }), env, d)),
    { status: 404, body: { ok: false, error: 'Ese cambio ya no está: ya se deshizo o no existe.' } });
  assert.equal((await handleDeshacer(post('/deshacer', { lote: 'siembra-2026-11' }), env, d)).status, 404);
  assert.equal((await handleDeshacer(post('/deshacer', {}), env, d)).status, 400);
});

test('deshacer un cambio que otro ya reemplazó: 409', async () => {
  const d = deps();
  const a = (await leer(await handleGuardar(post('/guardar', { cambios: [PAOLA], base: {} }), env, d))).body;
  const cierre = { tipo: 'dia-equipo', fecha: SAB, cerrado: true };
  const b = (await leer(await handleGuardar(post('/guardar', { cambios: [cierre], base: await baseDelMes(d, [SAB]) }), env, d))).body;
  assert.deepStrictEqual(await leer(await handleDeshacer(post('/deshacer', { lote: a.lote }), env, d)), { status: 409, body: {
    ok: false, error: 'Este cambio ya no se puede deshacer: después se guardó otro sobre el mismo día. Deshaz primero el más reciente.',
  } });
  assert.equal((await handleDeshacer(post('/deshacer', { lote: b.lote }), env, d)).status, 200);
  assert.equal((await handleDeshacer(post('/deshacer', { lote: a.lote }), env, d)).status, 200);
});

test('historial con por igual al correo del acceso, frase y deshecho', async () => {
  const d = deps();
  // Romi tiene nombre en equipo_usuarios; Irene no (secreto del equipo): lo de antes de la @, con mayúscula.
  await d.db.prepare("INSERT INTO equipo_usuarios (email, nombre, creado_por, creado_en) VALUES (?1, 'Romina', 'x', 'y')").bind(ROMI).run();
  const a = (await leer(await handleGuardar(post('/guardar', { cambios: [PAOLA], base: {} }), env, d))).body;
  const irene = deps({ db: d.db, acceso: dentro('irene@ejemplo.pe'), ahora: () => new Date('2026-11-30T12:10:00Z') });
  const cierre = { tipo: 'dia-equipo', fecha: '2026-12-24', cerrado: true };
  const b = (await leer(await handleGuardar(post('/guardar', { cambios: [cierre], base: {} }), env, irene))).body;
  await handleDeshacer(post('/deshacer', { lote: b.lote }), env, irene);

  const r = await leer(await handleHistorial(get('/historial'), env, d));
  assert.deepStrictEqual(r, { status: 200, body: { ok: true, siguiente: null, cambios: [
    { lote: b.lote, orden: 2, por: 'irene@ejemplo.pe', porNombre: 'Irene', en: '2026-11-30T12:10:00.000Z', frase: 'Se cerró el jue 24-dic.',
      deshecho: true, deshechoPor: 'irene@ejemplo.pe', deshechoPorNombre: 'Irene', deshechoEn: '2026-11-30T12:10:00.000Z' },
    { lote: a.lote, orden: 1, por: ROMI, porNombre: 'Romina', en: AHORA.toISOString(), frase: 'Paola el sáb 5-dic: solo por video, de 10:00 a 16:00.',
      deshecho: false, deshechoPor: null, deshechoPorNombre: null, deshechoEn: null },
  ] } });
  // Paginar: de a uno, con el orden del último.
  const p1 = (await leer(await handleHistorial(get('/historial?limite=1'), env, d))).body;
  assert.deepStrictEqual([p1.cambios.map((c) => c.lote), p1.siguiente], [[b.lote], 2]);
  const p2 = (await leer(await handleHistorial(get(`/historial?limite=1&antes=${p1.siguiente}`), env, d))).body;
  assert.deepStrictEqual([p2.cambios.map((c) => c.lote), p2.siguiente], [[a.lote], 1]);
  const p3 = (await leer(await handleHistorial(get('/historial?limite=1&antes=1'), env, d))).body;
  assert.deepStrictEqual(p3, { ok: true, cambios: [], siguiente: null });
  for (const q of ['?antes=x', '?antes=0', '?limite=0', '?limite=500']) {
    assert.equal((await handleHistorial(get(`/historial${q}`), env, d)).status, 400, q);
  }
});

// ─── Avisos en Google Calendar ───

// Un Google falso en memoria con lo que usan los avisos. `cae` hace fallar todo.
function googleAvisos() {
  const eventos = new Map();
  const g = {
    eventos, cae: false,
    vivos: () => [...eventos.values()].filter((e) => !e.cancelado),
    listarEventos: async () => [],
    crearAviso: async (a) => {
      if (g.cae) throw new Error('Google events.insert (aviso) 500');
      if (eventos.has(a.id)) return { id: a.id, existia: true };
      eventos.set(a.id, { ...a, cancelado: false });
      return { id: a.id, existia: false };
    },
    leerAviso: async (id) => {
      const e = eventos.get(id);
      return e ? { cancelado: e.cancelado, titulo: e.titulo, panel: true, cambioId: e.cambioId } : null;
    },
    actualizarAviso: async (id, { titulo }) => { eventos.get(id).titulo = titulo; return { id }; },
    eliminarEvento: async (id) => {
      if (g.cae) throw new Error('Google events.delete 500');
      const e = eventos.get(id);
      if (!e) return 'no-existe';
      if (e.cancelado) return 'ya-borrado';
      e.cancelado = true;
      return 'borrado';
    },
  };
  return g;
}
// Lo que el handler deja en segundo plano (en producción, ctx.waitUntil).
const segundoPlano = () => {
  const tareas = [];
  const f = (p) => { tareas.push(p); };
  f.tareas = tareas;
  f.esperar = () => Promise.all(tareas);
  return f;
};

test('guardar escribe el aviso en Google en segundo plano; el mes dice si queda alguno pendiente', async () => {
  const google = googleAvisos();
  const enSegundoPlano = segundoPlano();
  const d = deps({ google, enSegundoPlano });
  assert.equal((await mes(d)).body.avisosPendientes, false);
  const { status } = await leer(await handleGuardar(post('/guardar', { cambios: [PAOLA], base: {} }), env, d));
  assert.equal(status, 200);
  assert.equal(enSegundoPlano.tareas.length, 1);
  assert.equal((await mes(d)).body.avisosPendientes, true);
  await enSegundoPlano.esperar();
  assert.deepStrictEqual(google.vivos().map((e) => [e.fecha, e.titulo]), [[SAB, 'Paola · solo video 10–16 (panel)']]);
  assert.equal((await mes(d)).body.avisosPendientes, false);
});

test('deshacer borra el aviso en segundo plano', async () => {
  const google = googleAvisos();
  const enSegundoPlano = segundoPlano();
  const d = deps({ google, enSegundoPlano });
  const { body } = await leer(await handleGuardar(post('/guardar', { cambios: [PAOLA], base: {} }), env, d));
  await enSegundoPlano.esperar();
  assert.equal((await handleDeshacer(post('/deshacer', { lote: body.lote }), env, d)).status, 200);
  assert.equal(enSegundoPlano.tareas.length, 2);
  await enSegundoPlano.esperar();
  assert.equal(google.vivos().length, 0);
  assert.equal((await mes(d)).body.avisosPendientes, false);
});

test('si Google falla, el cambio se guarda igual y el aviso queda pendiente', async () => {
  const google = googleAvisos();
  google.cae = true;
  const enSegundoPlano = segundoPlano();
  const d = deps({ google, enSegundoPlano });
  const r = await leer(await handleGuardar(post('/guardar', { cambios: [PAOLA], base: {} }), env, d));
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  await enSegundoPlano.esperar(); // no rechaza
  assert.equal((await mes(d)).body.avisosPendientes, true);
  assert.equal(diaDe((await mes(d)).body, SAB).nutris.find((x) => x.id === 'paola').cambio, true);
});

test('si los avisos fallan del todo (ni D1), guardar y deshacer responden igual', async () => {
  const enSegundoPlano = segundoPlano();
  const d = deps({ google: googleAvisos(), enSegundoPlano });
  const real = d.db.prepare.bind(d.db);
  d.db.prepare = (sql) => (sql.includes('google_pendiente = 1 ') ? { bind: () => ({ all: async () => { throw new Error('D1 caído'); } }) } : real(sql));
  const { status, body } = await leer(await handleGuardar(post('/guardar', { cambios: [PAOLA], base: {} }), env, d));
  assert.equal(status, 200);
  assert.equal((await handleDeshacer(post('/deshacer', { lote: body.lote }), env, d)).status, 200);
  await enSegundoPlano.esperar();
  // Sin segundo plano (scripts, pruebas) no se intenta nada y tampoco falla.
  const sin = deps();
  assert.equal((await handleGuardar(post('/guardar', { cambios: [PAOLA], base: {} }), env, sin)).status, 200);
});

test('guardar sin nada que cambiar no dispara los avisos', async () => {
  const enSegundoPlano = segundoPlano();
  const d = deps({ google: googleAvisos(), enSegundoPlano });
  const r = await leer(await handleGuardar(post('/guardar', { cambios: [{ tipo: 'dia-nutri-quitar', fecha: SAB, nutricionistaId: 'paola' }], base: {} }), env, d));
  assert.equal(r.body.lote, null);
  assert.equal(enSegundoPlano.tareas.length, 0);
});

test('el GET del mes reintenta en segundo plano los avisos pendientes, y solo si hay', async () => {
  const google = googleAvisos();
  const enSegundoPlano = segundoPlano();
  const d = deps({ google, enSegundoPlano });
  await mes(d);
  assert.equal(enSegundoPlano.tareas.length, 0);
  google.cae = true;
  await handleGuardar(post('/guardar', { cambios: [PAOLA], base: {} }), env, d);
  await enSegundoPlano.esperar();
  google.cae = false;
  const antes = enSegundoPlano.tareas.length;
  assert.equal((await mes(d)).body.avisosPendientes, true);
  assert.equal(enSegundoPlano.tareas.length, antes + 1);
  await enSegundoPlano.esperar();
  assert.equal(google.vivos().length, 1);
  assert.equal((await mes(d)).body.avisosPendientes, false);
  assert.equal(enSegundoPlano.tareas.length, antes + 1);
});

test('simular avisa cuando una palabra clave de Google (mientras se lean) manda sobre el cambio', async () => {
  const eventos = [{ titulo: 'Paola no viene', todoElDia: true, desde: SAB, hasta: '2026-12-06', creador: 'Irene', propio: false, bloquea: true, panel: false }];
  const d = deps({ eventos });
  const r = await (await handleSimular(post('/simular', { cambios: [
    { tipo: 'dia-nutri', fecha: SAB, nutricionistaId: 'paola', tramos: [[h(10), h(16)]], modalidad: 'video' }] }), env, d)).json();
  assert.equal(r.ok, true);
  assert.deepEqual(r.avisos, ['Google Calendar saca a Paola el sáb 5 («Paola no viene»): mientras siga en el calendario, la web no la ofrece ese día aunque guardes.']);
  // Sin el evento, ningún aviso.
  const sin = await (await handleSimular(post('/simular', { cambios: [
    { tipo: 'dia-nutri', fecha: SAB, nutricionistaId: 'paola', tramos: [[h(10), h(16)]], modalidad: 'video' }] }), env, deps())).json();
  assert.deepEqual(sin.avisos, []);
});

test('simular de la semana tipo: avisa de las palabras clave de Google en sus fechas siguientes (hasta la ventana de venta)', async () => {
  const eventos = [
    { titulo: 'Nico no viene', todoElDia: true, desde: '2026-12-18', hasta: '2026-12-19', creador: 'Irene', propio: false, bloquea: true, panel: false },
    { titulo: 'Feriado', todoElDia: true, desde: '2026-12-25', hasta: '2026-12-26', creador: 'Irene', propio: false, bloquea: true, panel: false },
  ];
  const cambio = { tipo: 'semana-nutri', nutricionistaId: 'nico', dia: 5, valeDesde: '2026-12-11', tramos: [[h(11), h(18)]], modalidad: 'video', cadaDosSemanas: null };
  const pedidos = [];
  const d = deps({ eventos });
  d.google = { listarEventos: async (a, b) => { pedidos.push([a, b]); return eventos; } };
  const r = await (await handleSimular(post('/simular', { cambios: [cambio] }), env, d)).json();
  assert.equal(r.ok, true);
  assert.deepEqual(r.frases, ['Al guardar, desde el vie 11-dic la web ofrecerá a Nico los viernes de 11:00 a 18:00, solo por video.']);
  // El feriado del 25 no se avisa: manda sobre la semana tipo, como siempre.
  assert.deepEqual(r.avisos, ['Google Calendar saca a Nico el vie 18 («Nico no viene»): mientras siga en el calendario, la web no la ofrece ese día aunque guardes.']);
  // Lo leído llega hasta el fin de la ventana de venta (hoy + 42 días), no solo hasta el «vale desde».
  assert.ok(pedidos.at(-1)[1] >= inicioUtcMin(sumarDias('2026-11-30', 42), 0), JSON.stringify(pedidos));
  // Un cambio de un día de Nico el 18 manda sobre la semana: ahí ya no hay nada que avisar.
  const otro = deps({ eventos });
  await handleGuardar(post('/guardar', { cambios: [{ tipo: 'dia-nutri', fecha: '2026-12-18', nutricionistaId: 'nico', tramos: [[h(11), h(13)]], modalidad: 'video' }],
    base: await baseDelMes(otro, ['2026-12-18']) }), env, otro);
  const r2 = await (await handleSimular(post('/simular', { cambios: [cambio] }), env, otro)).json();
  assert.deepEqual(r2.avisos, []);
});

test('sin permiso para escribir en el calendario (versión de prueba): guardar y deshacer no tocan Google y el mes no marca pendientes', async () => {
  const google = googleAvisos();
  const tocadas = [];
  for (const m of ['crearAviso', 'leerAviso', 'actualizarAviso', 'eliminarEvento']) google[m] = async () => { tocadas.push(m); throw new Error(m); };
  const enSegundoPlano = segundoPlano();
  const d = deps({ google, enSegundoPlano, calendarioAvisos: false });
  const r = await leer(await handleGuardar(post('/guardar', { cambios: [PAOLA], base: {} }), env, d));
  assert.equal(r.status, 200);
  // Guardar sigue igual: el cambio vale.
  const { body } = await mes(d);
  assert.equal(diaDe(body, SAB).nutris.find((x) => x.id === 'paola').cambio, true);
  assert.equal(body.avisosPendientes, false);
  assert.equal(body.avisosCalendario, false);
  assert.equal((await d.db.prepare('SELECT COUNT(*) n FROM disp_dia WHERE google_pendiente = 1').first()).n, 1);
  assert.equal((await handleDeshacer(post('/deshacer', { lote: r.body.lote }), env, d)).status, 200);
  assert.equal((await mes(d)).body.avisosPendientes, false);
  assert.equal(enSegundoPlano.tareas.length, 0);
  assert.deepStrictEqual(tocadas, []);
});

test('con permiso, el mes lo dice: avisosCalendario true', async () => {
  assert.equal((await mes(deps())).body.avisosCalendario, true);
});
