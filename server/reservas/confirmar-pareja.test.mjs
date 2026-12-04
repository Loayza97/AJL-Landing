// Plan Parejas, tarea 5: confirmar las dos citas con un solo pago, avisos y reubicar el bloque.
// Datos de prueba, inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from './d1-prueba.mjs';
import * as repo from './repo.mjs';
import * as sus from '../suscripciones/repo.mjs';
import { procesarPago } from './confirmar.mjs';
import { procesarCobro } from '../suscripciones/procesar.mjs';
import { handleEstado, handleReubicar } from '../handlers/reservas.mjs';
import { correoCompraPareja, correoConfirmacion } from './correos.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';

const t0 = new Date('2026-10-05T15:00:00Z');
const env = { NEWSLETTER_FROM: 'AJL <hola@ajlnutricion.com>', NOTIFICATION_EMAIL: 'equipo@x.pe', PUBLIC_SITE_URL: 'https://www.ajlnutricion.com',
  CORREOS_EQUIPO: JSON.stringify({ nico: 'n@x.pe', romina: 'r@x.pe', irene: 'i@x.pe', alejandro: 'a@x.pe' }) };
const FIJAS = ['a@x.pe', 'i@x.pe', 'n@x.pe', 'r@x.pe'];

// 16:00 y 17:00 de Lima (UTC-5), martes 6-oct-2026, Nico, presencial.
const INICIO_A = '2026-10-06T21:00:00Z';
const INICIO_B = '2026-10-06T22:00:00Z';

const ANA = { nombre: 'Ana Prueba Uno', nombres: 'Ana', apellido_paterno: 'Prueba', apellido_materno: 'Uno', whatsapp: '900000001',
  email: 'ana@ejemplo.pe', dni: '11111111', tipo_documento: 'dni', fecha_nacimiento: '1990-05-04' };
const BETO = { nombre: 'Beto Prueba Dos', nombres: 'Beto', apellido_paterno: 'Prueba', apellido_materno: 'Dos', whatsapp: '900000002',
  email: 'beto@ejemplo.pe', dni: '22222222', tipo_documento: 'dni', fecha_nacimiento: '1991-06-07' };
const CARLA = { nombres: 'Carla', apellido_paterno: 'Prueba', apellido_materno: '', tipo_documento: 'dni', documento: '33333333',
  email: 'carla@ejemplo.pe', whatsapp: '900000003' };
const comoPagador = (p) => ({ nombres: p.nombres, apellido_paterno: p.apellido_paterno, apellido_materno: p.apellido_materno,
  tipo_documento: p.tipo_documento, documento: p.dni, email: p.email, whatsapp: p.whatsapp });

