// Pago mensual confirmado al autorizar: si el primer cobro sale rechazado o no llega, el equipo recibe
// un aviso, una sola vez, y la cita no se cancela sola (spec 2026-12-16-confirmacion-sin-espera).
// Datos de prueba, inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';
import * as sus from './repo.mjs';
import * as repo from '../reservas/repo.mjs';
import { procesarCobro, procesarPreapproval } from './procesar.mjs';
import { revisarSinCobro, HORAS_SIN_COBRO } from './sin-cobro.mjs';
import { revisarCobros } from './revision.mjs';

const t0 = new Date('2026-10-05T15:00:00Z');
const env = { PUBLIC_SITE_URL: 'https://www.ajlnutricion.com', NOTIFICATION_EMAIL: 'eq@x.pe',
  CORREOS_EQUIPO: JSON.stringify({ nico: 'n@x.pe', romina: 'r@x.pe', irene: 'i@x.pe', alejandro: 'a@x.pe' }) };
const FIJAS = ['r@x.pe', 'i@x.pe', 'a@x.pe'];

function armar({ pre = {}, cobros = {}, pagos = {} } = {}) {
  let reloj = t0;
  const d = {
    db: d1DePrueba(), nutricionistas, ahora: () => reloj, correos: [], esperar: async () => {},
    mover: (m) => { reloj = new Date(t0.getTime() + m * 60000); },
    google: { listarEventos: async () => [], crearEvento: async () => ({ id: 'ev', meet: 'https://meet.google.com/abc-defg-hij' }) },
    mp: {
      obtenerSuscripcion: async (id) => pre[id],
      buscarSuscripcionesDePlan: async () => Object.values(pre),
      obtenerCobroSuscripcion: async (id) => cobros[id],
      buscarCobrosSuscripcion: async (id) => Object.values(cobros).filter((c) => c.preapproval_id === id),
      obtenerPago: async (id) => pagos[id],
      cancelarSuscripcion: async () => ({}),
      desactivarPlan: async () => ({}),
      listarSuscripcionesVigentes: async () => Object.values(pre).filter((p) => p.status === 'authorized'),
    },
  };
  d.sendEmail = async (c) => { d.correos.push(c); return true; };
  return d;
}

async function reservaMensual(d) {
  await repo.crearRetencion(d.db, { id: 'r1', token: 'tr', producto: 'constancia', duracion_meses: 3, monto_centimos: 36000, peso_tope: 1,
    nutricionista_id: 'nico', inicio_utc: '2026-10-06T17:00:00Z', fecha_lima: '2026-10-06', modalidad: 'video', tope: 600, topeNutri: 240, ahora: t0, forma_pago: 'mensual' });
  await repo.guardarDatosYPagar(d.db, { reserva: await repo.reservaPorId(d.db, 'r1'), condicionesVersion: 'v', novedades: false, ahora: t0,
    cliente: { nombre: 'Ana Pérez', nombres: 'Ana', apellido_paterno: 'Pérez', whatsapp: '+51987654321', email: 'ana@x.pe', dni: '12345678', tipo_documento: 'dni', fecha_nacimiento: '1990-05-04' } });
  await sus.crear(d.db, { id: 's1', token: 'ts', reserva_id: 'r1', producto: 'constancia', duracion_meses: 3, cuota_centimos: 36000, precio_mes_centimos: 44000,
    estado: 'pendiente', nombre: 'Ana Pérez', email: 'ana@x.pe', dni: '12345678', whatsapp: '+51987654321', creado_en: t0.toISOString() });
  await sus.guardarPlan(d.db, 's1', 'plan1', t0);
}
const autorizado = (o = {}) => ({ id: 'pre1', status: 'authorized', preapproval_plan_id: 'plan1', date_created: t0.toISOString(),
  summarized: { charged_quantity: 0 }, ...o });
const cobro = (id, pagoId, status = 'recycling') => ({ id, preapproval_id: 'pre1', status, transaction_amount: 360, currency_id: 'PEN', payment: { id: pagoId } });
const pago = (id, status, detalle = null) => ({ id, status, status_detail: detalle, transaction_amount: 360, currency_id: 'PEN', payment_method_id: 'visa' });
const avisos = (d) => d.correos.filter((c) => /Cita confirmada sin primer cobro/.test(c.subject));
const estadoDe = async (d) => (await repo.reservaPorId(d.db, 'r1')).estado;

