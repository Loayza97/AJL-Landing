// Pago mensual: la reserva se confirma cuando la suscripción queda autorizada, sin esperar el primer
// cobro (spec 2026-12-16-confirmacion-sin-espera). Datos de prueba, inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';
import * as sus from './repo.mjs';
import * as repo from '../reservas/repo.mjs';
import { procesarCobro, procesarPreapproval } from './procesar.mjs';
import { handleEstado, handleWebhookMp } from '../handlers/reservas.mjs';

const t0 = new Date('2026-10-05T15:00:00Z');
const env = { PUBLIC_SITE_URL: 'https://www.ajlnutricion.com', NOTIFICATION_EMAIL: 'eq@x.pe', MP_WEBHOOK_SECRET: 'sec',
  CORREOS_EQUIPO: JSON.stringify({ nico: 'n@x.pe', romina: 'r@x.pe', irene: 'i@x.pe', alejandro: 'a@x.pe' }) };
const minutos = (m) => new Date(t0.getTime() + m * 60000).toISOString();

// pre: preapprovals por id; el plan 'plan1' los lista todos (buscarSuscripcionesDePlan).
function armar({ pre = {}, cobros = {}, pagos = {}, eventos = [] } = {}) {
  let reloj = t0;
  const d = {
    db: d1DePrueba(), nutricionistas, ahora: () => reloj, correos: [], creados: [], desactivados: [],
    mover: (m) => { reloj = new Date(t0.getTime() + m * 60000); },
    google: { listarEventos: async () => eventos,
      crearEvento: async (e) => { d.creados.push(e); return { id: `ev${d.creados.length}`, meet: 'https://meet.google.com/abc-defg-hij' }; } },
    mp: {
      obtenerSuscripcion: async (id) => pre[id],
      buscarSuscripcionesDePlan: async (planId) => Object.values(pre).filter((p) => p.preapproval_plan_id === planId),
      obtenerCobroSuscripcion: async (id) => cobros[id],
      buscarCobrosSuscripcion: async (id) => Object.values(cobros).filter((c) => c.preapproval_id === id),
      obtenerPago: async (id) => pagos[id],
      cancelarSuscripcion: async () => ({}),
      desactivarPlan: async (id) => { d.desactivados.push(id); return {}; },
    },
  };
  d.sendEmail = async (c) => { d.correos.push(c); return true; };
  return d;
}

// Reserva mensual de Ana (martes 6-oct, 12:00 de Lima, Nico, video) que ya pasó a Mercado Pago: suscripción
// pendiente con su plan guardado y todavía sin preapproval (el regreso puede no traerlo).
async function reservaMensual(d, { modalidad = 'video' } = {}) {
  await repo.crearRetencion(d.db, { id: 'r1', token: 'tr', producto: 'constancia', duracion_meses: 3, monto_centimos: 36000, peso_tope: 1,
    nutricionista_id: 'nico', inicio_utc: '2026-10-06T17:00:00Z', fecha_lima: '2026-10-06', modalidad, tope: 600, topeNutri: 240, ahora: t0, forma_pago: 'mensual' });
  await repo.guardarDatosYPagar(d.db, { reserva: await repo.reservaPorId(d.db, 'r1'), condicionesVersion: 'v', novedades: false, ahora: t0,
    cliente: { nombre: 'Ana Pérez', nombres: 'Ana', apellido_paterno: 'Pérez', whatsapp: '+51987654321', email: 'ana@x.pe', dni: '12345678', tipo_documento: 'dni', fecha_nacimiento: '1990-05-04' } });
  await sus.crear(d.db, { id: 's1', token: 'ts', reserva_id: 'r1', producto: 'constancia', duracion_meses: 3, cuota_centimos: 36000, precio_mes_centimos: 44000,
    estado: 'pendiente', nombre: 'Ana Pérez', email: 'ana@x.pe', dni: '12345678', whatsapp: '+51987654321', creado_en: t0.toISOString() });
  await sus.guardarPlan(d.db, 's1', 'plan1', t0);
}
const autorizado = (o = {}) => ({ id: 'pre1', status: 'authorized', preapproval_plan_id: 'plan1', date_created: minutos(2), ...o });
const cobro = (id, pagoId, preId = 'pre1') => ({ id, preapproval_id: preId, status: 'processed', transaction_amount: 360, currency_id: 'PEN', payment: { id: pagoId } });
const pago = (id, status = 'approved') => ({ id, status, transaction_amount: 360, currency_id: 'PEN', payment_method_id: 'visa', transaction_details: { net_received_amount: 345.5 } });
const asunto = (d, re) => d.correos.filter((c) => re.test(c.subject));
const estadoDe = async (d, id = 'r1') => (await repo.reservaPorId(d.db, id)).estado;