async function preparar({ pagos = {}, cobros = {}, eventosCalendario = [], forma = 'completo', quienPaga = 'p1' } = {}) {
  const db = d1DePrueba();
  const correos = [];
  const creados = [];
  const eliminados = [];
  let reloj = t0;
  const deps = {
    db, nutricionistas,
    ahora: () => reloj,
    sendEmail: async (m) => { correos.push(m); return true; },
    google: {
      listarEventos: async () => eventosCalendario,
      eliminarEvento: async (id) => { eliminados.push(id); },
      crearEvento: async (e) => { creados.push(e); return { id: `ev${creados.length}`, meet: null }; },
    },
    mp: {
      obtenerPago: async (id) => pagos[id],
      obtenerCobroSuscripcion: async (id) => cobros[id],
      obtenerSuscripcion: async () => null,
      cancelarSuscripcion: async () => ({}),
      desactivarPlan: async () => ({}),
    },
  };
  const monto = forma === 'mensual' ? 32500 : 97500;
  const comun = { producto: 'pareja_constancia', duracion_meses: 3, monto_centimos: monto, peso_tope: 1, nutricionista_id: 'nico',
    fecha_lima: '2026-10-06', modalidad: 'presencial', duracion_min: 60, forma_pago: forma, pareja_id: 'A' };
  const res = await repo.crearRetencionPareja(db, {
    a: { ...comun, id: 'A', token: 'tokA', inicio_utc: INICIO_A, pareja_orden: 1 },
    b: { ...comun, id: 'B', token: 'tokB', inicio_utc: INICIO_B, pareja_orden: 2 },
    minutosBloque: 120, tope: 9999, topeNutri: 9999, ahora: t0,
  });
  assert.equal(res.ok, true);
  const [a, b] = await repo.reservasDePareja(db, 'A');
  const pagador = quienPaga === 'otro' ? CARLA : comoPagador(quienPaga === 'p2' ? BETO : ANA);
  assert.equal(await repo.guardarDatosPareja(db, { a, b, pacientes: [ANA, BETO], pagador, quienPaga, condicionesVersion: 'v', novedades: false, ahora: t0 }), true);
  if (forma === 'mensual') {
    await sus.crear(db, { id: 's1', token: 'ts', reserva_id: 'A', producto: 'pareja_constancia', duracion_meses: 3, cuota_centimos: 65000,
      precio_mes_centimos: 84000, personas: 2, estado: 'pendiente', nombre: [pagador.nombres, pagador.apellido_paterno].join(' '),
      email: pagador.email, dni: pagador.documento, whatsapp: pagador.whatsapp, mp_preapproval_id: 'pre1', creado_en: t0.toISOString() });
  }
  return { db, deps, correos, creados, eliminados, mover: (min) => { reloj = new Date(t0.getTime() + min * 60000); } };
}
const aprobado = (o = {}) => ({ id: 555, status: 'approved', external_reference: 'A', transaction_amount: 1950, currency_id: 'PEN', payment_method_id: 'visa', ...o });
const estados = async (db) => (await repo.reservasDePareja(db, 'A')).map((r) => r.estado);
const para = (correos, to) => correos.filter((c) => (Array.isArray(c.to) ? c.to.includes(to) : c.to === to));
const avisosEquipo = (correos) => correos.filter((c) => Array.isArray(c.to));

test('pago aprobado de 195000: las dos confirmadas, 2 eventos, 2 confirmaciones, 1 comprobante y 1 aviso al equipo', async () => {
  const { db, deps, correos, creados } = await preparar({ pagos: { 555: aprobado() } });
  assert.deepEqual(await procesarPago(deps, env, '555'), { estado: 'confirmada' });
  const [a, b] = await repo.reservasDePareja(db, 'A');
  assert.deepEqual([a.estado, b.estado], ['confirmada', 'confirmada']);
  assert.deepEqual([a.retencion_hasta, b.retencion_hasta], [null, null]);
  assert.deepEqual([a.google_event_id, b.google_event_id], ['ev1', 'ev2']);
  // Un evento por reserva, cada uno con su paciente invitado y su hora.
  assert.equal(creados.length, 2);
  assert.deepEqual(creados.map((e) => [e.invitado.email, e.inicioUtc]),
    [['ana@ejemplo.pe', INICIO_A], ['beto@ejemplo.pe', INICIO_B]]);
  // Cada paciente, su confirmación (sin monto) con quién va seguida.
  const confAna = para(correos, 'ana@ejemplo.pe').filter((c) => /Tu primera sesión/.test(c.subject));
  const confBeto = para(correos, 'beto@ejemplo.pe').filter((c) => /Tu primera sesión/.test(c.subject));
  assert.equal(confAna.length, 1);
  assert.equal(confBeto.length, 1);
  assert.match(confAna[0].html, /Tu sesión va seguida de la de Beto/);
  assert.match(confBeto[0].html, /Tu sesión va seguida de la de Ana/);
  assert.doesNotMatch(confAna[0].html, /S\/\s?\d/);
  // Quien paga (Ana), un comprobante de la compra con las dos citas y el total.
  const compra = correos.filter((c) => /Tu compra/.test(c.subject));
  assert.equal(compra.length, 1);
  assert.equal(compra[0].to, 'ana@ejemplo.pe');
  assert.match(compra[0].html, /Ana/);
  assert.match(compra[0].html, /Beto/);
  assert.match(compra[0].html, /S\/1\.950/);
  assert.doesNotMatch(compra[0].html, /suscripcion\/cancelar/);
  // El equipo: un solo correo de reserva pagada y un solo aviso (con los dos).
  const equipo = para(correos, 'equipo@x.pe');
  assert.equal(equipo.length, 1);
  assert.match(equipo[0].html, /Ana Prueba Uno/);
  assert.match(equipo[0].html, /Beto Prueba Dos/);
  assert.match(equipo[0].html, /S\/1950/);
  const avisos = avisosEquipo(correos);
  assert.equal(avisos.length, 1);
  assert.deepEqual([...avisos[0].to].sort(), FIJAS);
  assert.match(avisos[0].html, /Ana Prueba Uno/);
  assert.match(avisos[0].html, /Beto Prueba Dos/);
  assert.match(avisos[0].subject, /^Nuevas citas: Ana Prueba Uno y Beto Prueba Dos \(pareja\)/);
  assert.equal(correos.length, 5);
});

