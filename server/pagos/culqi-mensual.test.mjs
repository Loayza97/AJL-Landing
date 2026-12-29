// Cliente del cobro mensual con Culqi. Las respuestas son las reales de sus llaves de prueba (29-dic-2026), recortadas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearCulqi } from './culqi.mjs';

const SXN = 'sxn_test_A2luEVjr3aWq8CpF';
const PLN = 'pln_test_PhrMMUW3KGvHQ9Yn';
const CHR = 'chr_test_VF0RmTZqoRGquKrW';
const SUS = '11111111-2222-3333-4444-555555555555';
const leida = (o = {}, cargo = {}) => ({ id: SXN, status: 3, creation_date: 1798583173, next_billing_date: 1801261575, current_period: 1, active_card: 'crd_test_1',
  plan: { plan_id: PLN, name: 'AJL', amount: 36000, currency: 'PEN', interval_unit_time: 3 },
  periods: [{ period: 1, status: 1, charges: [{ charge_id: CHR, charger_status: 1, charge_day: 1798583178, error: '', amount: 36000, currency: 'PEN', ...cargo }] }], ...o });

function con(preparadas) {
  const rutas = { 'GET /customers?': [200, { data: [] }], ...preparadas };
  const pedidos = [];
  const c = crearCulqi({ CULQI_SECRET_KEY: 'sk_test_x' }, async (url, init) => {
    const ruta = `${init.method} ${url.replace('https://api.culqi.com/v2', '')}`;
    pedidos.push({ ruta, cuerpo: init.body ? JSON.parse(init.body) : null });
    const clave = Object.keys(rutas).find((k) => ruta.startsWith(k));
    if (!clave) throw new Error(`ruta sin preparar: ${ruta}`);
    const [status, d] = typeof rutas[clave] === 'function' ? rutas[clave]() : rutas[clave];
    return new Response(JSON.stringify(d), { status });
  });
  return { m: c.mensual, pedidos };
}
const persona = { email: 'ana@x.pe', nombre: 'Ana Pérez Ríos', whatsapp: '+51987654321', origen: 'tkn_test_abcdefgh' };

