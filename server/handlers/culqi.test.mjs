// Cobro único con Culqi: /api/reservas/cobrar-culqi, sus avisos y los cobros sin respuesta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';
import { handleApartar, handlePagar, handleTransferencia } from './reservas.mjs';
import { handleCobrarCulqi } from './culqi.mjs';
import { crearLinkPago } from '../pagos/links.mjs';
import * as repo from '../reservas/repo.mjs';

const T0 = new Date('2026-10-05T15:00:00Z');
const env = { PUBLIC_SITE_URL: 'https://www.ajlnutricion.com', NOTIFICATION_EMAIL: 'equipo@x.pe', SUSCRIPCIONES_ABIERTAS: '1', PAREJAS_ABIERTAS: '1',
  CULQI_ABIERTO: '1', CULQI_PUBLIC_KEY: 'pk_test_x', CULQI_SECRET_KEY: 'sk_test_x' };
const ORIGEN = 'tkn_test_abcdefgh12345678';
const CHR = 'chr_test_abcdefgh12345678';
const datos = { nombres: 'Ana', apellido_paterno: 'Pérez', apellido_materno: 'Ríos', whatsapp: '987 654 321', email: 'ana@x.pe',
  fecha_nacimiento: '1990-05-04', tipo_documento: 'dni', documento: '12345678', acepto: true, novedades: false };
const DOS = { p1: { nombres: 'Ana', apellido_paterno: 'Pérez', apellido_materno: '', whatsapp: '987654321', email: 'ana@x.pe', fecha_nacimiento: '1990-05-04', tipo_documento: 'dni', documento: '12345678' },
  p2: { nombres: 'Luis', apellido_paterno: 'Soto', apellido_materno: '', whatsapp: '987654322', email: 'luis@x.pe', fecha_nacimiento: '1989-01-02', tipo_documento: 'dni', documento: '87654321' },
  autorizo_p2: true, quien_paga: 'p1', acepto: true, novedades: false };
const pago = (reservaId, montoCentimos, o = {}) => ({ id: CHR, status: 'approved', status_detail: 'venta_exitosa', transaction_amount: montoCentimos / 100,
  currency_id: 'PEN', external_reference: reservaId, payment_method_id: 'visa', transaction_details: { net_received_amount: montoCentimos / 100 - 40 }, ...o });
const aprobado = async (a) => ({ tipo: 'aprobado', pago: pago(a.reservaId, a.montoCentimos) });

