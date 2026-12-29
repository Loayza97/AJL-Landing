import { nombrePasarela } from '../../src/data/pasarelas.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { comoPago, crearCulqi, culqiAbierto } from './culqi.mjs';

const EJ = JSON.parse(readFileSync(new URL('./ejemplos-culqi.json', import.meta.url), 'utf8'));
const env = { CULQI_ABIERTO: '1', CULQI_PUBLIC_KEY: 'pk_test_x', CULQI_SECRET_KEY: 'sk_test_x' };
const resp = (status, cuerpo) => new Response(typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo), { status });
const PEDIDO = { reservaId: 'r1', montoCentimos: 108000, titulo: 'Constancia · 3 meses', email: 'ana@x.pe', origen: 'tkn_test_abcdefgh12',
  pagador: { nombres: 'Ana', apellidos: 'Pérez', whatsapp: '+51987654321' }, dispositivo: 'huella-1' };
const conRespuesta = (status, cuerpo) => {
  const pedidos = [];
  const c = crearCulqi(env, async (url, init) => { pedidos.push({ url: String(url), init, cuerpo: init.body && JSON.parse(init.body) }); return resp(status, cuerpo); });
  return { c, pedidos };
};

test('comoPago: traduce un cobro aprobado real', () => {
  const c = EJ.aprobado.cuerpo;
  assert.deepEqual(comoPago(c), { id: c.id, status: 'approved', status_detail: 'venta_exitosa', transaction_amount: c.amount / 100, currency_id: 'PEN',
    external_reference: c.metadata.reserva_id, payment_method_id: 'visa', transaction_details: { net_received_amount: c.net_amount / 100 } });
});
test('comoPago: también entiende la forma de la guía (response_code y currency)', () => {
  const p = comoPago({ id: 'chr_test_1', amount: 108000, currency: 'PEN', response_code: 'venta_exitosa', metadata: null });
  assert.equal(p.status, 'approved');
  assert.equal(p.currency_id, 'PEN');
  assert.equal(p.external_reference, null);
});
test('comoPago: devolución total es refunded; parcial sigue approved', () => {
  assert.equal(comoPago(EJ.devuelto.cuerpo).status, 'refunded');
  assert.equal(comoPago({ ...EJ.aprobado.cuerpo, amount_refunded: 400 }).status, 'approved');
});
test('comoPago: un cobro denegado es rejected con su motivo', () => {
  const denegado = EJ.lista.cuerpo.data.find((x) => x.outcome.type !== 'venta_exitosa');
  const p = comoPago(denegado);
  assert.equal(p.status, 'rejected');
  assert.equal(p.status_detail, 'stolen_card');
});
test('comoPago: un cobro sin resultado reconocible nunca es approved', () => {
  assert.equal(comoPago({ id: 'chr_test_1', amount: 100, currency_code: 'PEN' }).status, 'rejected');
});
test('comoPago: Yape se guarda como yape', () => assert.equal(comoPago(EJ.yape.cuerpo).payment_method_id, 'yape'));

