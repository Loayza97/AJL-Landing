import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';
import * as sus from './repo.mjs';
import * as repo from '../reservas/repo.mjs';
import { barrerSuscripciones, procesarCobro, procesarPreapproval, sincronizarDeReserva, sincronizarPreapproval, sincronizarSuscripcion } from './procesar.mjs';

const t0 = new Date('2026-10-05T15:00:00Z');
const env = { PUBLIC_SITE_URL: 'https://www.ajlnutricion.com', NOTIFICATION_EMAIL: 'eq@x.pe',
  CORREOS_EQUIPO: JSON.stringify({ nico: 'n@x.pe', romina: 'r@x.pe', irene: 'i@x.pe', alejandro: 'a@x.pe' }) };

function armar({ cobros = {}, pagos = {}, pre = {}, planes = {} } = {}) {
  const correos = [];
  const canceladas = [];
  const desactivados = [];
  const d = {
    db: d1DePrueba(), nutricionistas, ahora: () => t0, correos, canceladas, desactivados,
    sendEmail: async (c) => { correos.push(c); return true; },
    google: { listarEventos: async () => [], crearEvento: async () => ({ id: 'ev', meet: null }) },
    mp: {
      obtenerCobroSuscripcion: async (id) => cobros[id],
      obtenerPago: async (id) => pagos[id],
      obtenerSuscripcion: async (id) => pre[id],
      cancelarSuscripcion: async (id) => { canceladas.push(id); return {}; },
      buscarCobrosSuscripcion: async () => Object.values(cobros),
      buscarSuscripcionesDePlan: async (id) => [planes[id] ?? []].flat(),
      desactivarPlan: async (id) => { desactivados.push(id); return {}; },
    },
  };
  return d;
}

async function reservaMensual(d) {
  await repo.crearRetencion(d.db, { id: 'r1', token: 'tr', producto: 'constancia', duracion_meses: 3, monto_centimos: 36000, peso_tope: 1,
    nutricionista_id: 'nico', inicio_utc: '2026-10-06T17:00:00Z', fecha_lima: '2026-10-06', modalidad: 'presencial', tope: 600, topeNutri: 240, ahora: t0, forma_pago: 'mensual' });
  await repo.guardarDatosYPagar(d.db, { reserva: await repo.reservaPorId(d.db, 'r1'), condicionesVersion: 'v', novedades: false, ahora: t0,
    cliente: { nombre: 'Ana Pérez', nombres: 'Ana', apellido_paterno: 'Pérez', whatsapp: '+51987654321', email: 'ana@x.pe', dni: '12345678', tipo_documento: 'dni', fecha_nacimiento: '1990-05-04' } });
  await sus.crear(d.db, { id: 's1', token: 'ts', reserva_id: 'r1', producto: 'constancia', duracion_meses: 3, cuota_centimos: 36000, precio_mes_centimos: 44000,
    estado: 'pendiente', nombre: 'Ana Pérez', email: 'ana@x.pe', dni: '12345678', whatsapp: '+51987654321', mp_preapproval_id: 'pre1', creado_en: t0.toISOString() });
}
const cobro = (id, pagoId, status = 'processed') => ({ id, preapproval_id: 'pre1', status, transaction_amount: 360, currency_id: 'PEN', payment: { id: pagoId, status: 'approved' } });
const pago = (id, status = 'approved') => ({ id, status, transaction_amount: 360, currency_id: 'PEN', payment_method_id: 'visa', transaction_details: { net_received_amount: 345.5 } });

test('primer cobro: confirma la cita una sola vez aunque llegue por webhook y por la página de regreso', async () => {
  const d = armar({ cobros: { a1: cobro('a1', 'p1') }, pagos: { p1: pago('p1') } });
  await reservaMensual(d);
  await Promise.all([procesarCobro(d, env, 'a1'), sincronizarDeReserva(d, env, 'r1')]);
  assert.equal((await repo.reservaPorId(d.db, 'r1')).estado, 'confirmada');
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.cobros_aprobados, 1);
  assert.equal(s.estado, 'activa');
  assert.equal(d.correos.filter((c) => /Recibimos tu pago/.test(c.subject)).length, 1);
  assert.equal(d.correos.filter((c) => /Suscripción nueva/.test(c.subject)).length, 1);
  const { neto_centimos } = await d.db.prepare("SELECT neto_centimos FROM pagos WHERE mp_payment_id = 'p1'").first();
  assert.equal(neto_centimos, 34550);
});

test('último cobro: termina, cancela en Mercado Pago y avisa una sola vez aunque el aviso se repita', async () => {
  const d = armar({ cobros: { a1: cobro('a1', 'p1'), a2: cobro('a2', 'p2'), a3: cobro('a3', 'p3') }, pagos: { p1: pago('p1'), p2: pago('p2'), p3: pago('p3') } });
  await reservaMensual(d);
  for (const id of ['a1', 'a2', 'a3', 'a3']) await procesarCobro(d, env, id);
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.estado, 'terminada');
  assert.equal(s.cobros_aprobados, 3);
  assert.deepEqual(d.canceladas, ['pre1']);
  assert.equal(d.correos.filter((c) => /último cobro: ofrécele/.test(c.subject)).length, 1);
});

test('cobro que Mercado Pago dejó de reintentar: cobro_fallido con penalidad pendiente y aviso', async () => {
  const d = armar({ cobros: { a1: cobro('a1', 'p1'), a2: { ...cobro('a2', 'p2', 'cancelled'), payment: { id: 'p2', status: 'rejected' } } },
    pagos: { p1: pago('p1'), p2: pago('p2', 'rejected') } });
  await reservaMensual(d);
  await procesarCobro(d, env, 'a1');
  await procesarCobro(d, env, 'a2');
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.estado, 'cobro_fallido');
  assert.equal(s.penalidad_estado, 'pendiente');
  assert.deepEqual(d.canceladas, ['pre1']);
  assert.ok(d.correos.some((c) => c.subject === 'Cobro fallido: Ana Pérez · penalidad S/80'));
});

test('el paciente cancela desde Mercado Pago a mitad: penalidad pendiente, baja y aviso', async () => {
  const d = armar({ cobros: { a1: cobro('a1', 'p1') }, pagos: { p1: pago('p1') }, pre: { pre1: { id: 'pre1', status: 'cancelled', external_reference: 's1' } } });
  await reservaMensual(d);
  await procesarCobro(d, env, 'a1');
  await procesarPreapproval(d, env, 'pre1');
  await procesarPreapproval(d, env, 'pre1');
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.motivo_cancelacion, 'paciente_mp');
  assert.equal(s.penalidad_estado, 'pendiente');
  assert.equal(d.correos.filter((c) => /quedó cancelado/.test(c.subject)).length, 1);
});