test('autorizada por webhook: confirma, crea el evento con Meet y manda los correos de la cita sin esperar el cobro', async () => {
  const d = armar({ pre: { pre1: autorizado() } });
  await reservaMensual(d);
  await procesarPreapproval(d, env, 'pre1');
  const r = await repo.reservaPorId(d.db, 'r1');
  assert.equal(r.estado, 'confirmada');
  assert.equal(r.meet_url, 'https://meet.google.com/abc-defg-hij');
  assert.equal(d.creados.length, 1);
  assert.equal(asunto(d, /^Tu primera sesión/).length, 1);
  const equipo = asunto(d, /^Nueva reserva web/);
  assert.equal(equipo.length, 1);
  assert.match(equipo[0].html, /pago mensual autorizado/);
  assert.doesNotMatch(equipo[0].html, /Reserva pagada/);
  assert.equal(asunto(d, /^Nueva cita/).length, 1);
  assert.equal(asunto(d, /Recibimos tu pago/).length, 0);
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.cobros_aprobados, 0);
  assert.equal(s.mp_preapproval_id, 'pre1');
});

test('llega después el primer cobro: registra el pago y no repite evento ni correos de la cita', async () => {
  const d = armar({ pre: { pre1: autorizado() }, cobros: { a1: cobro('a1', 'p1') }, pagos: { p1: pago('p1') } });
  await reservaMensual(d);
  await procesarPreapproval(d, env, 'pre1');
  assert.equal(await estadoDe(d), 'confirmada'); // ya antes del cobro
  assert.equal(d.creados.length, 1);
  await procesarCobro(d, env, 'a1');
  await procesarCobro(d, env, 'a1');
  assert.equal(await estadoDe(d), 'confirmada');
  assert.equal(d.creados.length, 1);
  assert.equal(asunto(d, /^Tu primera sesión/).length, 1);
  assert.equal(asunto(d, /^Nueva reserva web/).length, 1);
  assert.equal(asunto(d, /^Nueva cita/).length, 1);
  assert.equal(asunto(d, /Pago duplicado/).length, 0);
  const p = await d.db.prepare("SELECT estado, reserva_id FROM pagos WHERE mp_payment_id = 'p1'").first();
  assert.deepEqual({ ...p }, { estado: 'approved', reserva_id: 'r1' });
  // Los correos propios del cobro siguen saliendo, una vez: el recibo (con «Cancelar mi plan») y «Suscripción nueva».
  assert.equal(asunto(d, /Recibimos tu pago/).length, 1);
  assert.equal(asunto(d, /Suscripción nueva/).length, 1);
  assert.equal((await sus.porId(d.db, 's1')).cobros_aprobados, 1);
});

test('el cobro llega antes que la autorización: confirma con el pago y la autorización después no repite nada', async () => {
  const d = armar({ pre: { pre1: autorizado() }, cobros: { a1: cobro('a1', 'p1') }, pagos: { p1: pago('p1') } });
  await reservaMensual(d);
  await procesarCobro(d, env, 'a1');
  await procesarPreapproval(d, env, 'pre1');
  assert.equal(await estadoDe(d), 'confirmada');
  assert.equal(d.creados.length, 1);
  assert.equal(asunto(d, /^Tu primera sesión/).length, 1);
  // Confirmada ya con el cobro: el correo del equipo es el de siempre.
  assert.match(asunto(d, /^Nueva reserva web/)[0].html, /Reserva pagada/);
});

