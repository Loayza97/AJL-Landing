// La ventana de Culqi y su 3DS (src/scripts/pago-culqi.js), con sus dos scripts de mentira.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pagarConCulqi } from '../../src/scripts/pago-culqi.js';

const DATOS = { llave: 'pk_test_x', monto_centimos: 108000, titulo: 'Constancia', email: 'ana@x.pe', nombres: 'Ana', apellidos: 'Pérez', yape: true };
const TDS = { eci: '05', xid: 'x', cavv: 'c', protocolVersion: '2', directoryServerTransactionId: 'd' };
const pausa = (ms = 5) => new Promise((ok) => setTimeout(ok, ms));

// respuestas: lo que contesta /cobrar-culqi en cada pedido ({ status, cuerpo }) o un Error (sin red).
function armar(respuestas, { alAbrir, datos = {}, ...extra } = {}) {
  const oyentes = new Set();
  const m = { pedidos: [], config: null, auth: [], cerrada: 0 };
  const ventana = {
    location: { origin: 'https://www.ajlnutricion.com', href: 'https://www.ajlnutricion.com/reservar/' },
    addEventListener: (t, fn) => { if (t === 'message') oyentes.add(fn); },
    removeEventListener: (t, fn) => oyentes.delete(fn),
    Culqi3DS: { settings: null, reset() {}, generateDevice: async () => 'huella', initAuthentication(t) { m.auth.push(t); m.settings = this.settings; } },
    CulqiCheckout: class {
      constructor(llave, config) { m.llave = llave; m.config = config; m.caja = this; this.isOpen = false; }
      open() { this.isOpen = true; setTimeout(() => alAbrir?.(this), 0); }
      close() { this.isOpen = false; m.cerrada++; }
    },
  };
  m.mensaje = (data, origin = ventana.location.origin) => [...oyentes].forEach((fn) => fn({ data, origin }));
  m.oyentes = oyentes;
  const pedir = async (cuerpo, ruta) => { m.pedidos.push(cuerpo); m.ruta = ruta; const r = respuestas[m.pedidos.length - 1]; if (r instanceof Error) throw r; return r; };
  m.fin = pagarConCulqi({ cuerpo: { token: 'tok' }, datos: { ...DATOS, ...datos }, ventana, cargarScripts: async () => {}, pedir, cadaMs: 5, ...extra });
  return m;
}
const conToken = (c) => { c.token = { id: 'tkn_test_abcdefgh12', email: 'ana@x.pe', metadata: { installments: 6 } }; c.culqi(); };
const ok = (estado) => ({ status: 200, cuerpo: { ok: true, estado } });