test('un cobro de una suscripción que no es nuestra se ignora', async () => {
  const d = armar({ cobros: { z: { ...cobro('z', 'pz'), preapproval_id: 'otra' } } });
  assert.deepEqual(await procesarCobro(d, env, 'z'), { estado: 'desconocido' });
});

test('si la confirmación del primer cobro falla, el reintento del aviso la completa', async () => {
  const d = armar({ cobros: { a1: cobro('a1', 'p1') }, pagos: { p1: pago('p1') } });
  await reservaMensual(d);
  const prepare = d.db.prepare.bind(d.db);
  let fallar = true;
  d.db.prepare = (sql) => {
    if (fallar && sql.includes("estado = 'confirmada'")) { fallar = false; throw new Error('D1 caída'); }
    return prepare(sql);
  };
  await assert.rejects(procesarCobro(d, env, 'a1'), /D1 caída/);
  assert.notEqual((await repo.reservaPorId(d.db, 'r1')).estado, 'confirmada');
  await procesarCobro(d, env, 'a1');
  assert.equal((await repo.reservaPorId(d.db, 'r1')).estado, 'confirmada');
  assert.equal((await sus.porId(d.db, 's1')).cobros_aprobados, 1);
});

test('un cobro solo cuenta si la API de pagos lo confirma aprobado', async () => {
  const d = armar({ cobros: { a1: cobro('a1', 'p1') }, pagos: {} });
  await reservaMensual(d);
  await procesarCobro(d, env, 'a1');
  assert.equal((await sus.porId(d.db, 's1')).cobros_aprobados, 0);
  assert.notEqual((await repo.reservaPorId(d.db, 'r1')).estado, 'confirmada');
});

test('cobro cuyo preapproval no está guardado: se encuentra por la referencia externa', async () => {
  const d = armar({ cobros: { a1: { ...cobro('a1', 'p1'), preapproval_id: 'pre-viejo' } }, pagos: { p1: pago('p1') },
    pre: { 'pre-viejo': { id: 'pre-viejo', external_reference: 's1', status: 'pending' } } });
  await reservaMensual(d);
  await d.db.prepare("UPDATE suscripciones SET mp_preapproval_id = NULL WHERE id = 's1'").run();
  assert.deepEqual(await procesarCobro(d, env, 'a1'), { estado: 'aprobado', numero: 1 });
  assert.equal((await repo.reservaPorId(d.db, 'r1')).estado, 'confirmada');
});

test('aviso de baja de un preapproval reemplazado por un reintento no cancela la suscripción', async () => {
  const d = armar({ pre: { 'pre-viejo': { id: 'pre-viejo', status: 'cancelled', external_reference: 's1' } } });
  await reservaMensual(d);
  await procesarPreapproval(d, env, 'pre-viejo');
  assert.equal((await sus.porId(d.db, 's1')).estado, 'pendiente');
});

test('cobro cancelado porque el paciente canceló en Mercado Pago: baja del paciente, no cobro fallido', async () => {
  const d = armar({ cobros: { a1: cobro('a1', 'p1'), a2: { ...cobro('a2', 'p2', 'cancelled'), payment: { id: 'p2', status: 'rejected' } } },
    pagos: { p1: pago('p1'), p2: pago('p2', 'rejected') }, pre: { pre1: { id: 'pre1', status: 'cancelled', external_reference: 's1' } } });
  await reservaMensual(d);
  await procesarCobro(d, env, 'a1');
  assert.deepEqual(await procesarCobro(d, env, 'a2'), { estado: 'cancelada' });
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.estado, 'cancelada');
  assert.equal(s.motivo_cancelacion, 'paciente_mp');
  assert.equal(s.penalidad_estado, 'pendiente');
  assert.deepEqual(d.canceladas, []);
  assert.ok(d.correos.some((c) => c.subject === 'Ana Pérez canceló su plan · penalidad pendiente S/80'));
  assert.ok(!d.correos.some((c) => /Cobro fallido/.test(c.subject)));
  const baja = d.correos.find((c) => /quedó cancelado/.test(c.subject));
  assert.doesNotMatch(baja.html, /No pudimos cobrar/);
});

test('cobro fallido con la penalidad ya pagada: la baja no dice «quedan pendientes» y explica el cobro', async () => {
  const d = armar({ cobros: { a1: cobro('a1', 'p1'), a2: { ...cobro('a2', 'p2', 'cancelled'), payment: { id: 'p2', status: 'rejected' } } },
    pagos: { p1: pago('p1'), p2: pago('p2', 'rejected') } });
  await reservaMensual(d);
  await procesarCobro(d, env, 'a1');
  await sus.marcarPenalidadPagada(d.db, { id: 's1', mpPaymentId: 'pp1', ahora: t0 });
  await d.db.prepare("UPDATE suscripciones SET penalidad_centimos = 8000 WHERE id = 's1'").run();
  await procesarCobro(d, env, 'a2');
  const baja = d.correos.find((c) => c.to === 'ana@x.pe' && /quedó cancelado/.test(c.subject));
  assert.doesNotMatch(baja.html, /quedan pendientes/);
  assert.match(baja.html, /Recibimos el pago de la penalidad/);
  assert.match(baja.html, /No pudimos cobrar tu cuota mensual y Mercado Pago ya no lo volverá a intentar\./);
});

test('cobro aprobado tras la baja: se registra sin sumar, sin recibo, alerta una vez y cancela en Mercado Pago', async () => {
  const d = armar({ cobros: { a1: cobro('a1', 'p1'), a2: cobro('a2', 'p2') }, pagos: { p1: pago('p1'), p2: pago('p2') } });
  await reservaMensual(d);
  await procesarCobro(d, env, 'a1');
  await sus.cancelar(d.db, { id: 's1', motivo: 'paciente_boton', ahora: t0 });
  d.correos.length = 0;
  assert.deepEqual(await procesarCobro(d, env, 'a2'), { estado: 'anomalo' });
  await procesarCobro(d, env, 'a2');
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.cobros_aprobados, 1);
  assert.equal(s.estado, 'cancelada');
  const fila = await d.db.prepare("SELECT estado, numero, monto_centimos FROM suscripcion_cobros WHERE mp_payment_id = 'p2'").first();
  assert.deepEqual(fila, { estado: 'approved', numero: 0, monto_centimos: 36000 });
  assert.ok(!d.correos.some((c) => /Recibimos tu pago/.test(c.subject)));
  const alertas = d.correos.filter((c) => /Cobro tras baja o duplicado: devolver y cancelar en Mercado Pago/.test(c.subject));
  assert.equal(alertas.length, 1);
  assert.match(alertas[0].html, /Ana Pérez/);
  assert.match(alertas[0].html, /pre1/);
  assert.match(alertas[0].html, /S\/360/);
  assert.deepEqual(d.canceladas, ['pre1']);
});