test('el mismo pago procesado dos veces (webhook y /estado): un solo juego de correos y eventos', async () => {
  const { db, deps, correos, creados } = await preparar({ pagos: { 555: aprobado() } });
  const estado = (token) => handleEstado(new Request(`https://x.test/api/reservas/estado?r=${token}&payment_id=555`), env, deps);
  const [r1, r2] = await Promise.all([procesarPago(deps, env, '555'), estado('tokA')]);
  assert.deepEqual(r1, { estado: 'confirmada' });
  assert.equal((await r2.json()).estado, 'confirmada');
  await procesarPago(deps, env, '555');
  assert.deepEqual(await estados(db), ['confirmada', 'confirmada']);
  assert.equal(creados.length, 2);
  assert.equal(correos.length, 5);
});

test('confirmarPareja: el segundo que llega recibe ya_confirmada y no toca nada', async () => {
  const { db } = await preparar();
  const topes = { tope: 9999, topeNutri: 9999, ahora: t0 };
  const [x, y] = await Promise.all([repo.confirmarPareja(db, { aId: 'A', ...topes }), repo.confirmarPareja(db, { aId: 'A', ...topes })]);
  assert.deepEqual([x, y].sort(), ['ok', 'ya_confirmada']);
  assert.deepEqual(await estados(db), ['confirmada', 'confirmada']);
});

test('pago aprobado por 97500 en una pareja de 195000: no confirma y avisa como hoy un monto distinto', async () => {
  const { db, deps, correos, creados } = await preparar({ pagos: { 555: aprobado({ transaction_amount: 975 }) } });
  assert.deepEqual(await procesarPago(deps, env, '555'), { estado: 'monto_invalido' });
  assert.deepEqual(await estados(db), ['pagando', 'pagando']);
  assert.equal(creados.length, 0);
  assert.equal(correos.length, 1);
  assert.equal(correos[0].to, 'equipo@x.pe');
  assert.equal(correos[0].subject, 'Reservas web: Pago con monto distinto');
  assert.match(correos[0].html, /se esperaba 1950 PEN/);
});

test('la hora se tomó mientras pagaba: las dos pagada_sin_hora', async () => {
  const { db, deps, correos, creados, mover } = await preparar({ pagos: { 555: aprobado() } });
  mover(40);
  // Otra nutricionista toma el consultorio en la segunda hora del bloque.
  await repo.crearRetencion(db, { id: 'otro', token: 'tok2', producto: 'basico', duracion_meses: 1, monto_centimos: 25000, peso_tope: 1,
    nutricionista_id: 'jussara', inicio_utc: INICIO_B, fecha_lima: '2026-10-06', modalidad: 'presencial', tope: 9999, topeNutri: 9999, ahora: deps.ahora() });
  assert.deepEqual(await procesarPago(deps, env, '555'), { estado: 'pagada_sin_hora' });
  assert.deepEqual(await estados(db), ['pagada_sin_hora', 'pagada_sin_hora']);
  assert.equal(creados.length, 0);
  // Quien pagó elige otra vez el bloque entero, con el token de la reserva 1.
  const alPagador = para(correos, 'ana@ejemplo.pe');
  assert.equal(alPagador.length, 1);
  assert.match(alPagador[0].html, /\/reservar\/reubicar\/\?r=tokA/);
  assert.equal(para(correos, 'beto@ejemplo.pe').length, 0);
  assert.equal(para(correos, 'equipo@x.pe').length, 1);
  // Un segundo aviso del mismo pago no repite los correos.
  await procesarPago(deps, env, '555');
  assert.equal(correos.length, 2);
});