test('token, cobro y confirmada', async () => {
  const m = armar([ok('confirmada')], { alAbrir: conToken });
  assert.equal((await m.fin).estado, 'confirmada');
  assert.deepEqual(m.pedidos, [{ token: 'tok', origen: 'tkn_test_abcdefgh12', dispositivo: 'huella', cuotas: 6 }]);
  assert.equal(m.llave, 'pk_test_x');
  assert.deepEqual([m.config.settings.amount, m.config.settings.currency, m.config.client.email], [108000, 'PEN', 'ana@x.pe']);
  assert.deepEqual(m.config.options.paymentMethods, { tarjeta: true, yape: true });
  assert.ok(m.cerrada >= 1);
});
test('mensual: solo tarjeta, sin cuotas, por la ruta de suscripciones', async () => {
  const m = armar([ok('activa')], { alAbrir: conToken, datos: { yape: false, mensual: true }, cuerpo: { s: 'ts', que: 'plan' }, ruta: '/api/suscripciones/cobrar-culqi' });
  assert.equal((await m.fin).estado, 'activa');
  assert.deepEqual([m.config.options.installments, m.config.options.paymentMethods], [false, { tarjeta: true, yape: false }]);
  assert.deepEqual([m.ruta, m.pedidos[0].s, m.pedidos[0].que, m.pedidos[0].token], ['/api/suscripciones/cobrar-culqi', 'ts', 'plan', undefined]);
});
test('sin Yape cuando el monto lo pasa', async () => {
  const m = armar([ok('confirmada')], { alAbrir: conToken, datos: { yape: false } });
  await m.fin;
  assert.deepEqual(m.config.options.paymentMethods, { tarjeta: true, yape: false });
});
test('un token repetido por la ventana no pide un segundo cobro', async () => {
  const m = armar([ok('confirmada'), ok('confirmada')], { alAbrir: (c) => { conToken(c); c.culqi(); } });
  await m.fin;
  assert.equal(m.pedidos.length, 1);
});
test('cierra la ventana sin pagar: cerrada, sin pedir ningún cobro', async () => {
  for (const alAbrir of [(c) => { c.closeCheckout(); c.close(); }, (c) => { c.isOpen = false; }]) {
    const m = armar([], { alAbrir });
    assert.equal((await m.fin).estado, 'cerrada');
    assert.equal(m.pedidos.length, 0);
    assert.equal(m.oyentes.size, 0);
  }
});
test('un error dentro de la ventana la deja abierta para corregir', async () => {
  const m = armar([ok('confirmada')], { alAbrir: (c) => { c.error = { user_message: 'x' }; c.culqi(); setTimeout(() => conToken(c), 10); } });
  assert.equal((await m.fin).estado, 'confirmada');
});
test('3DS: lo valida y manda el segundo pedido; ignora mensajes de otro origen y los de carga', async () => {
  const m = armar([{ status: 200, cuerpo: { ok: true, requiere_3ds: true } }, ok('confirmada')], { alAbrir: conToken });
  await pausa(20);
  assert.deepEqual(m.auth, ['tkn_test_abcdefgh12']);
  assert.deepEqual([m.settings.charge.totalAmount, m.settings.card.email], [108000, 'ana@x.pe']);
  m.mensaje({ parameters3DS: TDS }, 'https://malo.test');
  m.mensaje({ parameters3DS: null, error: null, loading: true });
  m.mensaje('texto');
  await pausa();
  assert.equal(m.pedidos.length, 1);
  m.mensaje({ parameters3DS: TDS, error: null, loading: false });
  assert.equal((await m.fin).estado, 'confirmada');
  assert.deepEqual(m.pedidos[1].tds, TDS);
  assert.equal(m.oyentes.size, 0);
});
test('3DS que falla, se cierra o no termina: error, se puede intentar de nuevo', async () => {
  const pide = [{ status: 200, cuerpo: { ok: true, requiere_3ds: true } }];
  const falla = armar(pide, { alAbrir: conToken });
  await pausa(20);
  falla.mensaje({ parameters3DS: null, error: 'Error de autenticación' });
  assert.equal((await falla.fin).estado, 'error');
  assert.equal((await armar(pide, { alAbrir: conToken, espera3dsMs: 10 }).fin).estado, 'error');
  assert.equal(falla.pedidos.length, 1);
});
test('un segundo REVIEW no entra en un ciclo', async () => {
  const pide = { status: 200, cuerpo: { ok: true, requiere_3ds: true } };
  const m = armar([pide, pide], { alAbrir: conToken });
  await pausa(20);
  m.mensaje({ parameters3DS: TDS });
  assert.equal((await m.fin).estado, 'error');
  assert.equal(m.pedidos.length, 2);
});
test('lo que responde el servidor', async () => {
  for (const [r, estado] of [
    [{ status: 402, cuerpo: { error: 'Llama a tu banco.', motivo: 'rechazado' } }, 'rechazada'],
    [{ status: 410, cuerpo: { error: 'Venció', motivo: 'vencida' } }, 'vencida'],
    [{ status: 400, cuerpo: { error: 'Datos inválidos' } }, 'error'],
    [{ status: 202, cuerpo: { ok: true, estado: 'revisando' } }, 'revisando'],
    [{ status: 409, cuerpo: { motivo: 'en_curso' } }, 'revisando'],
    [ok('pagada_sin_hora'), 'pagada_sin_hora'],
    // Sin saber si se cobró, nunca se ofrece pagar otra vez.
    [{ status: 500, cuerpo: null }, 'revisando'], [{ status: 200, cuerpo: {} }, 'revisando'], [new Error('sin red'), 'revisando'],
  ]) {
    const x = await armar([r], { alAbrir: conToken }).fin;
    assert.equal(x.estado, estado, JSON.stringify(r));
    if (estado === 'rechazada') assert.equal(x.mensaje, 'Llama a tu banco.');
  }
});
test('no cargan los scripts de Culqi: error con mensaje y sin cobro', async () => {
  const m = armar([], { cargarScripts: async () => { throw new Error('bloqueado'); } });
  const x = await m.fin;
  assert.equal(x.estado, 'error');
  assert.ok(x.mensaje);
});
test('sin huella del dispositivo igual se puede pagar', async () => {
  const m = armar([ok('confirmada')], { alAbrir: conToken, huellaMs: 5 });
  m.caja; // la huella puede tardar o fallar
  assert.equal((await m.fin).estado, 'confirmada');
});