test('cobro aprobado de otro preapproval (duplicado de un reintento): no confirma la cita ni manda recibo', async () => {
  const d = armar({ cobros: { a1: { ...cobro('a1', 'p1'), preapproval_id: 'pre-viejo' } }, pagos: { p1: pago('p1') },
    pre: { 'pre-viejo': { id: 'pre-viejo', external_reference: 's1', status: 'authorized' } } });
  await reservaMensual(d);
  assert.deepEqual(await procesarCobro(d, env, 'a1'), { estado: 'anomalo' });
  assert.notEqual((await repo.reservaPorId(d.db, 'r1')).estado, 'confirmada');
  assert.equal((await sus.porId(d.db, 's1')).cobros_aprobados, 0);
  assert.equal((await sus.porId(d.db, 's1')).estado, 'pendiente');
  assert.ok(!d.correos.some((c) => /Recibimos tu pago/.test(c.subject)));
  assert.equal(d.correos.filter((c) => /Cobro tras baja o duplicado/.test(c.subject)).length, 1);
  assert.deepEqual(d.canceladas, ['pre-viejo']);
});

// Suscripción con plan: la fila tiene mp_plan_id y todavía no sabe su preapproval.
async function conPlan(d) {
  await reservaMensual(d);
  await d.db.prepare("UPDATE suscripciones SET mp_preapproval_id = NULL WHERE id = 's1'").run();
  await sus.guardarPlan(d.db, 's1', 'plan1', t0);
}

test('preapproval de nuestro plan sin referencia externa: se asocia y el plan se desactiva', async () => {
  const d = armar({ pre: { pre1: { id: 'pre1', status: 'authorized', preapproval_plan_id: 'plan1' } } });
  await conPlan(d);
  assert.deepEqual(await procesarPreapproval(d, env, 'pre1'), { estado: 'authorized' });
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.mp_preapproval_id, 'pre1');
  assert.equal(s.estado, 'pendiente');
  assert.deepEqual(d.desactivados, ['plan1']);
  await procesarPreapproval(d, env, 'pre1');
  assert.deepEqual(d.desactivados, ['plan1', 'plan1']); // idempotente: cada aviso authorized lo pide de nuevo
});

test('si desactivar el plan falla, el preapproval igual queda asociado', async () => {
  const d = armar({ pre: { pre1: { id: 'pre1', status: 'authorized', preapproval_plan_id: 'plan1' } } });
  await conPlan(d);
  d.mp.desactivarPlan = async () => { throw new Error('caído'); };
  assert.deepEqual(await procesarPreapproval(d, env, 'pre1'), { estado: 'authorized' });
  assert.equal((await sus.porId(d.db, 's1')).mp_preapproval_id, 'pre1');
});

test('cobro que llega antes que el preapproval: se asocia por el plan y confirma la cita', async () => {
  const d = armar({ cobros: { a1: cobro('a1', 'p1') }, pagos: { p1: pago('p1') },
    pre: { pre1: { id: 'pre1', status: 'authorized', preapproval_plan_id: 'plan1' } } });
  await conPlan(d);
  assert.deepEqual(await procesarCobro(d, env, 'a1'), { estado: 'aprobado', numero: 1 });
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.mp_preapproval_id, 'pre1');
  assert.equal(s.cobros_aprobados, 1);
  assert.equal((await repo.reservaPorId(d.db, 'r1')).estado, 'confirmada');
  assert.deepEqual(d.desactivados, ['plan1']);
});

// Caso real del 10-nov-2026 (prueba de S/5): la primera tarjeta es rechazada y el paciente paga con otra.
// Mercado Pago crea un segundo preapproval del mismo plan; ese es el que paga.
test('tarjeta rechazada y pago con otra (segundo preapproval del mismo plan): se queda con la suscripción, confirma y cancela el primero', async () => {
  const d = armar({
    cobros: { a0: { ...cobro('a0', 'p0'), status: 'recycling', payment: { id: 'p0', status: 'rejected' } }, a1: { ...cobro('a1', 'p1'), preapproval_id: 'pre2' } },
    pagos: { p0: pago('p0', 'rejected'), p1: pago('p1') },
    pre: { pre1: { id: 'pre1', status: 'pending', preapproval_plan_id: 'plan1' }, pre2: { id: 'pre2', status: 'authorized', preapproval_plan_id: 'plan1' } } });
  await reservaMensual(d);
  await d.db.prepare("UPDATE suscripciones SET mp_plan_id = 'plan1' WHERE id = 's1'").run();
  await procesarCobro(d, env, 'a0');
  assert.deepEqual(await procesarCobro(d, env, 'a1'), { estado: 'aprobado', numero: 1 });
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.mp_preapproval_id, 'pre2');
  assert.equal(s.cobros_aprobados, 1);
  assert.equal(s.estado, 'activa');
  assert.equal((await repo.reservaPorId(d.db, 'r1')).estado, 'confirmada');
  assert.equal(alertas(d).length, 0);
  assert.equal(d.correos.filter((c) => /Recibimos tu pago/.test(c.subject)).length, 1);
  assert.deepEqual(d.canceladas, ['pre1']);
  // El aviso posterior del primero (ya cancelado) no es una baja.
  d.mp.obtenerSuscripcion = async (id) => (id === 'pre1' ? { id: 'pre1', status: 'cancelled', preapproval_plan_id: 'plan1' } : null);
  assert.deepEqual(await procesarPreapproval(d, env, 'pre1'), { estado: 'reemplazada' });
  assert.equal((await sus.porId(d.db, 's1')).estado, 'activa');
});

test('si Mercado Pago ya canceló el preapproval de la tarjeta rechazada, no se cancela de nuevo ni se avisa «Cancelar a mano»', async () => {
  const d = armar({ cobros: { a1: { ...cobro('a1', 'p1'), preapproval_id: 'pre2' } }, pagos: { p1: pago('p1') },
    pre: { pre1: { id: 'pre1', status: 'cancelled', preapproval_plan_id: 'plan1' }, pre2: { id: 'pre2', status: 'authorized', preapproval_plan_id: 'plan1' } } });
  d.mp.cancelarSuscripcion = async (id) => { if (d.mp.obtenerSuscripcion && (await d.mp.obtenerSuscripcion(id))?.status === 'cancelled') throw new Error('400 ya cancelada'); d.canceladas.push(id); };
  await reservaMensual(d);
  await d.db.prepare("UPDATE suscripciones SET mp_plan_id = 'plan1' WHERE id = 's1'").run();
  assert.deepEqual(await procesarCobro(d, env, 'a1'), { estado: 'aprobado', numero: 1 });
  assert.deepEqual(d.canceladas, []);
  assert.equal(d.correos.filter((c) => /Cancelar a mano/.test(c.subject)).length, 0);
});