test('primer cobro rechazado de una cita confirmada al autorizar: un aviso al equipo con el motivo; la cita sigue confirmada', async () => {
  const d = armar({ pre: { pre1: autorizado() }, cobros: { a1: cobro('a1', 'p1') }, pagos: { p1: pago('p1', 'rejected', 'cc_rejected_insufficient_amount') } });
  await reservaMensual(d);
  await procesarPreapproval(d, env, 'pre1');
  await procesarCobro(d, env, 'a1');
  await procesarCobro(d, env, 'a1');
  const a = avisos(d);
  assert.equal(a.length, 1);
  assert.equal(a[0].subject, 'Reservas web: Cita confirmada sin primer cobro: Ana Pérez');
  assert.deepEqual(a[0].to, FIJAS);
  assert.match(a[0].html, /rechazó el primer cobro \(cc_rejected_insufficient_amount\)/);
  assert.match(a[0].html, /\+51987654321/);
  assert.match(a[0].html, /La web no canceló la cita/);
  assert.equal(await estadoDe(d), 'confirmada');
});

test('suscripción cancelada en Mercado Pago antes del primer cobro: un aviso; la cita no se cancela', async () => {
  const pre = { pre1: autorizado() };
  const d = armar({ pre });
  await reservaMensual(d);
  await procesarPreapproval(d, env, 'pre1');
  pre.pre1 = autorizado({ status: 'cancelled' });
  await procesarPreapproval(d, env, 'pre1');
  await procesarPreapproval(d, env, 'pre1');
  const a = avisos(d);
  assert.equal(a.length, 1);
  assert.match(a[0].html, /quedó cancelada en Mercado Pago antes del primer cobro/);
  assert.equal(await estadoDe(d), 'confirmada');
});

test('no llega el primer cobro: sin aviso antes de la hora, un aviso después, y no se repite', async () => {
  assert.equal(HORAS_SIN_COBRO, 1);
  const d = armar({ pre: { pre1: autorizado() } });
  await reservaMensual(d);
  d.mover(2);
  await procesarPreapproval(d, env, 'pre1'); // la web ve la autorización a los 2 min
  d.mover(61);
  assert.equal(await revisarSinCobro(d, env), 0);
  assert.equal(avisos(d).length, 0);
  d.mover(63);
  assert.equal(await revisarSinCobro(d, env), 1);
  const a = avisos(d);
  assert.equal(a.length, 1);
  assert.match(a[0].html, /el primer cobro no llega después de 1 h/);
  assert.match(a[0].html, /martes, 6 de octubre, 12:00 p\. m\./);
  d.mover(200);
  assert.equal(await revisarSinCobro(d, env), 0);
  assert.equal(avisos(d).length, 1);
  assert.equal(await estadoDe(d), 'confirmada');
});

test('Mercado Pago ya marca un cobro de esa suscripción: no avisa en esa vuelta', async () => {
  const d = armar({ pre: { pre1: autorizado() } });
  await reservaMensual(d);
  await procesarPreapproval(d, env, 'pre1');
  d.mover(120);
  assert.equal(await revisarSinCobro(d, env, { cobradas: new Set(['pre1']) }), 0);
  assert.equal(avisos(d).length, 0);
});

test('reserva confirmada con su cobro (flujo de antes): nunca avisa', async () => {
  const d = armar({ pre: { pre1: autorizado() }, cobros: { a1: cobro('a1', 'p1', 'processed') }, pagos: { p1: pago('p1', 'approved') } });
  await reservaMensual(d);
  await procesarCobro(d, env, 'a1');
  await procesarPreapproval(d, env, 'pre1');
  d.mover(180);
  assert.equal(await revisarSinCobro(d, env), 0);
  assert.equal(avisos(d).length, 0);
});

test('reserva todavía sin confirmar: un cobro rechazado no avisa (la pantalla de pago se encarga)', async () => {
  const d = armar({ pre: { pre1: autorizado({ status: 'pending' }) }, cobros: { a1: cobro('a1', 'p1') }, pagos: { p1: pago('p1', 'rejected', 'cc_rejected_other_reason') } });
  await reservaMensual(d);
  await procesarCobro(d, env, 'a1');
  d.mover(180);
  assert.equal(await revisarSinCobro(d, env), 0);
  assert.equal(avisos(d).length, 0);
});

