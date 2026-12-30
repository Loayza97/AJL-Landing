// Cobro único con Culqi: /api/reservas/cobrar-culqi, sus avisos y los cobros sin respuesta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';
import { handleApartar, handleEstado, handlePagar, handleTransferencia } from './reservas.mjs';
import { handleCobrarCulqi, handleLiberarCobro, handleWebhookCulqi, revisarCobrosPendientes } from './culqi.mjs';
import { handleRevisionCobros } from './suscripciones.mjs';
import { handleEquipoExcel, handleEquipoReservas } from './equipo.mjs';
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

// ─── Avisos, devoluciones y cobros sin respuesta ────────────────────────────
const aviso = async (d, cuerpo, e = env) => leer(await handleWebhookCulqi(post(cuerpo), e, d));
// Como lo manda Culqi: el cobro va como texto dentro de `data`.
const evento = (id = CHR, tipo = 'charge.creation.succeeded') => ({ object: 'event', type: tipo, data: JSON.stringify({ object: 'charge', id }) });
async function enRevisionDe(o = {}) {
  const d = deps({ cobrar: async () => ({ tipo: 'incierto' }), ...o });
  const { token } = await lista(d);
  await cobrar(d, token);
  const r = await reserva(d, token);
  assert.equal(r.estado, 'pagando');
  return { d, token, r };
}

test('aviso: consulta el cobro en Culqi y confirma la cita que estaba en revisión', async () => {
  const { d, token, r } = await enRevisionDe();
  const pedidos = [];
  d.culqi.obtenerCargo = async (id) => { pedidos.push(id); return pago(r.id, 108000); };
  assert.equal((await aviso(d, evento())).status, 200);
  assert.deepEqual(pedidos, [CHR]);
  assert.equal((await reserva(d, token)).estado, 'confirmada');
});
test('aviso falso: dice pagado, pero Culqi responde rechazado; no confirma nada', async () => {
  const { d, token, r } = await enRevisionDe();
  d.culqi.obtenerCargo = async () => pago(r.id, 108000, { status: 'rejected' });
  assert.equal((await aviso(d, { ...evento(), outcome: { type: 'venta_exitosa' } })).status, 200);
  assert.equal((await reserva(d, token)).estado, 'pagando');
});
test('aviso repetido: un pago, una cita, un juego de correos', async () => {
  const { d, r } = await enRevisionDe();
  d.culqi.obtenerCargo = async () => pago(r.id, 108000);
  await aviso(d, evento());
  const n = d.correos.length;
  await aviso(d, evento());
  assert.deepEqual([d.correos.length, d.eventos, (await pagos(d)).length], [n, 1, 1]);
});
test('aviso que no es de una reserva de Culqi: responde 200 y no cambia nada', async () => {
  const d = deps({ obtenerCargo: async () => { throw new Error('no debía consultar'); } });
  for (const c of [{}, evento('sxn_test_abcdefgh12345678'), evento('chr_test_')]) assert.equal((await aviso(d, c)).ignorado, true);
  const token = (await lista(d, { conCulqi: false })).token;
  const mp = await reserva(d, token);
  for (const ref of [null, 'no-existe', mp.id]) {
    d.culqi.obtenerCargo = async () => pago(ref, 108000);
    assert.equal((await aviso(d, evento())).status, 200);
  }
  assert.equal((await reserva(d, token)).estado, 'pagando');
  assert.equal((await pagos(d)).length, 0);
});
test('aviso: si no se pudo consultar a Culqi, 500 para que lo repita', async () => {
  const d = deps({ obtenerCargo: async () => { throw new Error('Culqi 500'); } });
  assert.equal((await aviso(d, evento())).status, 500);
});
test('devolución total: cancela la cita y dice que fue en Culqi; la parcial no', async () => {
  const d = deps();
  d.google.eliminarEvento = async () => {};
  const { token } = await lista(d);
  await cobrar(d, token);
  const { id } = await reserva(d, token);
  d.culqi.obtenerCargo = async () => pago(id, 108000);
  await aviso(d, evento(CHR, 'refund.creation.succeeded'));
  assert.equal((await reserva(d, token)).estado, 'confirmada');
  d.culqi.obtenerCargo = async () => pago(id, 108000, { status: 'refunded' });
  // El aviso de una devolución trae el cobro en charge_id.
  await aviso(d, { type: 'refund.creation.succeeded', data: JSON.stringify({ object: 'refund', id: 'ref_test_1234567890', charge_id: CHR }) });
  const r = await reserva(d, token);
  assert.deepEqual([r.estado, r.editada_por], ['cancelada', 'Culqi (devolución)']);
});
test('la página de espera (sync=1) encuentra el cobro; sin sync no pregunta a Culqi', async () => {
  const { d, token, r } = await enRevisionDe();
  let n = 0;
  d.culqi.buscarCargo = async () => { n++; return pago(r.id, 108000); };
  const ver = async (q) => (await (await handleEstado(new Request(`https://x.test/api?r=${token}${q}`), env, d)).json()).estado;
  assert.equal(await ver(''), 'pagando');
  assert.equal(n, 0);
  assert.equal(await ver('&sync=1'), 'confirmada');
});
test('la revisión periódica: de 2 minutos a 24 horas, también con Culqi apagado', async () => {
  const { d, token, r } = await enRevisionDe();
  d.culqi.buscarCargo = async () => pago(r.id, 108000);
  const apagado = { ...env, CULQI_ABIERTO: '0' };
  d.hora = new Date(T0.getTime() + 60000);
  assert.equal(await revisarCobrosPendientes(d, apagado), 0);
  d.hora = new Date(T0.getTime() + 25 * 3600000);
  assert.equal(await revisarCobrosPendientes(d, apagado), 0);
  d.hora = new Date(T0.getTime() + 5 * 60000);
  assert.equal(await revisarCobrosPendientes(d, apagado), 1);
  assert.equal((await reserva(d, token)).estado, 'confirmada');
  assert.equal(await revisarCobrosPendientes(d, apagado), 0);
});
test('la revisión periódica: si la hora ya venció pero sigue libre, igual confirma; un fallo no la detiene', async () => {
  const { d, token, r } = await enRevisionDe();
  d.hora = new Date(T0.getTime() + 2 * 3600000);
  d.culqi.buscarCargo = async () => { throw new Error('Culqi caído'); };
  assert.equal(await revisarCobrosPendientes(d, env), 0);
  d.culqi.buscarCargo = async () => pago(r.id, 108000);
  assert.equal(await revisarCobrosPendientes(d, env), 1);
  assert.equal((await reserva(d, token)).estado, 'confirmada');
});
test('el cron de cobros (cada 15 min) también busca los de Culqi, y uno caído no frena lo demás', async () => {
  const { d, token, r } = await enRevisionDe();
  d.hora = new Date(T0.getTime() + 5 * 60000);
  d.mp.listarSuscripcionesVigentes = async () => [];
  const e = { ...env, RESUMEN_TOKEN: 'tok' };
  const correr = () => handleRevisionCobros(new Request('https://x.test/api', { method: 'POST', headers: { Authorization: 'Bearer tok' } }), e, d);
  d.culqi.buscarCargo = async () => { throw new Error('caído'); };
  assert.equal((await correr()).status, 200);
  d.culqi.buscarCargo = async () => pago(r.id, 108000);
  assert.equal((await correr()).status, 200);
  assert.equal((await reserva(d, token)).estado, 'confirmada');
});
test('la vista dice si hay un cobro sin resolver, para no ofrecer pagar de nuevo', async () => {
  const { d, token, r } = await enRevisionDe();
  const ver = async () => (await handleEstado(new Request(`https://x.test/api?r=${token}`), env, d)).json();
  assert.equal((await ver()).cobro_en_curso, true);
  d.culqi.obtenerCargo = async () => pago(r.id, 108000);
  await aviso(d, evento());
  assert.equal((await ver()).cobro_en_curso, undefined);
});