test('sincronizarSuscripcion revisa todos los preapprovals del plan: recupera el pago con otra tarjeta que Mercado Pago no avisó', async () => {
  const cobros = { a0: { ...cobro('a0', 'p0'), status: 'recycling', payment: { id: 'p0', status: 'rejected' } }, a1: { ...cobro('a1', 'p1'), preapproval_id: 'pre2' } };
  const d = armar({ cobros, pagos: { p0: pago('p0', 'rejected'), p1: pago('p1') },
    pre: { pre1: { id: 'pre1', status: 'cancelled', preapproval_plan_id: 'plan1' }, pre2: { id: 'pre2', status: 'authorized', preapproval_plan_id: 'plan1' } },
    planes: { plan1: [{ id: 'pre1' }, { id: 'pre2' }] } });
  const revisados = [];
  d.mp.buscarCobrosSuscripcion = async (pre) => { revisados.push(pre); return pre === 'pre1' ? [cobros.a0] : [cobros.a1]; };
  await reservaMensual(d);
  await d.db.prepare("UPDATE suscripciones SET mp_plan_id = 'plan1' WHERE id = 's1'").run();
  assert.equal(await sincronizarSuscripcion(d, env, await sus.porId(d.db, 's1')), true);
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.estado, 'activa');
  assert.equal(s.mp_preapproval_id, 'pre2');
  assert.equal(s.cobros_aprobados, 1);
  assert.equal(d.correos.filter((c) => /Recibimos tu pago/.test(c.subject)).length, 1);
  assert.equal(alertas(d).length, 0);
  assert.deepEqual(revisados, ['pre2', 'pre1']); // primero los otros del plan, al final el guardado
});

test('sincronizarSuscripcion sin preapproval guardado ni en el plan: false, sin tocar nada', async () => {
  const d = armar();
  await conPlan(d);
  assert.equal(await sincronizarSuscripcion(d, env, await sus.porId(d.db, 's1')), false);
  assert.equal((await sus.porId(d.db, 's1')).estado, 'pendiente');
});

test('cobro rechazado de un segundo preapproval del mismo plan sin cobros todavía: se registra, sin baja ni alerta', async () => {
  const d = armar({ cobros: { a1: { ...cobro('a1', 'p1', 'cancelled'), preapproval_id: 'pre2' } }, pagos: { p1: pago('p1', 'rejected') },
    pre: { pre1: { id: 'pre1', status: 'authorized', preapproval_plan_id: 'plan1' }, pre2: { id: 'pre2', status: 'authorized', preapproval_plan_id: 'plan1' } } });
  await reservaMensual(d);
  await d.db.prepare("UPDATE suscripciones SET mp_plan_id = 'plan1' WHERE id = 's1'").run();
  await procesarCobro(d, env, 'a1');
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.estado, 'pendiente');
  assert.equal(s.mp_preapproval_id, 'pre1');
  assert.deepEqual(d.canceladas, []);
  assert.equal(d.correos.length, 0);
});

test('cobro de un segundo preapproval del mismo plan cuando ya hubo un cobro: anómalo, no suma', async () => {
  const d = armar({ cobros: { a1: { ...cobro('a1', 'p1'), preapproval_id: 'pre2' } }, pagos: { p1: pago('p1') },
    pre: { pre2: { id: 'pre2', status: 'authorized', preapproval_plan_id: 'plan1' } } });
  await reservaMensual(d);
  await d.db.prepare("UPDATE suscripciones SET mp_plan_id = 'plan1', estado = 'activa', cobros_aprobados = 1 WHERE id = 's1'").run();
  assert.deepEqual(await procesarCobro(d, env, 'a1'), { estado: 'anomalo' });
  assert.equal(d.correos.filter((c) => /Cobro tras baja o duplicado/.test(c.subject)).length, 1);
  assert.equal((await sus.porId(d.db, 's1')).mp_preapproval_id, 'pre1');
  assert.equal((await sus.porId(d.db, 's1')).cobros_aprobados, 1);
  assert.deepEqual(d.canceladas, ['pre2']);
});

test('página de regreso sin preapproval guardado: lo busca por el plan y procesa el primer cobro', async () => {
  const d = armar({ cobros: { a1: cobro('a1', 'p1') }, pagos: { p1: pago('p1') }, planes: { plan1: { id: 'pre1', status: 'authorized', preapproval_plan_id: 'plan1' } } });
  await conPlan(d);
  await sincronizarDeReserva(d, env, 'r1');
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.mp_preapproval_id, 'pre1');
  assert.equal(s.cobros_aprobados, 1);
  assert.equal((await repo.reservaPorId(d.db, 'r1')).estado, 'confirmada');
  assert.deepEqual(d.desactivados, ['plan1']);
});

test('página de regreso antes de que el paciente autorice: no hay preapproval y no pasa nada', async () => {
  const d = armar();
  await conPlan(d);
  await sincronizarDeReserva(d, env, 'r1');
  assert.equal((await sus.porId(d.db, 's1')).mp_preapproval_id, null);
  assert.deepEqual(d.desactivados, []);
});

const alertas = (d) => d.correos.filter((c) => /Cobro tras baja o duplicado: devolver y cancelar en Mercado Pago/.test(c.subject));

test('dos preapprovals del mismo plan a la vez: uno cuenta y el otro avisa como anómalo', async () => {
  const d = armar({ cobros: { a1: cobro('a1', 'p1'), a2: { ...cobro('a2', 'p2'), preapproval_id: 'pre2' } }, pagos: { p1: pago('p1'), p2: pago('p2') },
    pre: { pre1: { id: 'pre1', status: 'authorized', preapproval_plan_id: 'plan1' }, pre2: { id: 'pre2', status: 'authorized', preapproval_plan_id: 'plan1' } } });
  await conPlan(d);
  const res = await Promise.all([procesarCobro(d, env, 'a1'), procesarCobro(d, env, 'a2')]);
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.cobros_aprobados, 1);
  assert.deepEqual(res.map((r) => r.estado).sort(), ['anomalo', 'aprobado']);
  const perdedor = s.mp_preapproval_id === 'pre1' ? 'pre2' : 'pre1';
  // Si gana el segundo, él cancela el primero y el primero también cancela el suyo: puede pedirse dos veces.
  assert.deepEqual([...new Set(d.canceladas)], [perdedor]);
  assert.equal(alertas(d).length, 1);
  assert.equal(d.correos.filter((c) => /Recibimos tu pago/.test(c.subject)).length, 1);
});

