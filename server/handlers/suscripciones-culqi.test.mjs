// Pago mensual con Culqi de punta a punta: reserva, link sin cita, penalidad, avisos y revisión cada 15 minutos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';
import { culqiMensualFalso } from '../pagos/culqi-mensual-falso.mjs';
import { crearLinkPago } from '../pagos/links.mjs';
import * as repo from '../reservas/repo.mjs';
import * as sus from '../suscripciones/repo.mjs';
import { handleApartar, handlePagar } from './reservas.mjs';
import { handleCobrarCulqi, handleLiberarCobro, handleWebhookCulqi } from './culqi.mjs';
import { handleSuscripcionCancelar, handleSuscripcionLink, handleRevisionCobros } from './suscripciones.mjs';
import { handleCobrarSuscripcionCulqi, revisarMensualesCulqi } from './suscripciones-culqi.mjs';
import { handleEquipoSuscripciones } from './equipo-suscripciones.mjs';

const T0 = new Date('2026-10-05T15:00:00Z');
const env = { PUBLIC_SITE_URL: 'https://www.ajlnutricion.com', NOTIFICATION_EMAIL: 'equipo@x.pe', SUSCRIPCIONES_ABIERTAS: '1', PAREJAS_ABIERTAS: '1', MP_CAMBIO_MONTO: '1',
  CULQI_ABIERTO: '1', CULQI_PUBLIC_KEY: 'pk_test_x', CULQI_SECRET_KEY: 'sk_test_x' };
const ORIGEN = 'tkn_test_abcdefgh12345678';
const persona = (n, a, doc, w) => ({ nombres: n, apellido_paterno: a, apellido_materno: '', whatsapp: w, email: `${n.toLowerCase()}@x.pe`, fecha_nacimiento: '1990-05-04', tipo_documento: 'dni', documento: doc });
const UNA = { ...persona('Ana', 'Pérez', '12345678', '987654321'), acepto: true, novedades: false };
const DOS = { p1: persona('Ana', 'Pérez', '12345678', '987654321'), p2: persona('Luis', 'Soto', '87654321', '987654322'), autorizo_p2: true, quien_paga: 'p1', acepto: true, novedades: false };