test('la retención venció pero el bloque sigue libre: confirma las dos', async () => {
  const { db, deps, mover } = await preparar({ pagos: { 555: aprobado() } });
  mover(40);
  await repo.crearRetencion(db, { id: 'x', token: 'tx', producto: 'basico', duracion_meses: 1, monto_centimos: 25000, peso_tope: 1,
    nutricionista_id: 'paolo', inicio_utc: '2026-10-07T19:00:00Z', fecha_lima: '2026-10-07', modalidad: 'presencial', tope: 9999, topeNutri: 9999, ahora: deps.ahora() });
  assert.equal((await repo.reservaPorId(db, 'B')).estado, 'expirada');
  assert.deepEqual(await procesarPago(deps, env, '555'), { estado: 'confirmada' });
  assert.deepEqual(await estados(db), ['confirmada', 'confirmada']);
});

// Deja la pareja en pagada_sin_hora (la segunda hora la tomó otra persona).
async function sinHora(o = {}) {
  const p = await preparar({ pagos: { 555: aprobado() }, ...o });
  p.mover(40);
  await repo.crearRetencion(p.db, { id: 'otro', token: 'tok2', producto: 'basico', duracion_meses: 1, monto_centimos: 25000, peso_tope: 1,
    nutricionista_id: 'jussara', inicio_utc: INICIO_B, fecha_lima: '2026-10-06', modalidad: 'presencial', tope: 9999, topeNutri: 9999, ahora: p.deps.ahora() });
  await procesarPago(p.deps, env, '555');
  assert.deepEqual(await estados(p.db), ['pagada_sin_hora', 'pagada_sin_hora']);
  p.correos.length = 0;
  return p;
}
const reubicar = (deps, cuerpo) => handleReubicar(new Request('https://x.test/api/reservas/reubicar', { method: 'POST',
  headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'tokA', modalidad: 'presencial', nutricionista: 'nico', ...cuerpo }) }), env, deps);

test('reubicar: un bloque nuevo deja las dos confirmadas y seguidas', async () => {
  const { db, deps, correos, creados } = await sinHora();
  // 11:00 de Lima del mismo martes.
  const r = await reubicar(deps, { inicio: '2026-10-06T16:00:00Z' });
  assert.equal(r.status, 200);
  const v = await r.json();
  assert.equal(v.estado, 'confirmada');
  assert.deepEqual(v.pareja.map((p) => p.inicio), ['2026-10-06T16:00:00Z', '2026-10-06T17:00:00Z']);
  const [a, b] = await repo.reservasDePareja(db, 'A');
  assert.deepEqual([a.estado, b.estado], ['confirmada', 'confirmada']);
  assert.deepEqual([a.inicio_utc, b.inicio_utc], ['2026-10-06T16:00:00Z', '2026-10-06T17:00:00Z']);
  assert.deepEqual([a.fin_utc, b.fin_utc], ['2026-10-06T17:00:00Z', '2026-10-06T18:00:00Z']);
  assert.deepEqual([a.nutricionista_id, b.nutricionista_id], ['nico', 'nico']);
  assert.equal(creados.length, 2);
  assert.equal(correos.filter((c) => /Tu primera sesión/.test(c.subject)).length, 2);
  // Otra vez con el mismo token: ya tiene hora.
  assert.equal((await reubicar(deps, { inicio: '2026-10-06T19:00:00Z' })).status, 409);
});

test('reubicar: si falla el aviso tras confirmar las dos, responde 200 y alerta al equipo (como al confirmar el pago)', async () => {
  const { db, deps, correos } = await sinHora();
  const enviar = deps.sendEmail;
  deps.sendEmail = async (m) => { if (/Tu primera sesión/.test(m.subject)) throw new Error('correo caído'); return enviar(m); };
  const r = await reubicar(deps, { inicio: '2026-10-06T16:00:00Z' });
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal((await r.json()).estado, 'confirmada');
  assert.deepEqual(await estados(db), ['confirmada', 'confirmada']);
  const alerta = correos.find((c) => c.to === 'equipo@x.pe' && /Reserva confirmada sin aviso/.test(c.subject));
  assert.ok(alerta, JSON.stringify(correos.map((c) => c.subject)));
  assert.match(alerta.html, /correo caído/);
});