test('cobro de un plan reemplazado por un reintento: anómalo, avisa, cancela y no manda recibo', async () => {
  const d = armar({ cobros: { a1: { ...cobro('a1', 'p1'), preapproval_id: 'pre-viejo' } }, pagos: { p1: pago('p1') },
    pre: { 'pre-viejo': { id: 'pre-viejo', status: 'authorized', preapproval_plan_id: 'plan1' } } });
  await conPlan(d);
  await sus.guardarPlan(d.db, 's1', 'plan2', t0);
  assert.deepEqual(await procesarCobro(d, env, 'a1'), { estado: 'anomalo' });
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.cobros_aprobados, 0);
  assert.equal(s.mp_preapproval_id, null);
  assert.notEqual((await repo.reservaPorId(d.db, 'r1')).estado, 'confirmada');
  assert.equal(alertas(d).length, 1);
  assert.match(alertas(d)[0].html, /link de pago que se reemplazó/);
  assert.deepEqual(d.canceladas, ['pre-viejo']);
  assert.ok(!d.correos.some((c) => /Recibimos tu pago/.test(c.subject)));
});

test('preapproval autorizado de un plan reemplazado: se cancela en Mercado Pago, sin baja', async () => {
  const d = armar({ pre: { 'pre-viejo': { id: 'pre-viejo', status: 'authorized', preapproval_plan_id: 'plan1' } } });
  await conPlan(d);
  await sus.guardarPlan(d.db, 's1', 'plan2', t0);
  assert.deepEqual(await procesarPreapproval(d, env, 'pre-viejo'), { estado: 'reemplazada' });
  assert.deepEqual(d.canceladas, ['pre-viejo']);
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.estado, 'pendiente');
  assert.equal(s.mp_preapproval_id, null);
  d.mp.obtenerSuscripcion = async (id) => ({ id, status: 'cancelled', preapproval_plan_id: 'plan1' });
  await procesarPreapproval(d, env, 'pre-viejo');
  assert.deepEqual(d.canceladas, ['pre-viejo']); // el aviso de su cancelación no la cancela otra vez
});

test('cobro aprobado de un plan que no es de ninguna suscripción: avisa al equipo', async () => {
  const d = armar({ cobros: { z: { ...cobro('z', 'pz'), preapproval_id: 'pre-x' }, y: { ...cobro('y', 'py'), preapproval_id: 'pre-x' } },
    pagos: { pz: pago('pz'), py: pago('py', 'rejected') }, pre: { 'pre-x': { id: 'pre-x', status: 'authorized', preapproval_plan_id: 'plan-x' } } });
  assert.deepEqual(await procesarCobro(d, env, 'z'), { estado: 'desconocido' });
  assert.equal(alertas(d).length, 1);
  assert.match(alertas(d)[0].html, /plan-x/);
  assert.deepEqual(await procesarCobro(d, env, 'y'), { estado: 'desconocido' });
  assert.equal(alertas(d).length, 1); // un cobro no aprobado no avisa
});

// La cuenta de Mercado Pago también tiene planes creados a mano (spec 2026-11-09): sus cobros no son de la web.
const conPlanAjeno = (reason) => armar({ cobros: { z: { ...cobro('z', 'pz'), preapproval_id: 'pre-x' } }, pagos: { pz: pago('pz') },
  pre: { 'pre-x': { id: 'pre-x', status: 'authorized', preapproval_plan_id: 'plan-x', reason } } });

test('cobro aprobado de un plan hecho a mano (reason sin el prefijo): se registra aparte, sin alerta ni cancelar', async () => {
  const d = conPlanAjeno('Prueba S/5');
  assert.deepEqual(await procesarCobro(d, env, 'z'), { estado: 'externa' });
  assert.equal(alertas(d).length, 0);
  assert.deepEqual([d.canceladas, d.desactivados], [[], []]);
});

test('cobro aprobado de un plan de la web que no está en la base: avisa', async () => {
  const d = conPlanAjeno('AJL Nutrición · Constancia · 3 meses');
  assert.deepEqual(await procesarCobro(d, env, 'z'), { estado: 'desconocido' });
  assert.equal(alertas(d).length, 1);
});

test('preapproval todavía pendiente: se asocia pero el plan no se desactiva', async () => {
  const d = armar({ pre: { pre1: { id: 'pre1', status: 'pending', preapproval_plan_id: 'plan1' } } });
  await conPlan(d);
  await procesarPreapproval(d, env, 'pre1');
  assert.equal((await sus.porId(d.db, 's1')).mp_preapproval_id, 'pre1');
  assert.deepEqual(d.desactivados, []);
});

test('asociado mientras estaba pendiente: el aviso authorized posterior desactiva el plan una vez', async () => {
  const pre = { pre1: { id: 'pre1', status: 'pending', preapproval_plan_id: 'plan1' } };
  const d = armar({ pre });
  await conPlan(d);
  await procesarPreapproval(d, env, 'pre1');
  assert.deepEqual(d.desactivados, []);
  pre.pre1 = { ...pre.pre1, status: 'authorized' };
  assert.deepEqual(await procesarPreapproval(d, env, 'pre1'), { estado: 'authorized' });
  assert.deepEqual(d.desactivados, ['plan1']);
});

test('primer cobro aprobado desactiva el plan aunque la fila se encuentre por su preapproval', async () => {
  const d = armar({ cobros: { a1: cobro('a1', 'p1'), a2: cobro('a2', 'p2') }, pagos: { p1: pago('p1'), p2: pago('p2') } });
  await conPlan(d);
  await sus.asociarPreapproval(d.db, 's1', 'pre1', t0);
  await procesarCobro(d, env, 'a1');
  await procesarCobro(d, env, 'a2');
  assert.deepEqual(d.desactivados, ['plan1']); // solo con el cobro número 1
});

test('aviso de un segundo preapproval del mismo plan sin cobros todavía: no se cancela (puede ser otra tarjeta)', async () => {
  const d = armar({ pre: { pre2: { id: 'pre2', status: 'authorized', preapproval_plan_id: 'plan1' } } });
  await conPlan(d);
  await sus.asociarPreapproval(d.db, 's1', 'pre1', t0);
  assert.deepEqual(await procesarPreapproval(d, env, 'pre2'), { estado: 'en_espera' });
  assert.deepEqual(d.canceladas, []);
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.estado, 'pendiente');
  assert.equal(s.mp_preapproval_id, 'pre1');
  assert.deepEqual(d.desactivados, []);
});