test('pagada sin hora y el cobro rechazado: el aviso dice que su hora se ocupó', async () => {
  const d = armar({ pre: { pre1: autorizado({ date_created: new Date(t0.getTime() + 40 * 60000).toISOString() }) }, cobros: { a1: cobro('a1', 'p1') },
    pagos: { p1: pago('p1', 'rejected', 'cc_rejected_other_reason') } });
  await reservaMensual(d);
  d.mover(40);
  await repo.crearRetencion(d.db, { id: 'otro', token: 'tok2', producto: 'basico', duracion_meses: 1, monto_centimos: 25000, peso_tope: 1,
    nutricionista_id: 'nico', inicio_utc: '2026-10-06T17:00:00Z', fecha_lima: '2026-10-06', modalidad: 'video', tope: 600, topeNutri: 240, ahora: d.ahora() });
  await procesarPreapproval(d, env, 'pre1');
  assert.equal(await estadoDe(d), 'pagada_sin_hora');
  await procesarCobro(d, env, 'a1');
  const a = avisos(d);
  assert.equal(a.length, 1);
  assert.match(a[0].html, /su hora se ocupó/);
});

test('la revisión de cobros cada 15 min avisa la cita sin primer cobro, y no si Mercado Pago ya cobró', async () => {
  const pre = { pre1: autorizado() };
  const d = armar({ pre });
  await reservaMensual(d);
  await procesarPreapproval(d, env, 'pre1');
  d.mover(90);
  pre.pre1 = autorizado({ summarized: { charged_quantity: 1 } });
  await revisarCobros(d, env);
  assert.equal(avisos(d).length, 0);
  pre.pre1 = autorizado();
  await revisarCobros(d, env);
  assert.equal(avisos(d).length, 1);
});

test('sin cupo de consultas en la vuelta: no consulta nada y queda para la siguiente', async () => {
  const d = armar({ pre: { pre1: autorizado() } });
  await reservaMensual(d);
  await procesarPreapproval(d, env, 'pre1');
  d.mover(120);
  const prepare = d.db.prepare.bind(d.db);
  let consultas = 0;
  const db = { prepare: (sql) => { consultas += 1; return prepare(sql); }, batch: (x) => d.db.batch(x) };
  assert.equal(await revisarSinCobro({ ...d, db }, env, { quedaCupo: () => false }), 0);
  assert.equal(consultas, 0);
  assert.equal(await revisarSinCobro(d, env), 1);
});

test('si el correo del aviso falla, no se da por avisado: sale en la siguiente vuelta', async () => {
  const d = armar({ pre: { pre1: autorizado() } });
  await reservaMensual(d);
  await procesarPreapproval(d, env, 'pre1');
  d.mover(120);
  const enviar = d.sendEmail;
  d.sendEmail = async (c) => (/Cita confirmada sin primer cobro/.test(c.subject) ? false : enviar(c));
  assert.equal(await revisarSinCobro(d, env), 0);
  d.sendEmail = enviar;
  assert.equal(await revisarSinCobro(d, env), 1);
  assert.equal(avisos(d).length, 1);
});

test('las que Mercado Pago ya cobró no ocupan el cupo de avisos de la vuelta', async () => {
  const d = armar({ pre: { pre1: autorizado() } });
  await reservaMensual(d);
  // Tres suscripciones más viejas, confirmadas al autorizar, en las que Mercado Pago ya marca un cobro.
  for (const n of [1, 2, 3]) {
    await repo.crearRetencion(d.db, { id: `v${n}`, token: `tv${n}`, producto: 'constancia', duracion_meses: 3, monto_centimos: 36000, peso_tope: 1,
      nutricionista_id: 'paola', inicio_utc: `2026-10-07T1${n + 3}:00:00Z`, fecha_lima: '2026-10-07', modalidad: 'video', tope: 600, topeNutri: 600, ahora: t0, forma_pago: 'mensual' });
    await d.db.prepare(`UPDATE reservas SET estado = 'confirmada' WHERE id = 'v${n}'`).run();
    await sus.crear(d.db, { id: `sv${n}`, token: `tsv${n}`, reserva_id: `v${n}`, producto: 'constancia', duracion_meses: 3, cuota_centimos: 36000, precio_mes_centimos: 44000,
      estado: 'pendiente', nombre: `Vieja ${n}`, mp_preapproval_id: `prev${n}`, creado_en: t0.toISOString() });
    await d.db.prepare("INSERT INTO sync_estado (clave, valor) VALUES (?1, '2026-10-01T00:00:00.000Z')").bind(`sus_autorizada:sv${n}`).run();
  }
  await procesarPreapproval(d, env, 'pre1');
  d.mover(120);
  assert.equal(await revisarSinCobro(d, env, { cobradas: new Set(['prev1', 'prev2', 'prev3']) }), 1);
  assert.match(avisos(d)[0].subject, /Ana Pérez/);
});