test('reubicar a una hora a y media o a un bloque ocupado → 409', async () => {
  const { db, deps, creados } = await sinHora();
  assert.equal((await reubicar(deps, { inicio: '2026-10-06T16:30:00Z' })).status, 409);
  // Bloque de las 16:00 de Lima: la segunda hora (17:00) la tiene jussara en el consultorio.
  const r = await reubicar(deps, { inicio: INICIO_A });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).motivo, 'ocupada');
  assert.deepEqual(await estados(db), ['pagada_sin_hora', 'pagada_sin_hora']);
  assert.equal(creados.length, 0);
});

test('reubicarPareja: un bloque que se ocupó entre la lectura y la escritura → ocupada; con topes cortos → tope', async () => {
  const { db, deps } = await sinHora();
  const base = { aId: 'A', nutricionista_id: 'nico', modalidad: 'presencial', ahora: deps.ahora() };
  assert.equal(await repo.reubicarPareja(db, { ...base, inicio: INICIO_A, tope: 9999, topeNutri: 9999 }), 'ocupada');
  assert.equal(await repo.reubicarPareja(db, { ...base, inicio: '2026-10-06T16:00:00Z', tope: 9999, topeNutri: 100 }), 'tope');
  assert.deepEqual(await estados(db), ['pagada_sin_hora', 'pagada_sin_hora']);
  assert.equal(await repo.reubicarPareja(db, { ...base, inicio: '2026-10-06T16:00:00Z', tope: 9999, topeNutri: 120 }), 'ok');
  assert.deepEqual(await estados(db), ['confirmada', 'confirmada']);
});

test('estado de una pareja: las dos citas en orden y el total', async () => {
  const { deps } = await preparar({ pagos: { 555: aprobado() } });
  await procesarPago(deps, env, '555');
  const v = await (await handleEstado(new Request('https://x.test/api/reservas/estado?r=tokA'), env, deps)).json();
  assert.equal(v.estado, 'confirmada');
  assert.equal(v.monto_centimos, 195000);
  assert.equal(v.pareja.length, 2);
  assert.deepEqual(v.pareja.map((p) => [p.orden, p.nombre, p.inicio, p.modalidad, p.nutricionista.id]),
    [[1, 'Ana', INICIO_A, 'presencial', 'nico'], [2, 'Beto', INICIO_B, 'presencial', 'nico']]);
  assert.ok(v.pareja.every((p) => p.etiqueta && p.google_calendar && 'meet' in p));
});

test('estado de una individual: sin pareja', async () => {
  const db = d1DePrueba();
  await repo.crearRetencion(db, { id: 'r1', token: 'tok1', producto: 'constancia', duracion_meses: 3, monto_centimos: 108000, peso_tope: 1,
    nutricionista_id: 'nico', inicio_utc: '2026-10-06T17:00:00Z', fecha_lima: '2026-10-06', modalidad: 'presencial', tope: 300, topeNutri: 240, ahora: t0 });
  const v = await (await handleEstado(new Request('https://x.test/api/reservas/estado?r=tok1'), env, { db, nutricionistas, ahora: () => t0 })).json();
  assert.equal(v.monto_centimos, 108000);
  assert.equal(v.pareja, undefined);
});

test('la devolución del pago cancela las dos', async () => {
  const p = await preparar({ pagos: { 555: aprobado() } });
  await procesarPago(p.deps, env, '555');
  p.correos.length = 0;
  p.deps.mp.obtenerPago = async () => aprobado({ status: 'refunded' });
  await procesarPago(p.deps, env, '555');
  assert.deepEqual(await estados(p.db), ['cancelada', 'cancelada']);
  assert.deepEqual(p.eliminados.sort(), ['ev1', 'ev2']);
  const avisos = avisosEquipo(p.correos);
  assert.equal(avisos.length, 1);
  assert.match(avisos[0].html, /devolución del pago/);
  assert.match(avisos[0].html, /Beto Prueba Dos/);
  // Repetido: no vuelve a avisar.
  await procesarPago(p.deps, env, '555');
  assert.equal(avisosEquipo(p.correos).length, 1);
});