test('aviso de un segundo preapproval del mismo plan cuando ya hubo un cobro: se cancela, sin baja', async () => {
  const d = armar({ pre: { pre2: { id: 'pre2', status: 'authorized', preapproval_plan_id: 'plan1' } } });
  await conPlan(d);
  await sus.asociarPreapproval(d.db, 's1', 'pre1', t0);
  await d.db.prepare("UPDATE suscripciones SET estado = 'activa', cobros_aprobados = 1 WHERE id = 's1'").run();
  assert.deepEqual(await procesarPreapproval(d, env, 'pre2'), { estado: 'reemplazada' });
  assert.deepEqual(d.canceladas, ['pre2']);
  assert.equal((await sus.porId(d.db, 's1')).estado, 'activa');
});

test('reintento tras soltar el preapproval: sus avisos van por el plan reemplazado, sin baja', async () => {
  const pre = { pre0: { id: 'pre0', status: 'pending', preapproval_plan_id: 'plan1' } };
  const d = armar({ pre });
  await conPlan(d);
  await procesarPreapproval(d, env, 'pre0'); // pendiente: se asocia
  await sus.guardarPlan(d.db, 's1', 'plan2', t0); // /pagar de nuevo: plan nuevo, suelta pre0
  pre.pre0 = { ...pre.pre0, status: 'cancelled' }; // /pagar lo canceló
  assert.deepEqual(await procesarPreapproval(d, env, 'pre0'), { estado: 'reemplazada' });
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.mp_preapproval_id, null);
  assert.equal(s.estado, 'pendiente');
  assert.deepEqual(d.canceladas, []);
});

test('cobro aprobado y cancelación procesados tarde: cuenta el cobro 1 y luego la baja con penalidad', async () => {
  // Cuando llega el cobro, Mercado Pago ya dice que el preapproval está cancelado.
  const d = armar({ cobros: { a1: cobro('a1', 'p1') }, pagos: { p1: pago('p1') },
    pre: { pre1: { id: 'pre1', status: 'cancelled', preapproval_plan_id: 'plan1' } } });
  await conPlan(d);
  assert.deepEqual(await procesarCobro(d, env, 'a1'), { estado: 'aprobado', numero: 1 });
  assert.equal((await sus.porId(d.db, 's1')).mp_preapproval_id, 'pre1');
  assert.equal((await repo.reservaPorId(d.db, 'r1')).estado, 'confirmada');
  assert.deepEqual(await procesarPreapproval(d, env, 'pre1'), { estado: 'cancelada' });
  await procesarPreapproval(d, env, 'pre1');
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.estado, 'cancelada');
  assert.equal(s.motivo_cancelacion, 'paciente_mp');
  assert.equal(s.cobros_aprobados, 1);
  assert.equal(s.penalidad_estado, 'pendiente');
  assert.equal(s.penalidad_centimos, 8000);
  assert.equal(d.correos.filter((c) => c.to === 'ana@x.pe' && /quedó cancelado/.test(c.subject)).length, 1);
  assert.ok(d.correos.some((c) => c.subject === 'Ana Pérez canceló su plan · penalidad pendiente S/80'));
});

test('solo llega el aviso de cancelación, sin preapproval guardado: se asocia y es baja del paciente', async () => {
  const d = armar({ pre: { pre1: { id: 'pre1', status: 'cancelled', preapproval_plan_id: 'plan1' } } });
  await conPlan(d);
  assert.deepEqual(await procesarPreapproval(d, env, 'pre1'), { estado: 'cancelada' });
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.mp_preapproval_id, 'pre1');
  assert.equal(s.estado, 'cancelada');
  assert.equal(s.motivo_cancelacion, 'paciente_mp');
});

test('por la referencia externa se asocia solo si la fila no tiene uno', async () => {
  const d = armar({ pre: { preA: { id: 'preA', status: 'authorized', external_reference: 's1' } } });
  await reservaMensual(d);
  await d.db.prepare("UPDATE suscripciones SET mp_preapproval_id = NULL WHERE id = 's1'").run();
  // Otro aviso gana entre la lectura y la escritura.
  const prepare = d.db.prepare.bind(d.db);
  let una = true;
  d.db.prepare = (sql) => {
    if (una && sql.includes('mp_preapproval_id IS NULL')) {
      una = false;
      return { bind: (...a) => ({ run: async () => {
        await prepare("UPDATE suscripciones SET mp_preapproval_id = 'preB' WHERE id = 's1'").run();
        return prepare(sql).bind(...a).run();
      } }) };
    }
    return prepare(sql);
  };
  assert.deepEqual(await procesarPreapproval(d, env, 'preA'), { estado: 'reemplazada' });
  assert.equal((await sus.porId(d.db, 's1')).mp_preapproval_id, 'preB');
  assert.deepEqual(d.canceladas, ['preA']);
});

test('cobro programado sin payment.id y luego con pago: la fila ap- pasa al id real, cuenta una vez y manda un recibo', async () => {
  const cobros = { a1: { ...cobro('a1', null, 'scheduled'), payment: undefined } };
  const d = armar({ cobros, pagos: { p1: pago('p1') } });
  await reservaMensual(d);
  assert.equal((await procesarCobro(d, env, 'a1')).estado, 'pending');
  assert.equal((await sus.porId(d.db, 's1')).cobros_aprobados, 0);
  cobros.a1 = cobro('a1', 'p1');
  await sincronizarPreapproval(d, env, 'pre1');
  await sincronizarPreapproval(d, env, 'pre1');
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.cobros_aprobados, 1);
  const filas = (await d.db.prepare('SELECT mp_payment_id, estado, numero FROM suscripcion_cobros').all()).results;
  assert.deepEqual(filas.map((f) => [f.mp_payment_id, f.estado, f.numero]), [['p1', 'approved', 1]]);
  assert.equal(d.correos.filter((c) => /Recibimos tu pago/.test(c.subject)).length, 1);
});

// Caso real del 12-nov-2026: el plan del primer link de Fiorella (que ella no usó) siguió vivo en Mercado Pago
// y, cinco días después, otro paciente (Juan Carlos) lo pagó con un link mandado a mano. La web le asignó el pago
// a Fiorella y le mandó el recibo. Los pacientes reales pagan 1 a 3 minutos después de crear el plan.
const horas = (h) => new Date(t0.getTime() + h * 3600000).toISOString();
const pagoAjeno = (id) => ({ ...pago(id), payer: { email: 'juan@x.pe' }, card: { cardholder: { name: 'JUAN BAUTISTA' } } });
const planViejo = (d) => d.correos.filter((c) => /Pago en un link viejo/.test(c.subject));