test('preapproval pendiente: no confirma', async () => {
  const d = armar({ pre: { pre1: autorizado({ status: 'pending' }) } });
  await reservaMensual(d);
  await procesarPreapproval(d, env, 'pre1');
  assert.equal(await estadoDe(d), 'pagando');
  assert.equal(d.creados.length, 0);
  assert.equal(d.correos.length, 0);
});

test('hora ocupada mientras pagaba: pagada_sin_hora y correo para elegir otra; el cobro después no cambia nada', async () => {
  const d = armar({ pre: { pre1: autorizado({ date_created: minutos(40) }) }, cobros: { a1: cobro('a1', 'p1') }, pagos: { p1: pago('p1') } });
  await reservaMensual(d);
  d.mover(40);
  await repo.crearRetencion(d.db, { id: 'otro', token: 'tok2', producto: 'basico', duracion_meses: 1, monto_centimos: 25000, peso_tope: 1,
    nutricionista_id: 'nico', inicio_utc: '2026-10-06T17:00:00Z', fecha_lima: '2026-10-06', modalidad: 'video', tope: 600, topeNutri: 240, ahora: d.ahora() });
  await procesarPreapproval(d, env, 'pre1');
  assert.equal(await estadoDe(d), 'pagada_sin_hora');
  const alPaciente = d.correos.filter((c) => c.to === 'ana@x.pe');
  assert.equal(alPaciente.length, 1);
  assert.match(alPaciente[0].html, /\/reservar\/reubicar\/\?r=tr/);
  assert.equal(d.creados.length, 0);
  const antes = d.correos.length;
  await procesarCobro(d, env, 'a1');
  assert.equal(await estadoDe(d), 'pagada_sin_hora');
  assert.equal(d.creados.length, 0);
  assert.deepEqual(d.correos.slice(antes).map((c) => c.subject).filter((s) => !/Recibimos tu pago|Suscripción nueva/.test(s)), []);
});

test('link viejo: un preapproval autorizado más de 24 h después de su plan no confirma a nadie', async () => {
  const d = armar({ pre: { pre1: autorizado({ date_created: minutos(25 * 60) }) } });
  await reservaMensual(d);
  await procesarPreapproval(d, env, 'pre1');
  assert.equal(await estadoDe(d), 'pagando');
  assert.equal(d.creados.length, 0);
});

test('suscripción ya cancelada: una autorización tardía no confirma', async () => {
  const d = armar({ pre: { pre1: autorizado() } });
  await reservaMensual(d);
  await sus.cancelar(d.db, { id: 's1', motivo: 'paciente_boton', ahora: t0 });
  await procesarPreapproval(d, env, 'pre1');
  assert.equal(await estadoDe(d), 'pagando');
});

test('otra tarjeta: el segundo preapproval del plan autorizado confirma; el primero sin autorizar no estorba', async () => {
  const d = armar({ pre: { pre1: autorizado({ status: 'pending' }), pre2: autorizado({ id: 'pre2' }) } });
  await reservaMensual(d);
  await procesarPreapproval(d, env, 'pre1'); // queda guardado, sin autorizar
  await procesarPreapproval(d, env, 'pre2');
  assert.equal(await estadoDe(d), 'confirmada');
  assert.equal(d.creados.length, 1);
});