// ─── Revisión final (29-dic-2026) ───────────────────────────────────────────
test('si la persona pierde la conexión, el cobro y la confirmación siguen registrados con waitUntil', async () => {
  let soltar;
  const d = deps({ cobrar: (a) => new Promise((ok) => { soltar = () => ok({ tipo: 'aprobado', pago: pago(a.reservaId, a.montoCentimos) }); }) });
  const { token } = await lista(d);
  const tareas = [];
  d.enSegundoPlano = (p) => { tareas.push(p); };
  handleCobrarCulqi(post({ token, origen: ORIGEN }), env, d); // nadie espera la respuesta
  while (!soltar) await new Promise((ok) => setTimeout(ok, 1));
  assert.equal(tareas.length, 1, 'registrado antes de saber si se cobró');
  soltar();
  await tareas[0];
  assert.deepEqual([(await reserva(d, token)).estado, d.eventos], ['confirmada', 1]);
  assert.ok(d.correos.some((c) => c.to === 'ana@x.pe'));
});
const alertas = (d) => d.correos.filter((c) => c.to === 'equipo@x.pe' && /por revisar/.test(c.subject)).length;
test('cobro cortado sin aviso al equipo: el cron avisa una sola vez, aunque Culqi esté caído', async () => {
  for (const buscarCargo of [async () => null, async () => { throw new Error('caído'); }]) {
    const d = deps({ buscarCargo });
    const { token } = await lista(d);
    assert.ok(await repo.marcarCobro(d.db, (await reserva(d, token)).id, T0)); // el pedido murió aquí
    for (const min of [5, 20, 35]) { d.hora = new Date(T0.getTime() + min * 60000); await revisarCobrosPendientes(d, env); }
    assert.equal(alertas(d), 1);
  }
});
test('cobro sin respuesta ya avisado al cobrar: el cron no repite el aviso', async () => {
  const { d } = await enRevisionDe();
  assert.equal(alertas(d), 1);
  d.hora = new Date(T0.getTime() + 5 * 60000);
  await revisarCobrosPendientes(d, env);
  assert.equal(alertas(d), 1);
});
test('un cobro por revisar no sale en el correo de «no pagaron», y en el panel va marcado (también en parejas)', async () => {
  for (const pareja of [false, true]) {
    const { d, token } = await (async () => {
      const x = deps({ cobrar: async () => ({ tipo: 'incierto' }) });
      const l = await lista(x, { pareja });
      await cobrar(x, l.token);
      return { d: x, token: l.token };
    })();
    d.hora = new Date(T0.getTime() + 3 * 3600000);
    d.acceso = async () => ({ ok: true, email: 'r@x.pe' });
    const entre = () => repo.noPagadasEntre(d.db, T0.toISOString(), d.hora.toISOString());
    const panel = async () => (await leer(await handleEquipoReservas(new Request('https://x.test/api'), {}, d))).no_pagadas;
    const csv = async () => (await (await handleEquipoExcel(new Request('https://x.test/api'), {}, d)).text()).trim().split('\r\n').slice(2).map((l) => l.split(',')[0]);
    const n = pareja ? 2 : 1;
    assert.equal((await entre()).length, 0);
    assert.deepEqual((await panel()).map((f) => f.cobro_por_revisar), Array(n).fill(1));
    assert.deepEqual(await csv(), Array(n).fill('Cobro por revisar'));
    await repo.soltarCobro(d.db, (await reserva(d, token)).id);
    if (pareja) await d.db.prepare('UPDATE reservas SET cobro_en = NULL').run();
    assert.equal((await entre()).length, n);
    assert.deepEqual((await panel()).map((f) => f.cobro_por_revisar), Array(n).fill(0));
    assert.deepEqual(await csv(), Array(n).fill('No pagó'));
  }
});