test('guardarTarjeta: crea el cliente y la tarjeta', async () => {
  const { m, pedidos } = con({ 'POST /customers': [201, { id: 'cus_test_1' }], 'POST /cards': [201, { object: 'card', id: 'crd_test_1' }] });
  assert.deepEqual(await m.guardarTarjeta(persona), { tipo: 'lista', tarjetaId: 'crd_test_1' });
  const c = pedidos[1].cuerpo;
  assert.deepEqual([c.first_name, c.last_name, c.phone_number, c.email], ['Ana', 'Pérez Ríos', '987654321', 'ana@x.pe']);
  assert.ok(c.address.length > 5);
  assert.deepEqual(pedidos[2].cuerpo, { customer_id: 'cus_test_1', token_id: 'tkn_test_abcdefgh' });
});
test('guardarTarjeta: si el cliente ya existe lo usa sin volver a crearlo (Culqi responde 429 a un pedido repetido)', async () => {
  const { m, pedidos } = con({ 'GET /customers?': [200, { data: [{ id: 'cus_test_8', email: 'otra@x.pe' }, { id: 'cus_test_9', email: 'ANA@x.pe' }] }], 'POST /cards': [201, { object: 'card', id: 'crd_test_1' }] });
  assert.equal((await m.guardarTarjeta(persona)).tipo, 'lista');
  assert.equal(pedidos.at(-1).cuerpo.customer_id, 'cus_test_9');
});
test('guardarTarjeta: otro pedido lo creó en el medio (429 o correo repetido): lo busca otra vez', async () => {
  for (const mal of [[429, { object: 'error', code: 'CNP0389' }], [400, { object: 'error', param: 'email' }]]) {
    let n = 0;
    const { m, pedidos } = con({ 'GET /customers?': () => [200, { data: n++ ? [{ id: 'cus_test_9', email: 'ana@x.pe' }] : [] }], 'POST /customers': mal, 'POST /cards': [201, { object: 'card', id: 'crd_test_1' }] });
    assert.equal((await m.guardarTarjeta(persona)).tipo, 'lista');
    assert.equal(pedidos.at(-1).cuerpo.customer_id, 'cus_test_9');
  }
});
test('guardarTarjeta: nombres que Culqi rechaza tal cual (Mª, una letra, otro alfabeto)', async () => {
  for (const [nombre, first, last] of [['Mª José Ñahui', 'Ma', 'José Ñahui'], ["Ana D'Angelo", 'Ana', "D'Angelo"], ['A B', 'Paciente', 'Paciente'], ['Ana 山田', 'Ana', 'Ana'], ['', 'Paciente', 'Paciente']]) {
    const { m, pedidos } = con({ 'POST /customers': [201, { id: 'cus_test_1' }], 'POST /cards': [201, { object: 'card', id: 'crd_test_1' }] });
    await m.guardarTarjeta({ ...persona, nombre });
    assert.deepEqual([pedidos[1].cuerpo.first_name, pedidos[1].cuerpo.last_name], [first, last]);
  }
});
test('guardarTarjeta: 3DS, rechazo y sin red', async () => {
  const cliente = { 'POST /customers': [201, { id: 'cus_test_1' }] };
  assert.equal((await con({ ...cliente, 'POST /cards': [200, { action_code: 'REVIEW' }] }).m.guardarTarjeta(persona)).tipo, '3ds');
  assert.deepEqual(await con({ ...cliente, 'POST /cards': [400, { object: 'error', type: 'card_error', user_message: 'Tu tarjeta venció.' }] }).m.guardarTarjeta(persona),
    { tipo: 'rechazado', mensaje: 'Tu tarjeta venció.' });
  await assert.rejects(con({ ...cliente, 'POST /cards': () => { throw new Error('red'); } }).m.guardarTarjeta(persona));
  const { m, pedidos } = con({ ...cliente, 'POST /cards': [201, { object: 'card', id: 'crd_test_1' }] });
  await m.guardarTarjeta({ ...persona, tds: { eci: '05', xid: 'x', otro: 'no' } });
  assert.deepEqual(pedidos[2].cuerpo.authentication_3DS, { eci: '05', xid: 'x' });
});
test('crearPlan: mensual, con sus cobros contados y el id de la suscripción en short_name', async () => {
  const { m, pedidos } = con({ 'POST /recurrent/plans/create': [201, { id: PLN, slug: 'x' }] });
  assert.equal(await m.crearPlan({ suscripcionId: SUS, intento: 1798583173, titulo: 'Constancia · 3 meses · pago mensual', cuotaCentimos: 36000, cobros: 3 }), PLN);
  const c = pedidos[0].cuerpo;
  assert.deepEqual([c.amount, c.currency, c.interval_unit_time, c.interval_count, c.short_name], [36000, 'PEN', 3, 3, `${SUS}-1798583173`]);
  // Culqi rechaza «·» y comas, y no admite dos planes con el mismo nombre.
  for (const x of [c.name, c.description]) assert.match(x, /^[\p{L}\d ]{5,50}$/u);
  assert.match(c.name, / 11111111 1798583173$/);
});
test('crear: creada, rechazada o incierta', async () => {
  const a = { tarjetaId: 'crd_test_1', planId: PLN, suscripcionId: SUS };
  assert.deepEqual(await con({ 'POST /recurrent/subscriptions/create': [201, { id: SXN, status: 1 }] }).m.crear(a), { tipo: 'creada', id: SXN });
  assert.equal((await con({ 'POST /recurrent/subscriptions/create': [400, { object: 'error', merchant_message: 'x' }] }).m.crear(a)).tipo, 'rechazado');
  for (const mal of [() => { throw new Error('red'); }, [500, {}], [429, { object: 'error' }], [201, {}]]) {
    assert.equal((await con({ 'POST /recurrent/subscriptions/create': mal }).m.crear(a)).tipo, 'incierto');
  }
});
test('leer: cobros, estado y próximo cobro', async () => {
  const r = await con({ 'GET /recurrent/subscriptions/': [200, leida()] }).m.leer(SXN);
  assert.deepEqual(r, { id: SXN, planId: PLN, viva: true, proximo: '2027-01-29T22:26:15.000Z', montoCentimos: 36000,
    cobros: [{ id: CHR, estado: 'cobrado', error: null, montoCentimos: 36000 }] });
  const no = await con({ 'GET /recurrent/subscriptions/': [200, leida({ status: 1 }, { charger_status: 2, error: 'Sin fondos' })] }).m.leer(SXN);
  assert.deepEqual([no.viva, no.cobros[0].estado, no.cobros[0].error], [true, 'rechazado', 'Sin fondos']);
  assert.equal((await con({ 'GET /recurrent/subscriptions/': [200, leida({ status: 4 })] }).m.leer(SXN)).viva, false);
  assert.deepEqual((await con({ 'GET /recurrent/subscriptions/': [200, leida({ periods: [] })] }).m.leer(SXN)).cobros, []);
});
test('porPlan: el id de la suscripción de ese plan, o null', async () => {
  assert.equal(await con({ 'GET /recurrent/subscriptions?plan_id=': [200, { data: [{ id: SXN, plan_id: PLN }] }] }).m.porPlan(PLN), SXN);
  assert.equal(await con({ 'GET /recurrent/subscriptions?plan_id=': [200, { data: [] }] }).m.porPlan(PLN), null);
});
test('cancelar: vale también si ya estaba cancelada; otro error lanza', async () => {
  await con({ 'DELETE /recurrent/subscriptions/': [200, { deleted: true }] }).m.cancelar(SXN);
  await con({ 'DELETE /recurrent/subscriptions/': [400, { object: 'error' }], 'GET /recurrent/subscriptions/': [200, leida({ status: 4 })] }).m.cancelar(SXN);
  // Terminó sus cobros: su estado ya no es «cancelada», pero no queda nada por cancelar.
  await con({ 'DELETE /recurrent/subscriptions/': [400, { object: 'error', merchant_message: 'La suscripción ya se encuentra en estado cancelada o finalizada.' }], 'GET /recurrent/subscriptions/': [200, leida({ status: 5 })] }).m.cancelar(SXN);
  await assert.rejects(con({ 'DELETE /recurrent/subscriptions/': [500, {}], 'GET /recurrent/subscriptions/': [200, leida()] }).m.cancelar(SXN));
});
test('comoMp: un cobro y su suscripción con la forma que lee procesar.mjs', async () => {
  const { m } = con({ 'GET /recurrent/subscriptions/': [200, leida()], 'GET /charges/': [200, { id: CHR, amount: 36000, currency_code: 'PEN', outcome: { type: 'venta_exitosa' }, net_amount: 34500, metadata: {} }] });
  const [ap] = await m.comoMp.buscarCobrosSuscripcion(SXN);
  assert.deepEqual(ap, { id: `${SXN}:${CHR}`, preapproval_id: SXN, payment: { id: CHR }, transaction_amount: 360, status: 'processed' });
  assert.deepEqual(await m.comoMp.obtenerCobroSuscripcion(ap.id), ap);
  const s = await m.comoMp.obtenerSuscripcion(SXN);
  assert.deepEqual([s.id, s.status, s.next_payment_date, s.preapproval_plan_id], [SXN, 'authorized', '2027-01-29T22:26:15.000Z', PLN]);
  assert.equal((await m.comoMp.obtenerPago(CHR)).status, 'approved');
  await assert.rejects(m.comoMp.actualizarMonto(SXN, 100));
});
test('el cobro mensual dice de qué suscripción nuestra es', async () => {
  const c = crearCulqi({ CULQI_SECRET_KEY: 'x' }, async () => new Response(JSON.stringify({ id: CHR, amount: 36000, outcome: { type: 'venta_exitosa' }, metadata: {}, description: `Subs ${SUS}-0` })));
  assert.equal((await c.obtenerCargo(CHR)).suscripcion_id, SUS);
});