// Plan Parejas mensual de Ana (paga) y Beto: bloque del martes 6-oct, 4 y 5 p. m. de Lima, con Nico, presencial.
async function parejaMensual(d) {
  const comun = { producto: 'pareja_constancia', duracion_meses: 3, monto_centimos: 32500, peso_tope: 1, nutricionista_id: 'nico',
    fecha_lima: '2026-10-06', modalidad: 'presencial', duracion_min: 60, forma_pago: 'mensual', pareja_id: 'A' };
  await repo.crearRetencionPareja(d.db, { a: { ...comun, id: 'A', token: 'tokA', inicio_utc: '2026-10-06T21:00:00Z', pareja_orden: 1 },
    b: { ...comun, id: 'B', token: 'tokB', inicio_utc: '2026-10-06T22:00:00Z', pareja_orden: 2 }, minutosBloque: 120, tope: 9999, topeNutri: 9999, ahora: t0 });
  const [a, b] = await repo.reservasDePareja(d.db, 'A');
  const ana = { nombre: 'Ana Prueba', nombres: 'Ana', apellido_paterno: 'Prueba', apellido_materno: '', whatsapp: '900000001', email: 'ana@ejemplo.pe', dni: '11111111', tipo_documento: 'dni', fecha_nacimiento: '1990-05-04' };
  const beto = { nombre: 'Beto Prueba', nombres: 'Beto', apellido_paterno: 'Prueba', apellido_materno: '', whatsapp: '900000002', email: 'beto@ejemplo.pe', dni: '22222222', tipo_documento: 'dni', fecha_nacimiento: '1991-06-07' };
  await repo.guardarDatosPareja(d.db, { a, b, pacientes: [ana, beto], quienPaga: 'p1', condicionesVersion: 'v', novedades: false, ahora: t0,
    pagador: { nombres: 'Ana', apellido_paterno: 'Prueba', apellido_materno: '', tipo_documento: 'dni', documento: '11111111', email: 'ana@ejemplo.pe', whatsapp: '900000001' } });
  await sus.crear(d.db, { id: 's1', token: 'ts', reserva_id: 'A', producto: 'pareja_constancia', duracion_meses: 3, cuota_centimos: 65000,
    precio_mes_centimos: 84000, personas: 2, estado: 'pendiente', nombre: 'Ana Prueba', email: 'ana@ejemplo.pe', dni: '11111111', whatsapp: '900000001', creado_en: t0.toISOString() });
  await sus.guardarPlan(d.db, 's1', 'plan1', t0);
}

test('Parejas: la autorización confirma las dos citas, un evento por persona y la compra con el link para cancelar; el cobro no repite', async () => {
  const d = armar({ pre: { pre1: autorizado() }, cobros: { a1: { ...cobro('a1', 'p1'), transaction_amount: 650 } },
    pagos: { p1: { ...pago('p1'), transaction_amount: 650 } } });
  await parejaMensual(d);

  await procesarPreapproval(d, env, 'pre1');
  assert.deepEqual([await estadoDe(d, 'A'), await estadoDe(d, 'B')], ['confirmada', 'confirmada']);
  assert.equal(d.creados.length, 2);
  const compra = asunto(d, /^Tu compra/);
  assert.equal(compra.length, 1);
  assert.match(compra[0].html, /\/suscripcion\/cancelar\/\?s=ts/);
  assert.match(asunto(d, /^Nueva reserva web \(pareja\)/)[0].html, /pago mensual autorizado/);
  const antes = d.correos.length;
  await procesarCobro(d, env, 'a1');
  assert.equal(d.creados.length, 2);
  assert.deepEqual(d.correos.slice(antes).map((c) => c.subject).filter((s) => !/Recibimos tu pago|Suscripción nueva/.test(s)), []);
});

test('estado con preapproval_id autorizado: la página recibe confirmada en el primer sondeo, con su Meet', async () => {
  const d = armar({ pre: { pre1: autorizado() } });
  d.mp.buscarSuscripcionesDePlan = async () => []; // la búsqueda por plan todavía no lo ve
  await reservaMensual(d);
  const v = await (await handleEstado(new Request('https://x.test/api/reservas/estado?r=tr&preapproval_id=pre1'), env, d)).json();
  assert.equal(v.estado, 'confirmada');
  assert.equal(v.meet, 'https://meet.google.com/abc-defg-hij');
});

test('estado con sync=1 y un preapproval autorizado del plan, sin cobros: confirmada', async () => {
  const d = armar({ pre: { pre1: autorizado() } });
  await reservaMensual(d);
  const v = await (await handleEstado(new Request('https://x.test/api/reservas/estado?r=tr&sync=1'), env, d)).json();
  assert.equal(v.estado, 'confirmada');
  assert.equal(d.creados.length, 1);
});