function deps(o = {}) {
  const f = culqiMensualFalso(o);
  const d = { db: d1DePrueba(), nutricionistas, hora: T0, ahora: () => d.hora, correos: [], cobros: [], eventos: 0, f, esperar: async () => {},
    sendEmail: async (c) => { d.correos.push(c); return true; },
    google: { listarEventos: async () => [], crearEvento: async () => ({ id: `ev${++d.eventos}`, meet: null }), borrarEvento: async () => true },
    mp: new Proxy({}, { get: (_, n) => { throw new Error(`no es de Mercado Pago: ${String(n)}`); } }),
    acceso: async () => ({ ok: true, email: 'r@x.pe', admin: true }),
    culqi: { mensual: f.mensual, obtenerCargo: f.obtenerCargo, buscarCargo: async () => null,
      cobrar: async (a) => { d.cobros.push(a); return d.unico(a); } } };
  d.unico = (a) => ({ tipo: 'aprobado', pago: pagoPen(a) });
  return d;
}
const pagoPen = (a) => ({ id: 'chr_test_penalidad1', status: 'approved', transaction_amount: a.montoCentimos / 100, currency_id: 'PEN', external_reference: a.reservaId, payment_method_id: 'visa' });
const post = (c) => new Request('https://x.test/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(c) });
const leer = async (r) => ({ status: r.status, ...(await r.json()) });
async function lista(d, pareja = false) {
  const k = await crearLinkPago(d.db, { producto: 'constancia', duracion: 3, por: 'r@x.pe', ahora: T0 });
  const a = await leer(await handleApartar(post({ producto: pareja ? 'pareja_constancia' : 'constancia', duracion: 3, modalidad: 'presencial', inicio: pareja ? '2026-10-06T16:00:00Z' : '2026-10-06T17:00:00Z', k }), env, d));
  assert.equal(a.status, 200, a.error);
  const p = await leer(await handlePagar(post({ ...(pareja ? DOS : UNA), token: a.token, forma: 'mensual', acepto_suscripcion: true }), env, d));
  assert.equal(p.status, 200, p.error);
  return { token: a.token, p };
}
const cobrar = async (d, token) => leer(await handleCobrarCulqi(post({ token, origen: ORIGEN }), env, d));
const cobrarSus = async (d, s, que, e = env) => leer(await handleCobrarSuscripcionCulqi(post({ s, origen: ORIGEN, que }), e, d));
const aviso = async (d, id) => leer(await handleWebhookCulqi(post({ object: 'event', data: JSON.stringify({ id }) }), env, d));
const todas = async (d) => (await d.db.prepare('SELECT * FROM suscripciones ORDER BY creado_en').all()).results;
const alEquipo = (d, r) => d.correos.filter((c) => c.to !== 'ana@x.pe' && r.test(c.subject)).length;
const mas = (d, min) => { d.hora = new Date(d.hora.getTime() + min * 60000); };

test('reserva mensual: el primer cobro confirma la cita y activa el plan', async () => {
  const d = deps();
  const { token, p } = await lista(d);
  assert.equal(p.culqi.mensual, true);
  assert.deepEqual(await cobrar(d, token), { status: 200, ok: true, estado: 'confirmada' });
  const [s] = await todas(d);
  assert.deepEqual([s.estado, s.cobros_aprobados, d.eventos, d.cobros.length], ['activa', 1, 1, 0]);
  assert.equal(Object.values(d.f.planes)[0].amount, 36000);
});
test('pareja mensual: una suscripción por los dos y las dos citas confirmadas', async () => {
  const d = deps();
  const { token } = await lista(d, true);
  assert.equal((await cobrar(d, token)).estado, 'confirmada');
  assert.deepEqual((await d.db.prepare('SELECT estado FROM reservas').all()).results.map((x) => x.estado), ['confirmada', 'confirmada']);
  const filas = await todas(d);
  assert.deepEqual([filas.length, filas[0].personas, filas[0].cuota_centimos, d.f.creadas.length], [1, 2, 65000, 1]);
});
test('reserva mensual con tarjeta rechazada: se dice al momento, no hay cita y se prueba otra', async () => {
  const d = deps({ primero: 'rechazado' });
  const { token } = await lista(d);
  const r = await cobrar(d, token);
  assert.deepEqual([r.status, r.motivo], [402, 'rechazado']);
  const fila = await repo.reservaPorToken(d.db, token);
  assert.deepEqual([fila.estado, fila.cobro_en, d.eventos, d.f.vivas().length], ['pagando', null, 0, 0]);
  d.f.o.primero = 'cobrado';
  assert.equal((await cobrar(d, token)).estado, 'confirmada');
});
test('doble toque: una sola suscripción', async () => {
  const d = deps();
  const { token } = await lista(d);
  const r = await Promise.all([cobrar(d, token), cobrar(d, token)]);
  assert.deepEqual(r.map((x) => x.status).sort(), [200, 409]);
  assert.equal(d.f.creadas.length, 1);
});
test('sin respuesta: en revisión y sin otro intento; la revisión la libera si no hubo nada', async () => {
  const d = deps({ nuncaLlego: true });
  const { token } = await lista(d);
  assert.equal((await cobrar(d, token)).estado, 'revisando');
  assert.equal((await cobrar(d, token)).motivo, 'en_curso');
  assert.equal((await leer(await handlePagar(post({ ...UNA, token, forma: 'mensual', acepto_suscripcion: true }), env, d))).status, 409);
  mas(d, 5);
  d.mp = { listarSuscripcionesVigentes: async () => [] };
  await handleRevisionCobros(new Request('https://x.test/api', { method: 'POST', headers: { Authorization: 'Bearer tok' } }), { ...env, RESUMEN_TOKEN: 'tok' }, d);
  assert.equal((await repo.reservaPorToken(d.db, token)).cobro_en, null);
});
test('el cobro tarda más que la espera: el aviso de Culqi confirma la cita', async () => {
  const d = deps({ tarda: 9 });
  const { token } = await lista(d);
  assert.equal((await cobrar(d, token)).estado, 'revisando');
  await d.f.mensual.leer(d.f.creadas[0].id);
  await d.f.mensual.leer(d.f.creadas[0].id);
  const chr = d.f.creadas[0].cobros[0].id;
  assert.equal((await aviso(d, chr)).status, 200);
  await aviso(d, chr);
  assert.equal((await repo.reservaPorToken(d.db, token)).estado, 'confirmada');
  assert.deepEqual([(await todas(d))[0].cobros_aprobados, d.eventos], [1, 1]);
});
test('aviso del segundo mes: suma el cobro y manda el recibo; repetido, nada', async () => {
  const d = deps();
  await cobrar(d, (await lista(d)).token);
  d.f.cobrar('cobrado');
  const n = d.correos.length;
  await aviso(d, d.f.creadas[0].cobros[1].id);
  const m = d.correos.length;
  await aviso(d, d.f.creadas[0].cobros[1].id);
  assert.ok(m > n);
  assert.deepEqual([(await todas(d))[0].cobros_aprobados, d.correos.length], [2, m]);
});
test('un intento cerrado que igual cobró: avisa una vez para devolverlo y no suma', async () => {
  const d = deps({ primero: 'rechazado' });
  const { token } = await lista(d);
  await cobrar(d, token);
  d.f.cobrar('cobrado');
  const chr = d.f.creadas[0].cobros[1].id;
  await aviso(d, chr);
  await aviso(d, chr);
  assert.equal(alEquipo(d, /no corresponde: devolver/), 1);
  assert.equal((await todas(d))[0].cobros_aprobados, 0);
});
test('sin aviso: la revisión registra el cobro cuando ya pasó su fecha', async () => {
  const d = deps();
  await cobrar(d, (await lista(d)).token);
  d.f.cobrar('cobrado');
  await revisarMensualesCulqi(d, env);
  assert.equal((await todas(d))[0].cobros_aprobados, 1);
  d.hora = new Date('2027-01-29T16:00:00Z');
  await revisarMensualesCulqi(d, env);
  assert.equal((await todas(d))[0].cobros_aprobados, 2);
});

// ─── Link del panel, sin cita ───
async function conLink(d, e = env) {
  const c = await leer(await handleEquipoSuscripciones(post({ nombre: 'Ana Pérez', producto: 'constancia', meses: 3, pasarela: 'culqi' }), e, d));
  return { c, l: c.url && new URL(c.url).searchParams.get('l') };
}
const llenar = async (d, l) => leer(await handleSuscripcionLink(post({ l, email: 'ana@x.pe', tipo_documento: 'dni', documento: '12345678', whatsapp: '+51987654321', acepto: true }), env, d));
test('link: se crea con Culqi, se llena, cobra y queda activo; después ya no sirve', async () => {
  const d = deps();
  const { l } = await conLink(d);
  const v = await leer(await handleSuscripcionLink(new Request(`https://x.test/api?l=${l}`), env, d));
  assert.equal(v.pasarela, 'culqi');
  const j = await llenar(d, l);
  assert.deepEqual([j.status, j.url, j.culqi.monto_centimos, j.culqi.yape], [200, undefined, 36000, false]);
  assert.equal((await llenar(d, l)).status, 200, 'cerró la ventana y volvió a tocar pagar');
  assert.deepEqual(await cobrarSus(d, j.s, 'plan'), { status: 200, ok: true, estado: 'activa' });
  assert.equal((await llenar(d, l)).status, 410);
  await cobrarSus(d, j.s, 'plan');
  assert.equal(d.f.creadas.length, 1);
});
test('link: con la tarjeta rechazada sirve todavía; con doble toque cobra una vez', async () => {
  const d = deps({ primero: 'rechazado' });
  const { l } = await conLink(d);
  const { s } = await llenar(d, l);
  assert.equal((await cobrarSus(d, s, 'plan')).status, 402);
  d.f.o.primero = 'cobrado';
  const r = await Promise.all([cobrarSus(d, s, 'plan'), cobrarSus(d, s, 'plan')]);
  assert.deepEqual(r.map((x) => x.status).sort(), [200, 409]);
  assert.equal(d.f.vivas().length, 1);
});
test('link sin respuesta: en revisión, un solo aviso al equipo, y se libera si no hubo nada', async () => {
  const d = deps({ nuncaLlego: true });
  const { l } = await conLink(d);
  const { s } = await llenar(d, l);
  assert.equal((await cobrarSus(d, s, 'plan')).estado, 'revisando');
  assert.equal((await cobrarSus(d, s, 'plan')).motivo, 'en_curso');
  assert.equal(alEquipo(d, /Culqi por revisar/), 1);
  mas(d, 5);
  await revisarMensualesCulqi(d, env);
  d.f.o.nuncaLlego = false;
  assert.equal((await cobrarSus(d, s, 'plan')).estado, 'activa');
});
test('link: no cobra sin datos aceptados, vencido, con Culqi apagado ni una suscripción con cita', async () => {
  const d = deps();
  const { l } = await conLink(d);
  const [fila] = await todas(d);
  assert.equal((await cobrarSus(d, fila.token, 'plan')).status, 400);
  await llenar(d, l);
  assert.equal((await cobrarSus(d, fila.token, 'plan', { ...env, CULQI_ABIERTO: '0' })).status, 503);
  assert.equal((await cobrarSus(d, fila.token, 'otra')).status, 400);
  mas(d, 8 * 24 * 60);
  assert.equal((await cobrarSus(d, fila.token, 'plan')).status, 410);
  const r = deps();
  await lista(r);
  assert.equal((await cobrarSus(r, (await todas(r))[0].token, 'plan')).status, 400);
  assert.equal(d.f.creadas.length + r.f.creadas.length, 0);
});
test('link con Culqi apagado: el panel no lo crea', async () => {
  const d = deps();
  assert.equal((await conLink(d, { ...env, CULQI_ABIERTO: '0' })).c.status, 409);
});

// ─── Bajas y penalidad ───
const pedirBaja = async (d, s, o) => leer(await handleSuscripcionCancelar(post({ s, ...o }), env, d));
async function activa(o, pareja = false) {
  const d = deps(o);
  await cobrar(d, (await lista(d, pareja)).token);
  return { d, s: (await todas(d))[0] };
}
test('penalidad con Culqi: se paga en la ventana y recién ahí se cancela', async () => {
  const { d, s } = await activa();
  const j = await pedirBaja(d, s.token, { pagar: true });
  assert.deepEqual([j.status, j.url, j.culqi.yape, d.f.vivas().length], [200, undefined, true, 1]);
  assert.ok(j.culqi.monto_centimos > 0);
  assert.deepEqual(await cobrarSus(d, j.s, 'penalidad'), { status: 200, ok: true, estado: 'pagada' });
  const [f] = await todas(d);
  assert.deepEqual([f.estado, f.penalidad_estado, d.f.vivas().length, d.cobros[0].montoCentimos], ['cancelada', 'pagada', 0, j.culqi.monto_centimos]);
  await cobrarSus(d, j.s, 'penalidad');
  assert.equal(d.cobros.length, 1);
});
test('penalidad rechazada: el plan sigue; sin respuesta: en revisión hasta que aparece', async () => {
  const { d, s } = await activa();
  await pedirBaja(d, s.token, { pagar: true });
  d.unico = () => ({ tipo: 'rechazado', mensaje: 'Sin fondos' });
  assert.equal((await cobrarSus(d, s.token, 'penalidad')).status, 402);
  assert.equal((await todas(d))[0].estado, 'activa');
  d.unico = () => ({ tipo: 'incierto' });
  assert.equal((await cobrarSus(d, s.token, 'penalidad')).estado, 'revisando');
  assert.equal((await cobrarSus(d, s.token, 'penalidad')).motivo, 'en_curso');
  assert.equal((await pedirBaja(d, s.token, { pagar: true })).motivo, 'en_curso');
  mas(d, 5);
  d.culqi.buscarCargo = async (q) => pagoPen(q);
  await revisarMensualesCulqi(d, env);
  assert.deepEqual([(await todas(d))[0].estado, (await todas(d))[0].penalidad_estado], ['cancelada', 'pagada']);
});
test('cancelar sin pagar ahora: se corta en Culqi y la penalidad queda pendiente', async () => {
  const { d, s } = await activa();
  assert.equal((await pedirBaja(d, s.token, { pagar: false })).status, 200);
  assert.deepEqual([(await todas(d))[0].penalidad_estado, d.f.vivas().length], ['pendiente', 0]);
});
test('pareja: si sale una persona va por traspaso, porque Culqi no deja bajar el monto', async () => {
  const { d, s } = await activa({}, true);
  const j = await pedirBaja(d, s.token, { quien: 1, pagar: false });
  assert.equal(j.status, 200, j.error);
  assert.equal(j.traspaso, true);
  assert.equal(d.f.vivas().length, 1);
});
test('liberar una reserva mensual: solo si en Culqi no quedó una suscripción viva', async () => {
  const pedir = async (d, id) => leer(await handleLiberarCobro(post({ id }), env, d));
  for (const [o, status] of [[{ nuncaLlego: true }, 200], [{ tarda: 99 }, 409]]) {
    const d = deps(o);
    const { token } = await lista(d);
    assert.equal((await cobrar(d, token)).estado, 'revisando');
    mas(d, 11);
    assert.equal((await pedir(d, (await repo.reservaPorToken(d.db, token)).id)).status, status);
    assert.equal((await repo.reservaPorToken(d.db, token)).cobro_en === null, status === 200);
  }
});