test('cobrar: 201 es aprobado y manda el monto, la reserva y los datos contra fraude', async () => {
  const { c, pedidos } = conRespuesta(201, EJ.aprobado.cuerpo);
  const r = await c.cobrar(PEDIDO);
  assert.equal(r.tipo, 'aprobado');
  assert.equal(r.pago.id, EJ.aprobado.cuerpo.id);
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].url, 'https://api.culqi.com/v2/charges');
  assert.equal(pedidos[0].init.headers.Authorization, 'Bearer sk_test_x');
  const b = pedidos[0].cuerpo;
  assert.deepEqual([b.amount, b.currency_code, b.capture, b.source_id, b.metadata.reserva_id], [108000, 'PEN', true, 'tkn_test_abcdefgh12', 'r1']);
  assert.deepEqual(b.antifraud_details, { first_name: 'Ana', last_name: 'Pérez', phone_number: '987654321', device_finger_print_id: 'huella-1' });
  assert.equal('authentication_3DS' in b, false);
});
test('cobrar: REVIEW pide 3DS; con tds manda solo los campos conocidos', async () => {
  const { c, pedidos } = conRespuesta(200, EJ.revision_3ds.cuerpo);
  assert.deepEqual(await c.cobrar({ ...PEDIDO, tds: { eci: '05', xid: 'x', cavv: 'c', protocolVersion: '2.1.0', directoryServerTransactionId: 'd', otro: 'no', } }), { tipo: '3ds' });
  assert.deepEqual(pedidos[0].cuerpo.authentication_3DS, { eci: '05', xid: 'x', cavv: 'c', protocolVersion: '2.1.0', directoryServerTransactionId: 'd' });
});
test('cobrar: rechazo real, con el mensaje para la persona', async () => {
  const { c } = conRespuesta(EJ.rechazado.status, EJ.rechazado.cuerpo);
  const e = EJ.rechazado.cuerpo;
  assert.deepEqual(await c.cobrar(PEDIDO), { tipo: 'rechazado', cargoId: e.charge_id, codigo: 'stolen_card', mensaje: e.user_message });
});
test('cobrar: un 201 cuyo resultado no es exitoso no se toma como pagado', async () => {
  const { c } = conRespuesta(201, { ...EJ.aprobado.cuerpo, outcome: { type: 'operacion_denegada', user_message: 'No.' } });
  assert.equal((await c.cobrar(PEDIDO)).tipo, 'rechazado');
});
test('cobrar: sin respuesta clara es incierto y no lanza', async () => {
  for (const [s, b] of [[500, EJ.rechazado.cuerpo], [502, '<html>'], [201, '<html>'], [400, '<html>'], [404, {}], [200, {}], [429, EJ.rechazado.cuerpo]]) {
    assert.deepEqual(await conRespuesta(s, b).c.cobrar(PEDIDO), { tipo: 'incierto' }, `${s}`);
  }
  const caido = crearCulqi(env, async () => { throw new DOMException('t', 'TimeoutError'); });
  assert.deepEqual(await caido.cobrar(PEDIDO), { tipo: 'incierto' });
});
test('cobrar: nunca registra el token ni la llave', async () => {
  const antes = console.error;
  const dicho = [];
  console.error = (...a) => dicho.push(a.map(String).join(' '));
  try {
    await conRespuesta(500, 'x').c.cobrar(PEDIDO);
    await crearCulqi(env, async () => { throw new Error('red'); }).cobrar(PEDIDO);
  } finally { console.error = antes; }
  assert.ok(dicho.length >= 2);
  assert.doesNotMatch(dicho.join(' '), /tkn_test|sk_test|ana@x/);
});

test('buscarCargo: encuentra el cobro exitoso de esa reserva y no el denegado', async () => {
  const bueno = EJ.aprobado.cuerpo;
  const { c, pedidos } = conRespuesta(200, EJ.lista.cuerpo);
  const datos = { email: 'ana@x.pe', montoCentimos: bueno.amount, desde: new Date(1798576139000) };
  assert.equal((await c.buscarCargo({ ...datos, reservaId: bueno.metadata.reserva_id })).id, bueno.id);
  const q = new URL(pedidos[0].url).searchParams;
  assert.deepEqual([q.get('email'), q.get('amount'), q.get('creation_date_from')], ['ana@x.pe', String(bueno.amount), '1798576139000']);
  const denegado = EJ.lista.cuerpo.data.find((x) => x.outcome.type !== 'venta_exitosa');
  assert.equal(await c.buscarCargo({ ...datos, reservaId: denegado.metadata.reserva_id }), null);
  assert.equal(await c.buscarCargo({ ...datos, reservaId: 'otra' }), null);
});
test('obtenerCargo y buscarCargo lanzan si Culqi no responde bien', async () => {
  const { c } = conRespuesta(500, 'x');
  await assert.rejects(c.obtenerCargo('chr_test_abcdefgh'));
  await assert.rejects(c.buscarCargo({ reservaId: 'r', email: 'a@x.pe', montoCentimos: 1, desde: new Date() }));
});

test('culqiAbierto: solo con "1" y las dos llaves', () => {
  assert.equal(culqiAbierto(env), true);
  for (const mal of [{ CULQI_ABIERTO: '0' }, { CULQI_ABIERTO: 'true' }, { CULQI_PUBLIC_KEY: '' }, { CULQI_SECRET_KEY: undefined }]) assert.equal(culqiAbierto({ ...env, ...mal }), false);
  assert.equal(culqiAbierto(undefined), false);
});
test('nombrePasarela', () => {
  assert.equal(nombrePasarela({ pasarela: 'culqi' }), 'Culqi');
  assert.equal(nombrePasarela({ pasarela: 'mercadopago' }), 'Mercado Pago');
  assert.equal(nombrePasarela({}), 'Mercado Pago');
});
test('cobrar: un 201 con un resultado que no conocemos es incierto, no un rechazo', async () => {
  const c = { object: 'charge', id: 'chr_test_abcdefgh12345678', amount: 9000, currency_code: 'PEN' };
  assert.deepEqual(await conRespuesta(201, { ...c, outcome: { type: 'pendiente_de_algo' } }).c.cobrar(PEDIDO), { tipo: 'incierto' });
  assert.equal((await conRespuesta(201, { ...c, outcome: { type: 'pendiente', decline_code: 'stolen_card' } }).c.cobrar(PEDIDO)).tipo, 'rechazado');
});