test('estado con preapproval_id raro: no se consulta a Mercado Pago con él', async () => {
  const d = armar({ pre: { pre1: autorizado() } });
  const pedidos = [];
  d.mp.obtenerSuscripcion = async (id) => { pedidos.push(id); return undefined; };
  d.mp.buscarSuscripcionesDePlan = async () => [];
  await reservaMensual(d);
  await handleEstado(new Request(`https://x.test/api/reservas/estado?r=tr&preapproval_id=${encodeURIComponent('../payments/1')}`), env, d);
  assert.deepEqual(pedidos, []);
});

test('webhook subscription_preapproval firmado: confirma', async () => {
  const d = armar({ pre: { pre1: autorizado() } });
  await reservaMensual(d);
  const ts = '1700000000';
  const v1 = createHmac('sha256', 'sec').update(`id:pre1;request-id:rq;ts:${ts};`).digest('hex');
  const r = await handleWebhookMp(new Request('https://x.test/api/reservas/webhook-mp?type=subscription_preapproval&data.id=pre1', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': 'rq' },
    body: JSON.stringify({ type: 'subscription_preapproval', data: { id: 'pre1' } }) }), env, d);
  assert.equal(r.status, 200);
  assert.equal(await estadoDe(d), 'confirmada');
});

test('estado con el preapproval de otra suscripción: no toca esa otra (ni la confirma ni la cancela)', async () => {
  const d = armar({ pre: { pre1: autorizado(), otro: { id: 'otro', status: 'cancelled', preapproval_plan_id: 'plan9', date_created: minutos(2) } } });
  d.mp.buscarSuscripcionesDePlan = async () => [];
  await reservaMensual(d);
  // Otra paciente con su propia reserva mensual y su suscripción (preapproval «otro» guardado).
  await repo.crearRetencion(d.db, { id: 'r2', token: 'tr2', producto: 'constancia', duracion_meses: 3, monto_centimos: 36000, peso_tope: 1,
    nutricionista_id: 'nico', inicio_utc: '2026-10-06T19:00:00Z', fecha_lima: '2026-10-06', modalidad: 'video', tope: 600, topeNutri: 240, ahora: t0, forma_pago: 'mensual' });
  await sus.crear(d.db, { id: 's2', token: 'ts2', reserva_id: 'r2', producto: 'constancia', duracion_meses: 3, cuota_centimos: 36000, precio_mes_centimos: 44000,
    estado: 'pendiente', nombre: 'Bea', mp_preapproval_id: 'otro', creado_en: t0.toISOString() });
  await handleEstado(new Request('https://x.test/api/reservas/estado?r=tr&preapproval_id=otro'), env, d);
  assert.equal((await sus.porId(d.db, 's2')).estado, 'pendiente');
  assert.equal(await estadoDe(d), 'pagando');
});

test('suscripción que ya tiene un cobro y la reserva sin confirmar (por ejemplo, monto distinto): la autorización no la confirma', async () => {
  const d = armar({ pre: { pre1: autorizado() } });
  await reservaMensual(d);
  await d.db.prepare("UPDATE suscripciones SET cobros_aprobados = 1, estado = 'activa', mp_preapproval_id = 'pre1' WHERE id = 's1'").run();
  await procesarPreapproval(d, env, 'pre1');
  assert.equal(await estadoDe(d), 'pagando');
  assert.equal(d.creados.length, 0);
});

test('estado: si consultar el preapproval del regreso falla, igual sincroniza por el plan', async () => {
  const d = armar({ pre: { pre1: autorizado() } });
  await reservaMensual(d);
  d.mp.obtenerSuscripcion = async () => { throw new Error('Mercado Pago 503'); };
  const v = await (await handleEstado(new Request('https://x.test/api/reservas/estado?r=tr&preapproval_id=pre1'), env, d)).json();
  assert.equal(v.estado, 'confirmada');
});