test('el primer cobro mensual (procesarCobro, número 1) confirma las dos', async () => {
  const cobro = { id: 'a1', preapproval_id: 'pre1', status: 'processed', transaction_amount: 650, currency_id: 'PEN', payment: { id: 'p1', status: 'approved' } };
  const pago = { id: 'p1', status: 'approved', transaction_amount: 650, currency_id: 'PEN', payment_method_id: 'visa' };
  const { db, deps, correos, creados } = await preparar({ forma: 'mensual', cobros: { a1: cobro }, pagos: { p1: pago } });
  assert.equal((await procesarCobro(deps, env, 'a1')).numero, 1);
  assert.deepEqual(await estados(db), ['confirmada', 'confirmada']);
  assert.equal(creados.length, 2);
  const compra = correos.filter((c) => /Tu compra/.test(c.subject));
  assert.equal(compra.length, 1);
  assert.equal(compra[0].to, 'ana@ejemplo.pe');
  assert.match(compra[0].html, /\/suscripcion\/cancelar\/\?s=ts/);
  assert.match(compra[0].html, /S\/650/);
});

test('paga otra persona: el comprobante le llega a ella y no a los pacientes', async () => {
  const { deps, correos } = await preparar({ pagos: { 555: aprobado() }, quienPaga: 'otro' });
  await procesarPago(deps, env, '555');
  const compra = correos.filter((c) => /Tu compra/.test(c.subject));
  assert.deepEqual(compra.map((c) => c.to), ['carla@ejemplo.pe']);
  assert.equal(para(correos, 'ana@ejemplo.pe').length, 1);
  assert.equal(para(correos, 'beto@ejemplo.pe').length, 1);
  assert.match(para(correos, 'equipo@x.pe')[0].html, /Carla/);
});

test('paga el paciente 2: el comprobante le llega a él', async () => {
  const { deps, correos } = await preparar({ pagos: { 555: aprobado() }, quienPaga: 'p2' });
  await procesarPago(deps, env, '555');
  assert.deepEqual(correos.filter((c) => /Tu compra/.test(c.subject)).map((c) => c.to), ['beto@ejemplo.pe']);
});

test('correos: confirmación individual sin cambios; compra de pareja escapa los nombres', () => {
  const base = { nombre: 'Ana', titulo: 'T', etiqueta: 'E', modalidad: 'video', direccion: 'D', meet: null, nutricionista: 'Nico', urlIcs: 'https://x/ics' };
  assert.doesNotMatch(correoConfirmacion(base).html, /seguida/);
  assert.match(correoConfirmacion({ ...base, pareja: { con: '<b>Beto</b>' } }).html, /Tu sesión va seguida de la de &lt;b&gt;Beto&lt;\/b&gt;/);
  const cita = (nombre) => ({ nombre, etiqueta: 'martes 6 de octubre, 4:00 p. m.', modalidad: 'presencial', nutricionista: 'Nico' });
  const c = correoCompraPareja({ a: cita('<i>Ana</i>'), b: cita('Beto'), pagador: { nombre: 'Ana' }, titulo: 'Plan Parejas · Constancia, 3 meses',
    monto_centimos: 195000, forma: 'completo', urlCancelar: null });
  assert.match(c.html, /&lt;i&gt;Ana/);
  assert.match(c.html, /S\/1\.950/);
});