test('cobro de un plan que se pagó más de 24 h después de crearse: no se asigna, no avisa al paciente y alerta una vez', async () => {
  const d = armar({ cobros: { a9: { ...cobro('a9', 'p9'), preapproval_id: 'pre9' } }, pagos: { p9: pagoAjeno('p9') },
    pre: { pre9: { id: 'pre9', status: 'authorized', preapproval_plan_id: 'plan1', date_created: horas(120) } } });
  await conPlan(d);
  assert.deepEqual(await procesarCobro(d, env, 'a9'), { estado: 'plan_viejo' });
  await procesarCobro(d, env, 'a9'); // aviso repetido
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.mp_preapproval_id, null);
  assert.equal(s.cobros_aprobados, 0);
  assert.equal(s.estado, 'pendiente');
  assert.notEqual((await repo.reservaPorId(d.db, 'r1')).estado, 'confirmada');
  assert.equal(d.correos.filter((c) => c.to === 'ana@x.pe').length, 0);
  const a = planViejo(d);
  assert.equal(a.length, 1);
  assert.match(a[0].html, /S\/360/);
  assert.match(a[0].html, /pre9/);
  assert.match(a[0].html, /JUAN BAUTISTA/);
  assert.match(a[0].html, /juan@x\.pe/);
  assert.match(a[0].html, /Ana Pérez/);
  // No se cancela ni se desactiva nada: puede ser un paciente real que hay que asignar a mano.
  assert.deepEqual(d.canceladas, []);
  assert.deepEqual(d.desactivados, []);
});

test('cobro todavía pendiente de un plan viejo: devuelve el estado del pago (para la revisión de 15 s) y no alerta', async () => {
  const d = armar({ cobros: { a9: { ...cobro('a9', 'p9'), preapproval_id: 'pre9' } }, pagos: { p9: pago('p9', 'pending') },
    pre: { pre9: { id: 'pre9', status: 'authorized', preapproval_plan_id: 'plan1', date_created: horas(120) } } });
  await conPlan(d);
  assert.deepEqual(await procesarCobro(d, env, 'a9'), { estado: 'pending' });
  assert.equal(planViejo(d).length, 0);
  d.mp.obtenerPago = async () => pagoAjeno('p9');
  assert.deepEqual(await procesarCobro(d, env, 'a9'), { estado: 'plan_viejo' });
  assert.equal(planViejo(d).length, 1);
});

test('aviso del preapproval de un plan viejo: no se asocia, no se desactiva el plan ni se cancela', async () => {
  const d = armar({ pre: { pre9: { id: 'pre9', status: 'authorized', preapproval_plan_id: 'plan1', date_created: horas(120) } } });
  await conPlan(d);
  assert.deepEqual(await procesarPreapproval(d, env, 'pre9'), { estado: 'plan_viejo' });
  assert.equal((await sus.porId(d.db, 's1')).mp_preapproval_id, null);
  assert.deepEqual(d.desactivados, []);
  assert.deepEqual(d.canceladas, []);
});

test('un plan viejo tampoco se queda con la suscripción por «otra tarjeta»', async () => {
  const d = armar({ cobros: { a9: { ...cobro('a9', 'p9'), preapproval_id: 'pre9' } }, pagos: { p9: pagoAjeno('p9') },
    pre: { pre9: { id: 'pre9', status: 'authorized', preapproval_plan_id: 'plan1', date_created: horas(120) } } });
  await conPlan(d);
  await d.db.prepare("UPDATE suscripciones SET mp_preapproval_id = 'pre1' WHERE id = 's1'").run(); // tarjeta rechazada antes
  assert.deepEqual(await procesarCobro(d, env, 'a9'), { estado: 'plan_viejo' });
  const s = await sus.porId(d.db, 's1');
  assert.equal(s.mp_preapproval_id, 'pre1');
  assert.equal(s.cobros_aprobados, 0);
  assert.equal(planViejo(d).length, 1);
});

test('pagado dentro de las 24 h de creado el plan: se asigna como siempre', async () => {
  const d = armar({ cobros: { a1: cobro('a1', 'p1') }, pagos: { p1: pago('p1') },
    pre: { pre1: { id: 'pre1', status: 'authorized', preapproval_plan_id: 'plan1', date_created: horas(23) } } });
  await conPlan(d);
  assert.deepEqual(await procesarCobro(d, env, 'a1'), { estado: 'aprobado', numero: 1 });
  assert.equal((await sus.porId(d.db, 's1')).mp_preapproval_id, 'pre1');
  assert.equal(planViejo(d).length, 0);
});

// Respaldo diario (13-nov-2026): Mercado Pago a veces avisa el cobro mensual cuando todavía está pendiente y no
// vuelve a avisar al aprobarse. Una vez al día la web revisa los cobros de las suscripciones activas.
const envRespaldo = { ...env, AVISOS_RESPALDO: 'joaquin@x.pe, ale@x.pe' };
const respaldo = (d) => d.correos.filter((c) => /Respaldo diario de cobros/.test(c.subject));
async function activaConUnCobro(d) {
  await reservaMensual(d);
  await procesarCobro(d, env, 'a1');
  d.correos.length = 0;
}

test('respaldo: recupera el cobro 2 que Mercado Pago aprobó sin avisar, manda el recibo y avisa solo a Joaquín y Alejandro', async () => {
  const cobros = { a1: cobro('a1', 'p1') };
  const pagos = { p1: pago('p1') };
  const d = armar({ cobros, pagos });
  await activaConUnCobro(d);
  cobros.a2 = cobro('a2', 'p2');
  pagos.p2 = pago('p2', 'pending');
  await procesarCobro(d, env, 'a2'); // el aviso llegó con el cobro pendiente
  pagos.p2 = pago('p2'); // Mercado Pago lo aprobó después y no avisó
  const r = await barrerSuscripciones(d, envRespaldo);
  assert.equal(r.recuperados, 1);
  assert.equal(r.revisados, 1); // el cobro 1 ya estaba aprobado: no se vuelve a pedir
  assert.equal((await sus.porId(d.db, 's1')).cobros_aprobados, 2);
  assert.equal(d.correos.filter((c) => c.to === 'ana@x.pe' && /cobro 2 de 3/.test(c.subject)).length, 1);
  const a = respaldo(d);
  assert.equal(a.length, 1);
  assert.deepEqual(a[0].to, ['joaquin@x.pe', 'ale@x.pe']);
  assert.match(a[0].html, /Ana Pérez/);
  assert.match(a[0].html, /cobro 2/);
  // Al día siguiente no hay nada nuevo: no se repite.
  assert.equal((await barrerSuscripciones(d, envRespaldo)).recuperados, 0);
  assert.equal(respaldo(d).length, 1);
});