function deps(culqi = {}) {
  const d = { db: d1DePrueba(), nutricionistas, hora: T0, ahora: () => d.hora, correos: [], cobros: [], eventos: 0,
    sendEmail: async (c) => { d.correos.push(c); return true; },
    google: { listarEventos: async () => [], crearEvento: async () => { d.eventos++; return { id: `ev${d.eventos}`, meet: null }; }, borrarEvento: async () => true },
    mp: { crearPreferencia: async () => ({ id: 'pref', init_point: 'https://mp/pagar' }), obtenerPago: async () => { throw new Error('no es de Mercado Pago'); } } };
  const cobrar = culqi.cobrar ?? aprobado;
  d.culqi = { buscarCargo: async () => null, obtenerCargo: async () => { throw new Error('sin preparar'); }, ...culqi,
    cobrar: async (a) => { d.cobros.push(a); return cobrar(a, d.cobros.length); } };
  return d;
}
const post = (cuerpo) => new Request('https://x.test/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
const leer = async (r) => ({ status: r.status, ...(await r.json()) });
const apartar = async (d, { conCulqi = true, pareja = false } = {}) => {
  const k = conCulqi ? { k: await crearLinkPago(d.db, { producto: 'constancia', duracion: 3, por: 'r@x.pe', ahora: T0 }) } : {};
  const j = await leer(await handleApartar(post({ producto: pareja ? 'pareja_constancia' : 'constancia', duracion: 3, modalidad: 'presencial',
    inicio: pareja ? '2026-10-06T16:00:00Z' : '2026-10-06T17:00:00Z', ...k }), env, d));
  assert.equal(j.status, 200, j.error);
  return j.token;
};
async function lista(d, o = {}) {
  const token = await apartar(d, o);
  const p = await leer(await handlePagar(post({ ...(o.pareja ? DOS : datos), token }), env, d));
  assert.equal(p.status, 200, p.error);
  return { token, p };
}
const cobrar = async (d, token, o = {}, e = env) => leer(await handleCobrarCulqi(post({ token, origen: ORIGEN, ...o }), e, d));
const reserva = (d, token) => repo.reservaPorToken(d.db, token);
const pagos = async (d) => (await d.db.prepare('SELECT * FROM pagos').all()).results;

test('/pagar con Culqi: da lo que la ventana necesita y no abre Mercado Pago', async () => {
  const d = deps();
  const { p } = await lista(d);
  assert.equal(p.url, undefined);
  assert.deepEqual(p.culqi, { llave: 'pk_test_x', monto_centimos: 108000, titulo: p.culqi.titulo, email: 'ana@x.pe', nombres: 'Ana', apellidos: 'Pérez Ríos', yape: true });
  assert.match(p.culqi.titulo, /3 meses/);
  assert.doesNotMatch(JSON.stringify(p), /sk_test/);
});
test('/pagar: Yape solo hasta S/2000 en total', async () => {
  const d = deps();
  for (const [monto, yape] of [[200000, true], [200001, false]]) {
    const token = await apartar(d);
    await d.db.prepare('UPDATE reservas SET monto_centimos = ?1 WHERE token = ?2').bind(monto, token).run();
    assert.equal((await leer(await handlePagar(post({ ...datos, token }), env, d))).culqi.yape, yape);
    await repo.liberarRetencion(d.db, token, T0);
  }
});
test('aprobado: confirma la cita, guarda el pago con su neto y manda los correos', async () => {
  const d = deps();
  const { token } = await lista(d);
  assert.deepEqual(await cobrar(d, token), { status: 200, ok: true, estado: 'confirmada' });
  assert.equal((await reserva(d, token)).estado, 'confirmada');
  const [f] = await pagos(d);
  assert.deepEqual([f.mp_payment_id, f.estado, f.monto_centimos, f.neto_centimos, f.metodo], [CHR, 'approved', 108000, 104000, 'visa']);
  assert.ok(d.correos.some((c) => c.to === 'ana@x.pe'));
  assert.equal(d.eventos, 1);
});
test('el monto sale de la reserva aunque el navegador mande otro', async () => {
  const d = deps();
  const { token } = await lista(d);
  await cobrar(d, token, { monto: 1, amount: 1, monto_centimos: 1 });
  const { monto_centimos: m } = await reserva(d, token);
  assert.equal(d.cobros[0].montoCentimos, m);
  assert.equal(m, 108000);
  assert.deepEqual([d.cobros[0].origen, d.cobros[0].email, d.cobros[0].pagador.nombres], [ORIGEN, 'ana@x.pe', 'Ana']);
});
test('pareja: un solo cobro por la suma y se confirman las dos', async () => {
  const d = deps();
  const { token, p } = await lista(d, { pareja: true });
  assert.equal((await cobrar(d, token)).estado, 'confirmada');
  const filas = (await d.db.prepare('SELECT estado, monto_centimos FROM reservas').all()).results;
  assert.deepEqual(filas.map((f) => f.estado), ['confirmada', 'confirmada']);
  const total = filas[0].monto_centimos + filas[1].monto_centimos;
  assert.deepEqual([d.cobros.length, d.cobros[0].montoCentimos, p.culqi.monto_centimos], [1, total, total]);
});
test('doble toque: un solo cobro; el otro pedido recibe 409', async () => {
  const d = deps({ cobrar: async (a) => { await new Promise((r) => setTimeout(r, 20)); return aprobado(a); } });
  const { token } = await lista(d);
  const r = await Promise.all([cobrar(d, token), cobrar(d, token)]);
  assert.equal(d.cobros.length, 1);
  assert.deepEqual(r.map((x) => x.status).sort(), [200, 409]);
  assert.equal(r.find((x) => x.status === 409).motivo, 'en_curso');
});
test('ya confirmada: otro intento no cobra y dice que está lista', async () => {
  const d = deps();
  const { token } = await lista(d);
  await cobrar(d, token);
  assert.deepEqual(await cobrar(d, token), { status: 200, ok: true, estado: 'confirmada' });
  assert.equal(d.cobros.length, 1);
});
test('3DS: pide la validación, no deja la reserva trabada y el segundo pedido cobra', async () => {
  const d = deps({ cobrar: async (a) => (a.tds ? aprobado(a) : { tipo: '3ds' }) });
  const { token } = await lista(d);
  assert.deepEqual(await cobrar(d, token), { status: 200, ok: true, requiere_3ds: true });
  assert.equal((await reserva(d, token)).cobro_en, null);
  const tds = { eci: '05', xid: 'x', cavv: 'c', protocolVersion: '2', directoryServerTransactionId: 'd' };
  assert.equal((await cobrar(d, token, { tds })).estado, 'confirmada');
  assert.deepEqual(d.cobros[1].tds, tds);
});
test('rechazado: el mensaje de Culqi, el intento guardado y se puede probar otra tarjeta', async () => {
  const d = deps({ cobrar: async (a, n) => (n === 1 ? { tipo: 'rechazado', cargoId: 'chr_test_denegado1', codigo: 'stolen_card', mensaje: 'Llama a tu banco.' } : aprobado(a)) });
  const { token } = await lista(d);
  const r = await cobrar(d, token);
  assert.deepEqual([r.status, r.motivo, r.error], [402, 'rechazado', 'Llama a tu banco.']);
  assert.equal((await reserva(d, token)).cobro_en, null);
  const [f] = await pagos(d);
  assert.deepEqual([f.mp_payment_id, f.estado, f.detalle], ['chr_test_denegado1', 'rejected', 'stolen_card']);
  assert.equal((await cobrar(d, token)).estado, 'confirmada');
});
test('sin respuesta, pero el cobro existe: se confirma sin cobrar otra vez', async () => {
  const buscados = [];
  const d = deps({ cobrar: async () => ({ tipo: 'incierto' }), buscarCargo: async (q) => { buscados.push(q); return pago(q.reservaId, q.montoCentimos); } });
  const { token } = await lista(d);
  assert.equal((await cobrar(d, token)).estado, 'confirmada');
  assert.equal(d.cobros.length, 1);
  assert.deepEqual([buscados[0].email, buscados[0].montoCentimos], ['ana@x.pe', 108000]);
});
test('sin respuesta y sin rastro: queda en revisión, avisa al equipo y no se cobra de nuevo', async () => {
  for (const buscarCargo of [async () => null, async () => { throw new Error('Culqi caído'); }]) {
    const d = deps({ cobrar: async () => ({ tipo: 'incierto' }), buscarCargo });
    const { token } = await lista(d);
    assert.deepEqual(await cobrar(d, token), { status: 202, ok: true, estado: 'revisando' });
    assert.ok((await reserva(d, token)).cobro_en);
    assert.equal(d.correos.filter((c) => c.to === 'equipo@x.pe' && /Culqi/.test(c.subject + c.html)).length, 1);
    assert.equal((await cobrar(d, token)).motivo, 'en_curso');
    assert.equal(d.cobros.length, 1);
  }
});
test('se cobró pero falló la confirmación: en revisión, con aviso, sin poder cobrar de nuevo', async () => {
  const d = deps();
  const { token } = await lista(d);
  const romper = d.db.batch;
  d.culqi.cobrar = async (a) => { d.cobros.push(a); d.db.batch = async () => { throw new Error('D1 caído'); }; return aprobado(a); };
  const r = await cobrar(d, token);
  d.db.batch = romper;
  assert.equal(r.status, 202);
  assert.ok((await reserva(d, token)).cobro_en);
  assert.ok(d.correos.some((c) => c.to === 'equipo@x.pe'));
});
test('hora vencida: 410 sin cobrar', async () => {
  const d = deps();
  const { token } = await lista(d);
  d.hora = new Date(T0.getTime() + 31 * 60000);
  const r = await cobrar(d, token);
  assert.deepEqual([r.status, r.motivo, d.cobros.length], [410, 'vencida', 0]);
});
test('no cobra: Culqi apagado, sin datos todavía, reserva de Mercado Pago, token raro o reserva inexistente', async () => {
  const d = deps();
  const { token } = await lista(d);
  assert.equal((await cobrar(d, token, {}, { ...env, CULQI_ABIERTO: '0' })).status, 503);
  for (const origen of ['', 'crd_test_abcdefgh12', 'tkn_test_', 'tkn_test_abc/../x', 5, null]) assert.equal((await cobrar(d, token, { origen })).status, 400, String(origen));
  assert.equal((await cobrar(d, 'no-existe')).status, 404);
  const solo = deps();
  assert.equal((await cobrar(solo, await apartar(solo))).status, 400);
  const mp = deps();
  const { token: t2 } = await lista(mp, { conCulqi: false });
  assert.equal((await cobrar(mp, t2)).status, 400);
  assert.equal(d.cobros.length + solo.cobros.length + mp.cobros.length, 0);
});
test('con un cobro en curso no se paga por otro lado: ni transferencia, ni otro pago, ni otra hora', async () => {
  const d = deps({ cobrar: async () => ({ tipo: 'incierto' }) });
  const { token } = await lista(d);
  await cobrar(d, token);
  for (const r of [await handleTransferencia(post({ ...datos, token }), env, d), await handlePagar(post({ ...datos, token }), env, d),
    await handleApartar(post({ producto: 'constancia', duracion: 3, modalidad: 'presencial', inicio: '2026-10-07T17:00:00Z', liberar: token }), env, d)]) {
    const j = await leer(r);
    assert.deepEqual([j.status, j.motivo], [409, 'en_curso']);
  }
  assert.equal((await reserva(d, token)).estado, 'pagando');
});
test('eligió transferencia: la ventana de Culqi que quedó abierta ya no cobra', async () => {
  const d = deps();
  const { token } = await lista(d);
  assert.equal((await handleTransferencia(post({ ...datos, token }), env, d)).status, 200);
  assert.equal((await cobrar(d, token)).status, 400);
  assert.equal(d.cobros.length, 0);
});
test('cuotas: pasa un número razonable; cualquier otra cosa es sin cuotas', async () => {
  for (const [c, esperado] of [[6, 6], ['3', 3], [-1, 0], [99, 0], ['x', 0], [undefined, 0]]) {
    const d = deps();
    const { token } = await lista(d);
    await cobrar(d, token, { cuotas: c });
    assert.equal(d.cobros[0].cuotas, esperado);
  }
});