// (a) 17-dic: con la hora ocupada y solo la autorización (sin el primer cobro), no se dice «Tu pago está confirmado».
const ocuparHora = (d, inicio = '2026-10-06T17:00:00Z', modalidad = 'video') => repo.crearRetencion(d.db, { id: 'otro', token: 'tok2', producto: 'basico', duracion_meses: 1,
  monto_centimos: 25000, peso_tope: 1, nutricionista_id: 'nico', inicio_utc: inicio, fecha_lima: '2026-10-06', modalidad, tope: 600, topeNutri: 240, ahora: d.ahora() });

test('pagada_sin_hora solo con la autorización: «Tu pago quedó autorizado» en el correo, en el aviso al equipo y en la pantalla; con el cobro, la pantalla vuelve al texto de siempre', async () => {
  const d = armar({ pre: { pre1: autorizado({ date_created: minutos(40) }) }, cobros: { a1: cobro('a1', 'p1') }, pagos: { p1: pago('p1') } });
  await reservaMensual(d);
  d.mover(40);
  await ocuparHora(d);
  await procesarPreapproval(d, env, 'pre1');
  assert.equal(await estadoDe(d), 'pagada_sin_hora');
  const [c] = d.correos.filter((x) => x.to === 'ana@x.pe');
  assert.equal(c.subject, 'Tu pago quedó autorizado: elige tu hora · AJL Nutrición');
  assert.match(c.html, /Tu pago quedó autorizado, Ana/);
  assert.match(c.html, /No tienes que pagar de nuevo/);
  assert.doesNotMatch(c.html, /Tu pago llegó|está confirmado/);
  const [eq] = asunto(d, /Pago sin hora/);
  assert.match(eq.html, /autorizó su pago mensual/);
  assert.doesNotMatch(eq.html, /pagó pero/);
  const ver = async () => (await handleEstado(new Request('https://x.test/api/reservas/estado?r=tr'), env, d)).json();
  const v = await ver();
  assert.equal(v.estado, 'pagada_sin_hora');
  assert.equal(v.pago_autorizado, true);
  await procesarCobro(d, env, 'a1');
  assert.equal((await ver()).pago_autorizado, false);
});

test('pagada_sin_hora con el primer cobro ya registrado: el texto de siempre («Tu pago está confirmado»)', async () => {
  const d = armar({ pre: { pre1: autorizado({ date_created: minutos(40) }) }, cobros: { a1: cobro('a1', 'p1') }, pagos: { p1: pago('p1') } });
  await reservaMensual(d);
  d.mover(40);
  await ocuparHora(d);
  await procesarCobro(d, env, 'a1');
  assert.equal(await estadoDe(d), 'pagada_sin_hora');
  const [c] = d.correos.filter((x) => x.to === 'ana@x.pe' && /elige tu hora/.test(x.subject));
  assert.equal(c.subject, 'Tu pago está confirmado: elige tu hora · AJL Nutrición');
  assert.match(asunto(d, /Pago sin hora/)[0].html, /pagó pero su hora se ocupó/);
  const v = await (await handleEstado(new Request('https://x.test/api/reservas/estado?r=tr'), env, d)).json();
  assert.equal(v.pago_autorizado, false);
});

test('Parejas, bloque ocupado solo con la autorización: «Tu pago quedó autorizado» a quien paga y al equipo', async () => {
  const d = armar({ pre: { pre1: autorizado({ date_created: minutos(40) }) } });
  await parejaMensual(d);
  d.mover(40);
  await ocuparHora(d, '2026-10-06T21:00:00Z', 'presencial');
  await procesarPreapproval(d, env, 'pre1');
  assert.deepEqual([await estadoDe(d, 'A'), await estadoDe(d, 'B')], ['pagada_sin_hora', 'pagada_sin_hora']);
  const [c] = d.correos.filter((x) => x.to === 'ana@ejemplo.pe' && /elige tu hora/.test(x.subject));
  assert.equal(c.subject, 'Tu pago quedó autorizado: elige tu hora · AJL Nutrición');
  assert.match(asunto(d, /Pago sin hora/)[0].html, /autorizó el pago mensual del Plan Parejas/);
  const v = await (await handleEstado(new Request('https://x.test/api/reservas/estado?r=tokA'), env, d)).json();
  assert.equal(v.pago_autorizado, true);
});