test('respaldo sin novedades: no manda correo', async () => {
  const d = armar({ cobros: { a1: cobro('a1', 'p1') }, pagos: { p1: pago('p1') } });
  await activaConUnCobro(d);
  const r = await barrerSuscripciones(d, envRespaldo);
  assert.deepEqual(r, { suscripciones: 1, revisados: 0, recuperados: 0, errores: 0 });
  assert.equal(d.correos.length, 0);
});

test('respaldo: si Mercado Pago falla con una suscripción, sigue con las demás y avisa del error', async () => {
  const d = armar({ cobros: { a1: cobro('a1', 'p1') }, pagos: { p1: pago('p1') } });
  await activaConUnCobro(d);
  await sus.crear(d.db, { id: 's2', token: 't2', producto: 'constancia', duracion_meses: 3, cuota_centimos: 36000, precio_mes_centimos: 44000,
    estado: 'activa', cobros_aprobados: 1, nombre: 'Beto Ruiz', email: 'b@x.pe', mp_preapproval_id: 'preX', creado_en: t0.toISOString() });
  const buscar = d.mp.buscarCobrosSuscripcion;
  d.mp.buscarCobrosSuscripcion = async (id) => { if (id === 'preX') throw new Error('MP caído'); return buscar(id); };
  const r = await barrerSuscripciones(d, envRespaldo);
  assert.equal(r.suscripciones, 2);
  assert.equal(r.errores, 1);
  const a = respaldo(d);
  assert.equal(a.length, 1);
  assert.match(a[0].html, /Beto Ruiz/);
  assert.match(a[0].html, /MP caído/);
});

test('respaldo sin AVISOS_RESPALDO configurado: revisa igual y no manda correo', async () => {
  const cobros = { a1: cobro('a1', 'p1') };
  const pagos = { p1: pago('p1') };
  const d = armar({ cobros, pagos });
  await activaConUnCobro(d);
  cobros.a2 = cobro('a2', 'p2');
  pagos.p2 = pago('p2');
  assert.equal((await barrerSuscripciones(d, env)).recuperados, 1);
  assert.equal(respaldo(d).length, 0);
});

// ─── Citas por cobro (spec 2026-11-26) ───────────────────────────────────────
const avisos = (d) => d.correos.filter((c) => /agendar sus citas/.test(c.subject));
const externos = async (d) => (await d.db.prepare('SELECT * FROM sus_externa_cobros ORDER BY numero').all()).results;
// Desde cuándo se avisan los cobros hechos a mano (en producción lo escribe la migración).
const desde = (d, iso) => d.db.prepare("UPDATE sync_estado SET valor = ?1 WHERE clave = 'citas_por_cobro_desde'").bind(iso).run();
function aMano({ reason = '3 meses - 2 sesiones mes', estado = 'approved', fecha = '2026-10-05T14:00:00.000-04:00' } = {}) {
  return armar({ cobros: { z: { ...cobro('z', 'pz'), preapproval_id: 'pre-x' } },
    pagos: { pz: { ...pago('pz', estado), date_approved: fecha } },
    pre: { 'pre-x': { id: 'pre-x', status: 'authorized', preapproval_plan_id: 'plan-x', reason, payer_first_name: 'Marta', payer_last_name: '<Prueba>',
      auto_recurring: { transaction_amount: 360 } } } });
}

test('cobro intermedio de la web: avisa al equipo una vez; el primero y el último ya tienen su aviso', async () => {
  const d = armar({ cobros: { a1: cobro('a1', 'p1'), a2: cobro('a2', 'p2'), a3: cobro('a3', 'p3') }, pagos: { p1: pago('p1'), p2: pago('p2'), p3: pago('p3') } });
  await reservaMensual(d);
  await procesarCobro(d, env, 'a1');
  assert.equal(avisos(d).length, 0);
  await Promise.all([procesarCobro(d, env, 'a2'), procesarCobro(d, env, 'a2')]);
  await procesarCobro(d, env, 'a2');
  assert.equal(avisos(d).length, 1);
  assert.equal(avisos(d)[0].subject, 'Pago de Ana Pérez: agendar sus citas');
  assert.deepEqual(avisos(d)[0].to, ['r@x.pe', 'i@x.pe', 'a@x.pe']);
  assert.match(avisos(d)[0].html, /cobro 2 de 3/);
  assert.match(avisos(d)[0].html, /Faltan agendar: <strong>4<\/strong>/);
  await procesarCobro(d, env, 'a3');
  assert.equal(avisos(d).length, 1);
});

test('cobro hecho a mano: se registra una vez aunque llegue dos veces, avisa al equipo y no le escribe al paciente', async () => {
  const d = aMano();
  await desde(d, '2026-10-01T00:00:00.000Z');
  await Promise.all([procesarCobro(d, env, 'z'), procesarCobro(d, env, 'z')]);
  await procesarCobro(d, env, 'z');
  assert.deepEqual((await externos(d)).map((c) => [c.mp_payment_id, c.numero, c.monto_centimos, c.cobrado_en]), [['pz', 1, 36000, '2026-10-05T18:00:00.000Z']]);
  assert.equal(d.correos.length, 1);
  assert.equal(avisos(d)[0].subject, 'Pago de Marta <Prueba> (sin asignar): agendar sus citas');
  assert.match(avisos(d)[0].html, /Marta &lt;Prueba&gt;/);
  assert.deepEqual([d.canceladas, d.desactivados], [[], []]);
});

test('hecha a mano pendiente: no cuenta; cuando se aprueba, sí', async () => {
  const d = aMano({ estado: 'pending' });
  await desde(d, '2026-10-01T00:00:00.000Z');
  await procesarCobro(d, env, 'z');
  assert.equal((await externos(d)).length, 0);
  assert.equal(d.correos.length, 0);
  d.mp.obtenerPago = async () => ({ ...pago('pz'), date_approved: '2026-10-05T14:00:00.000-04:00' });
  await procesarCobro(d, env, 'z');
  assert.equal((await externos(d)).length, 1);
  assert.equal(avisos(d).length, 1);
});

test('hecha a mano cobrada antes de publicar: se registra sin correo', async () => {
  const d = aMano({ fecha: '2026-09-20T10:00:00.000-04:00' });
  await desde(d, '2026-10-01T00:00:00.000Z');
  await procesarCobro(d, env, 'z');
  assert.equal((await externos(d)).length, 1);
  assert.equal(d.correos.length, 0);
});

test('preapproval sin reason ni suscripción: se trata como de la web y no se registra aparte', async () => {
  const d = aMano({ reason: null });
  assert.deepEqual(await procesarCobro(d, env, 'z'), { estado: 'desconocido' });
  assert.equal((await externos(d)).length, 0);
});