// ---- Topes reales: las citas de otros días no cuentan (corrección de la revisión, ronda 1) ----
// Cuatro citas confirmadas de 60 min de otra nutricionista, por videollamada, en `fechas` (a las 9:00 de Lima).
async function citasConfirmadas(db, fechas, ahora) {
  for (const [i, fecha] of fechas.entries()) {
    await repo.crearRetencion(db, { id: `o${i}`, token: `to${i}`, producto: 'basico', duracion_meses: 1, monto_centimos: 25000, peso_tope: 1,
      nutricionista_id: 'paolo', inicio_utc: `${fecha}T14:00:00Z`, fecha_lima: fecha, modalidad: 'video', duracion_min: 60, tope: 9999, topeNutri: 9999, ahora });
    await db.prepare("UPDATE reservas SET estado = 'confirmada', retencion_hasta = NULL WHERE id = ?1").bind(`o${i}`).run();
  }
}
const OTROS_DIAS = ['2026-10-07', '2026-10-08', '2026-10-09', '2026-10-12'];

test('confirmarPareja con la retención vencida: las citas de otros días no cuentan en el tope del día', async () => {
  const { db, mover } = await preparar();
  mover(40);
  const ahora = new Date(t0.getTime() + 40 * 60000);
  await citasConfirmadas(db, OTROS_DIAS, ahora);
  assert.equal((await repo.reservaPorId(db, 'A')).estado, 'expirada');
  assert.equal(await repo.confirmarPareja(db, { aId: 'A', ahora, tope: 300, topeNutri: 240 }), 'ok');
  assert.deepEqual(await estados(db), ['confirmada', 'confirmada']);
});

test('confirmarPareja con la retención vencida: las del mismo día sí cuentan (240 + 120 > 300 → tope)', async () => {
  const { db, mover } = await preparar();
  mover(40);
  const ahora = new Date(t0.getTime() + 40 * 60000);
  for (const [i, h] of [14, 15, 16, 17].entries()) {
    await repo.crearRetencion(db, { id: `m${i}`, token: `tm${i}`, producto: 'basico', duracion_meses: 1, monto_centimos: 25000, peso_tope: 1,
      nutricionista_id: 'paolo', inicio_utc: `2026-10-06T${h}:00:00Z`, fecha_lima: '2026-10-06', modalidad: 'video', duracion_min: 60, tope: 9999, topeNutri: 9999, ahora });
    await db.prepare("UPDATE reservas SET estado = 'confirmada', retencion_hasta = NULL WHERE id = ?1").bind(`m${i}`).run();
  }
  assert.equal(await repo.confirmarPareja(db, { aId: 'A', ahora, tope: 300, topeNutri: 240 }), 'tope');
  assert.deepEqual(await estados(db), ['expirada', 'expirada']);
  assert.equal(await repo.confirmarPareja(db, { aId: 'A', ahora, tope: 360, topeNutri: 240 }), 'ok');
});

test('reubicarPareja: las citas de otros días no cuentan en el tope del día', async () => {
  const { db, deps } = await sinHora();
  await citasConfirmadas(db, OTROS_DIAS, deps.ahora());
  // Mismo día: jussara 60 min + el bloque 120 = 180 ≤ 300.
  assert.equal(await repo.reubicarPareja(db, { aId: 'A', inicio: '2026-10-06T16:00:00Z', nutricionista_id: 'nico', modalidad: 'presencial',
    ahora: deps.ahora(), tope: 300, topeNutri: 240 }), 'ok');
  assert.deepEqual(await estados(db), ['confirmada', 'confirmada']);
});

test('crearRetencionPareja: las citas de otros días no cuentan en el tope del día', async () => {
  const db = d1DePrueba();
  await citasConfirmadas(db, OTROS_DIAS, t0);
  const comun = { producto: 'pareja_constancia', duracion_meses: 3, monto_centimos: 97500, peso_tope: 1, nutricionista_id: 'nico',
    fecha_lima: '2026-10-06', modalidad: 'presencial', duracion_min: 60, forma_pago: 'completo', pareja_id: 'A' };
  const res = await repo.crearRetencionPareja(db, {
    a: { ...comun, id: 'A', token: 'tokA', inicio_utc: INICIO_A, pareja_orden: 1 },
    b: { ...comun, id: 'B', token: 'tokB', inicio_utc: INICIO_B, pareja_orden: 2 },
    minutosBloque: 120, tope: 300, topeNutri: 240, ahora: t0,
  });
  assert.equal(res.ok, true);
});