// (b) 17-dic: si la cita se confirmó solo con la autorización y Mercado Pago cancela antes del primer cobro, al
// paciente no se le dice «Tu plan quedó cancelado»: su primer pago no pasó y le escribimos por WhatsApp.
const alPaciente = (d) => d.correos.filter((c) => c.to === 'ana@x.pe');
const PRIMER_PAGO = 'Tu primer pago no pasó · AJL Nutrición';
function primerPagoNoPaso(d) {
  const p = alPaciente(d).filter((c) => !/^Tu primera sesión/.test(c.subject));
  assert.deepEqual(p.map((c) => c.subject), [PRIMER_PAGO]);
  assert.match(p[0].html, /Ana, tu primer pago no pasó/);
  assert.match(p[0].html, /Te escribimos por WhatsApp para resolverlo/);
  assert.doesNotMatch(p[0].html, /quedó cancelado/);
}

test('primer cobro rechazado y Mercado Pago cancela la suscripción: al paciente «Tu primer pago no pasó»; al equipo, lo de siempre', async () => {
  const pre = { pre1: autorizado() };
  const d = armar({ pre, cobros: { a1: cobro('a1', 'p1') }, pagos: { p1: pago('p1', 'rejected', 'cc_rejected_other_reason') } });
  await reservaMensual(d);
  await procesarPreapproval(d, env, 'pre1');
  await procesarCobro(d, env, 'a1');
  pre.pre1 = autorizado({ status: 'cancelled' });
  await procesarPreapproval(d, env, 'pre1');
  await procesarPreapproval(d, env, 'pre1');
  primerPagoNoPaso(d);
  assert.equal(d.correos.filter((c) => /Ana Pérez canceló su plan/.test(c.subject)).length, 1);
  assert.equal(avisos(d).length, 1);
  assert.equal(await estadoDe(d), 'confirmada');
});

test('cobro cancelado y la suscripción cancelada (llega primero el aviso del cobro): «Tu primer pago no pasó», una vez', async () => {
  const pre = { pre1: autorizado() };
  const d = armar({ pre, cobros: { a1: cobro('a1', 'p1', 'cancelled') }, pagos: { p1: pago('p1', 'rejected') } });
  await reservaMensual(d);
  await procesarPreapproval(d, env, 'pre1');
  pre.pre1 = autorizado({ status: 'cancelled' });
  await procesarCobro(d, env, 'a1');
  await procesarPreapproval(d, env, 'pre1');
  primerPagoNoPaso(d);
  assert.equal((await sus.porId(d.db, 's1')).estado, 'cancelada');
});

test('primer cobro que Mercado Pago ya no reintenta, con la suscripción viva: baja por cobro fallido; al paciente «Tu primer pago no pasó»; al equipo «Cobro fallido»', async () => {
  const d = armar({ pre: { pre1: autorizado() }, cobros: { a1: cobro('a1', 'p1', 'cancelled') }, pagos: { p1: pago('p1', 'rejected') } });
  await reservaMensual(d);
  await procesarPreapproval(d, env, 'pre1');
  await procesarCobro(d, env, 'a1');
  primerPagoNoPaso(d);
  assert.equal(d.correos.filter((c) => /^Cobro fallido: Ana Pérez/.test(c.subject)).length, 1);
  assert.equal(avisos(d).length, 1);
});

test('cancelación con cobros previos: «Tu plan quedó cancelado», como siempre', async () => {
  const pre = { pre1: autorizado() };
  const d = armar({ pre, cobros: { a1: cobro('a1', 'p1', 'processed') }, pagos: { p1: pago('p1', 'approved') } });
  await reservaMensual(d);
  await procesarPreapproval(d, env, 'pre1');
  await procesarCobro(d, env, 'a1');
  pre.pre1 = autorizado({ status: 'cancelled' });
  await procesarPreapproval(d, env, 'pre1');
  assert.equal(alPaciente(d).filter((c) => c.subject === 'Tu plan quedó cancelado · AJL Nutrición').length, 1);
  assert.equal(alPaciente(d).filter((c) => c.subject === PRIMER_PAGO).length, 0);
});

test('cancelada antes del primer cobro sin cita confirmada (nunca autorizó): «Tu plan quedó cancelado», como siempre', async () => {
  const pre = { pre1: autorizado({ status: 'cancelled' }) };
  const d = armar({ pre });
  await reservaMensual(d);
  await procesarPreapproval(d, env, 'pre1');
  assert.equal(await estadoDe(d), 'pagando');
  assert.deepEqual(alPaciente(d).map((c) => c.subject), ['Tu plan quedó cancelado · AJL Nutrición']);
});