// ─── Botón del panel «No se cobró, liberar» ─────────────────────────────────
const liberar = async (d, id, acceso = { ok: true, email: 'r@x.pe' }) => { d.acceso = async () => acceso; return leer(await handleLiberarCobro(post({ id }), env, d)); };
test('liberar: busca el cobro y, si no existe, el paciente puede pagar otra vez', async () => {
  const { d, token, r } = await enRevisionDe();
  d.hora = new Date(T0.getTime() + 11 * 60000);
  assert.deepEqual(await liberar(d, r.id), { status: 200, ok: true, estado: 'liberada' });
  assert.equal((await reserva(d, token)).cobro_en, null);
  d.culqi.cobrar = async (a) => aprobado(a);
  assert.equal((await cobrar(d, token)).estado, 'confirmada');
  assert.equal((await liberar(d, r.id)).status, 409);
});
test('liberar: si el cobro sí pasó, confirma la cita y no libera', async () => {
  const { d, token, r } = await enRevisionDe();
  d.hora = new Date(T0.getTime() + 11 * 60000);
  d.culqi.buscarCargo = async () => pago(r.id, 108000);
  assert.deepEqual(await liberar(d, r.id), { status: 200, ok: true, estado: 'confirmada' });
  assert.equal((await reserva(d, token)).estado, 'confirmada');
});
test('liberar: no suelta nada sin sesión, antes de 10 minutos ni con Culqi caído', async () => {
  const { d, token, r } = await enRevisionDe();
  assert.equal((await liberar(d, r.id, { ok: false })).status, 401);
  assert.equal((await liberar(d, r.id)).status, 409);
  d.hora = new Date(T0.getTime() + 11 * 60000);
  d.culqi.buscarCargo = async () => { throw new Error('caído'); };
  assert.equal((await liberar(d, r.id)).status, 502);
  assert.equal((await liberar(d, 'no-existe')).status, 404);
  assert.ok((await reserva(d, token)).cobro_en);
});
test('liberar: en una pareja sirve desde cualquiera de las dos filas', async () => {
  const d = deps({ cobrar: async () => ({ tipo: 'incierto' }) });
  const { token } = await lista(d, { pareja: true });
  await cobrar(d, token);
  d.hora = new Date(T0.getTime() + 11 * 60000);
  const filas = (await d.db.prepare('SELECT id FROM reservas WHERE cobro_en IS NULL').all()).results;
  assert.equal((await liberar(d, filas[0].id)).estado, 'liberada');
  assert.equal((await d.db.prepare('SELECT COUNT(*) AS n FROM reservas WHERE cobro_en IS NOT NULL').first()).n, 0);
});
