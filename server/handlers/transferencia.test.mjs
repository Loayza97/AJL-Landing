// Pago por transferencia (21-dic-2026): el endpoint de /reservar/ y la confirmación desde el panel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';
import { handleApartar, handlePagar, handleTransferencia, handleEstado } from './reservas.mjs';
import { handleTransferencias, handleConfirmarTransferencia, handleLiberarTransferencia } from './equipo-transferencias.mjs';
import { RETENCION_TRANSFERENCIA_MIN } from '../reservas/constantes.mjs';
import { codigoReserva } from '../../src/data/transferencia.js';
import * as repo from '../reservas/repo.mjs';

const t0 = new Date('2026-10-05T15:00:00Z');
const env = { PUBLIC_SITE_URL: 'https://www.ajlnutricion.com', NOTIFICATION_EMAIL: 'equipo@x.pe', SUSCRIPCIONES_ABIERTAS: '1', PAREJAS_ABIERTAS: '1' };
function deps(extra = {}) {
  let reloj = t0;
  const correos = [];
  const eventos = [];
  const preferencias = [];
  const d = {
    db: d1DePrueba(), nutricionistas, ahora: () => reloj, correos, eventos, preferencias,
    sendEmail: async (m) => { correos.push(m); return true; },
    google: { listarEventos: async () => [], crearEvento: async (e) => { eventos.push(e); return { id: `ev${eventos.length}`, meet: null }; } },
    mp: { crearPreferencia: async (p) => { preferencias.push(p); return { id: 'pref', init_point: 'https://mp/pagar' }; } },
    acceso: async () => ({ ok: true, email: 'romi@x.pe' }),
    mover: (min) => { reloj = new Date(t0.getTime() + min * 60000); },
    ...extra,
  };
  return d;
}
const post = (ruta, cuerpo) => new Request(`https://x.test${ruta}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
const get = (ruta) => new Request(`https://x.test${ruta}`);
const apartar = async (d, o = {}) => (await handleApartar(post('/api/reservas/apartar', { producto: 'constancia', duracion: 3, modalidad: 'presencial',
  inicio: '2026-10-06T17:00:00Z', ...o }), env, d)).json();
const datos = { nombres: 'Ana', apellido_paterno: 'Pérez', apellido_materno: '', whatsapp: '987 654 321', email: 'ana@x.pe',
  fecha_nacimiento: '1990-05-04', tipo_documento: 'dni', documento: '12345678', acepto: true, novedades: true };
const transferir = (d, cuerpo) => handleTransferencia(post('/api/reservas/transferencia', cuerpo), env, d);
const fila = (d, id) => d.db.prepare('SELECT * FROM reservas WHERE id = ?1').bind(id).first();

test('transferencia: valida igual que el pago (el servidor decide) y no escribe nada si falla', async () => {
  const d = deps();
  const { token } = await apartar(d);
  for (const malo of [{ email: 'malo' }, { documento: '' }, { acepto: false }, { fecha_nacimiento: '2020-01-01' }]) {
    assert.equal((await transferir(d, { ...datos, token, ...malo })).status, 400, JSON.stringify(malo));
  }
  assert.equal((await transferir(d, { ...datos, token: 'no-existe' })).status, 404);
  const r = await repo.reservaPorToken(d.db, token);
  assert.equal(r.estado, 'apartada');
  assert.equal(r.forma_pago, 'completo');
  assert.equal(await d.db.prepare('SELECT COUNT(*) AS n FROM clientes').first().then((x) => x.n), 0);
});

test('transferencia: deja la reserva «pagando» 120 min, guarda la ficha y las condiciones, y no crea preferencia de Mercado Pago', async () => {
  const d = deps();
  const apartada = await apartar(d);
  d.mover(10);
  const res = await transferir(d, { ...datos, token: apartada.token });
  assert.equal(res.status, 200);
  const v = await res.json();
  const r = await repo.reservaPorToken(d.db, apartada.token);
  assert.equal(r.estado, 'pagando');
  assert.equal(r.forma_pago, 'transferencia');
  assert.equal(Date.parse(r.retencion_hasta) - Date.parse(t0) , (10 + RETENCION_TRANSFERENCIA_MIN) * 60000, 'ahora + 120 min');
  assert.ok(r.acepto_condiciones_version);
  assert.equal(r.novedades_optin, 1);
  assert.deepEqual([r.nombres, r.dni, r.email], ['Ana', '12345678', 'ana@x.pe']);
  assert.equal(d.preferencias.length, 0, 'no se abre Mercado Pago');
  // Respuesta: monto, código corto y hasta cuándo se guarda la hora.
  assert.equal(v.monto_centimos, 108000);
  assert.equal(v.codigo, codigoReserva(r.id));
  assert.match(v.codigo, /^[A-Z0-9]{6}$/);
  assert.equal(v.retencion_hasta, r.retencion_hasta);
  assert.equal(v.forma_pago, 'transferencia');
  assert.equal(v.titulo, '2 sesiones al mes · 3 meses');
  // La página de estado (retomar con ?r=) devuelve lo mismo.
  const e = await (await handleEstado(get(`/api/reservas/estado?r=${apartada.token}`), env, d)).json();
  assert.equal(e.codigo, v.codigo);
  assert.equal(e.estado, 'pagando');
});

test('transferencia: repetirla no renueva las 2 horas; la hora sigue ocupada mientras tanto y se libera al vencer', async () => {
  const d = deps();
  const { token } = await apartar(d);
  await transferir(d, { ...datos, token });
  const primera = (await repo.reservaPorToken(d.db, token)).retencion_hasta;
  d.mover(60);
  assert.equal((await transferir(d, { ...datos, token })).status, 200);
  assert.equal((await repo.reservaPorToken(d.db, token)).retencion_hasta, primera, 'el plazo no se alarga');
  // Otra persona no puede tomar la hora mientras se espera el comprobante.
  d.mover(100);
  const otra = await handleApartar(post('/api/reservas/apartar', { producto: 'constancia', duracion: 3, modalidad: 'presencial', inicio: '2026-10-06T17:00:00Z' }), env, d);
  assert.equal(otra.status, 409);
  // Vencidas las 2 horas, la limpieza la marca «expirada» y la hora queda libre.
  d.mover(121);
  const libre = await handleApartar(post('/api/reservas/apartar', { producto: 'constancia', duracion: 3, modalidad: 'presencial', inicio: '2026-10-06T17:00:00Z' }), env, d);
  assert.equal(libre.status, 200);
  assert.equal((await repo.reservaPorToken(d.db, token)).estado, 'expirada');
});

test('transferencia: no se puede con el cobro mensual', async () => {
  const d = deps();
  const { token } = await apartar(d, { forma: 'mensual' });
  const res = await transferir(d, { ...datos, token });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).motivo, 'mensual');
  const r = await repo.reservaPorToken(d.db, token);
  assert.equal(r.forma_pago, 'mensual');
  assert.equal(r.estado, 'apartada');
});

test('transferencia y luego Mercado Pago: vuelve a «completo» y no acorta el plazo que tenía', async () => {
  const d = deps();
  const { token } = await apartar(d);
  await transferir(d, { ...datos, token });
  const plazo = (await repo.reservaPorToken(d.db, token)).retencion_hasta;
  d.mover(40); // pasados los 30 min del pago con Mercado Pago
  const res = await handlePagar(post('/api/reservas/pagar', { ...datos, token }), env, d);
  assert.equal(res.status, 200);
  const r = await repo.reservaPorToken(d.db, token);
  assert.equal(r.forma_pago, 'completo');
  assert.equal(r.retencion_hasta, plazo);
  assert.equal(d.preferencias.length, 1);
});

test('transferencia del Plan Parejas: las dos reservas esperan la transferencia con el monto de los dos', async () => {
  const d = deps();
  const a = await apartar(d, { producto: 'pareja_constancia', inicio: '2026-10-06T19:00:00Z' });
  const res = await transferir(d, { token: a.token, p1: P1, p2: P2, quien_paga: 'p1',
    autorizo_p2: true, acepto: true, novedades: false });
  assert.equal(res.status, 200);
  const v = await res.json();
  assert.equal(v.monto_centimos, 195000);
  const filas = (await d.db.prepare("SELECT estado, forma_pago, retencion_hasta FROM reservas ORDER BY pareja_orden").all()).results;
  assert.deepEqual(filas.map((x) => [x.estado, x.forma_pago]), [['pagando', 'transferencia'], ['pagando', 'transferencia']]);
  assert.equal(filas[0].retencion_hasta, filas[1].retencion_hasta);
  assert.equal(d.preferencias.length, 0);
});

// Datos de prueba, inventados (los mismos de reservas-pareja.test.mjs).
const P1 = { nombres: 'Ana', apellido_paterno: 'Prueba', apellido_materno: 'Uno', tipo_documento: 'dni', documento: '11111111',
  fecha_nacimiento: '1990-05-04', pais: 'PE', whatsapp: '900 000 001', email: 'ana@ejemplo.pe' };
const P2 = { nombres: 'Beto', apellido_paterno: 'Prueba', apellido_materno: 'Dos', tipo_documento: 'dni', documento: '22222222',
  fecha_nacimiento: '1991-06-07', pais: 'PE', whatsapp: '900 000 002', email: 'beto@ejemplo.pe' };

// ─── Panel ───────────────────────────────────────────────────────────────────

async function enEspera(d) {
  const { token } = await apartar(d);
  await transferir(d, { ...datos, token });
  return repo.reservaPorToken(d.db, token);
}

test('panel: lista «Esperando transferencia» con monto, código y hora límite; sin sesión, 401', async () => {
  const d = deps();
  const r = await enEspera(d);
  const sin = deps({ db: d.db, acceso: async () => ({ ok: false }) });
  assert.equal((await handleTransferencias(get('/api/equipo/transferencias'), env, sin)).status, 401);
  assert.equal((await handleConfirmarTransferencia(post('/x', { id: r.id }), env, sin)).status, 401);
  assert.equal((await handleLiberarTransferencia(post('/x', { id: r.id }), env, sin)).status, 401);
  const lista = await (await handleTransferencias(get('/api/equipo/transferencias'), env, d)).json();
  assert.equal(lista.filas.length, 1);
  const f = lista.filas[0];
  assert.deepEqual([f.id, f.codigo, f.monto_centimos, f.retencion_hasta, f.esperando, f.nombre],
    [r.id, codigoReserva(r.id), 108000, r.retencion_hasta, true, 'Ana Pérez']);
  // Vencida, sigue a la vista (puede llegar tarde) pero ya no «esperando».
  d.mover(200);
  const tarde = await (await handleTransferencias(get('/api/equipo/transferencias'), env, d)).json();
  assert.equal(tarde.filas[0].esperando, false);
});

test('panel: «Confirmar pago recibido» hace lo mismo que un pago aprobado de Mercado Pago, una sola vez', async () => {
  const d = deps();
  const r = await enEspera(d);
  const res = await handleConfirmarTransferencia(post('/api/equipo/transferencia-confirmar', { id: r.id }), env, d);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).estado, 'confirmada');
  const c = await fila(d, r.id);
  assert.equal(c.estado, 'confirmada');
  assert.equal(c.retencion_hasta, null);
  assert.equal(c.google_event_id, 'ev1');
  assert.equal(d.eventos.length, 1, 'evento de calendario');
  assert.ok(d.correos.some((m) => m.to === 'ana@x.pe'), 'correo de confirmación al paciente');
  assert.ok(d.correos.some((m) => m.to === 'equipo@x.pe'), 'correo al equipo');
  const pago = await d.db.prepare('SELECT * FROM pagos WHERE reserva_id = ?1').bind(r.id).first();
  assert.deepEqual([pago.mp_payment_id, pago.estado, pago.monto_centimos, pago.metodo, pago.neto_centimos],
    [`transf-${r.id}`, 'approved', 108000, 'transferencia', 108000]);
  assert.match(pago.detalle, /romi@x\.pe/);
  // Un segundo clic (u otra persona del equipo a la vez) no repite correos, eventos ni pagos.
  const correos = d.correos.length;
  const otra = await handleConfirmarTransferencia(post('/api/equipo/transferencia-confirmar', { id: r.id }), env, d);
  assert.equal(otra.status, 200);
  assert.equal(d.correos.length, correos);
  assert.equal(d.eventos.length, 1);
  assert.equal((await d.db.prepare('SELECT COUNT(*) AS n FROM pagos').first()).n, 1);
  // Ya no sale en la lista de espera.
  assert.equal((await (await handleTransferencias(get('/api/equipo/transferencias'), env, d)).json()).filas.length, 0);
});

test('panel: confirmar una transferencia que llegó tarde revive la hora si sigue libre', async () => {
  const d = deps();
  const r = await enEspera(d);
  d.mover(200);
  await apartar(d, { inicio: '2026-10-06T15:00:00Z' }); // otra reserva corre la limpieza: la de la transferencia queda «expirada»
  assert.equal((await fila(d, r.id)).estado, 'expirada');
  const res = await handleConfirmarTransferencia(post('/api/equipo/transferencia-confirmar', { id: r.id }), env, d);
  assert.equal((await res.json()).estado, 'confirmada');
});

test('panel: no confirma una reserva que no es por transferencia', async () => {
  const d = deps();
  const { token } = await apartar(d);
  await handlePagar(post('/api/reservas/pagar', { ...datos, token }), env, d);
  const r = await repo.reservaPorToken(d.db, token);
  const res = await handleConfirmarTransferencia(post('/api/equipo/transferencia-confirmar', { id: r.id }), env, d);
  assert.equal(res.status, 409);
  assert.equal((await fila(d, r.id)).estado, 'pagando');
  assert.equal((await d.db.prepare('SELECT COUNT(*) AS n FROM pagos').first()).n, 0);
});

test('panel: «Liberar horario» la cancela y la hora queda libre; después ya no se puede confirmar', async () => {
  const d = deps();
  const r = await enEspera(d);
  assert.equal((await handleLiberarTransferencia(post('/api/equipo/transferencia-liberar', { id: r.id }), env, d)).status, 200);
  const c = await fila(d, r.id);
  assert.equal(c.estado, 'cancelada');
  assert.equal(c.editada_por, 'romi@x.pe');
  const libre = await handleApartar(post('/api/reservas/apartar', { producto: 'constancia', duracion: 3, modalidad: 'presencial', inicio: '2026-10-06T17:00:00Z' }), env, d);
  assert.equal(libre.status, 200);
  assert.equal((await handleLiberarTransferencia(post('/api/equipo/transferencia-liberar', { id: r.id }), env, d)).status, 409);
  assert.equal((await handleConfirmarTransferencia(post('/api/equipo/transferencia-confirmar', { id: r.id }), env, d)).status, 409);
});

test('panel: confirmar la transferencia de una pareja confirma las dos citas con un solo pago', async () => {
  const d = deps();
  const a = await apartar(d, { producto: 'pareja_constancia', inicio: '2026-10-06T19:00:00Z' });
  await transferir(d, { token: a.token, p1: P1, p2: P2, quien_paga: 'p1', autorizo_p2: true, acepto: true });
  const lista = await (await handleTransferencias(get('/api/equipo/transferencias'), env, d)).json();
  assert.equal(lista.filas.length, 1, 'una fila por compra');
  assert.equal(lista.filas[0].monto_centimos, 195000);
  // Desde el id de la reserva 2 también confirma (el pago es de la 1).
  const b = await d.db.prepare('SELECT id FROM reservas WHERE pareja_orden = 2').first();
  const res = await handleConfirmarTransferencia(post('/x', { id: b.id }), env, d);
  assert.equal((await res.json()).estado, 'confirmada');
  const estados = (await d.db.prepare('SELECT estado FROM reservas ORDER BY pareja_orden').all()).results.map((x) => x.estado);
  assert.deepEqual(estados, ['confirmada', 'confirmada']);
  const pago = await d.db.prepare('SELECT monto_centimos, reserva_id FROM pagos').first();
  assert.equal(pago.monto_centimos, 195000);
  assert.equal(pago.reserva_id, lista.filas[0].id);
});

// ─── La forma de pago se elige al pagar (Alejandro, 22-dic-2026) ─────────────
// /transferencia acepta `forma: 'completo'`: una reserva que quedó apartada como mensual (página en caché, o
// el paciente cambió de idea) pasa a pago completo y sigue. Con el pago mensual ya empezado, el rechazo de siempre.

test('transferencia con forma completo sobre una reserva apartada como mensual: pasa a pago completo con el total y espera la transferencia', async () => {
  const d = deps();
  const { token } = await apartar(d, { forma: 'mensual' });
  const antes = await repo.reservaPorToken(d.db, token);
  assert.deepEqual([antes.forma_pago, antes.monto_centimos], ['mensual', 36000]);
  const res = await transferir(d, { ...datos, token, forma: 'completo' });
  assert.equal(res.status, 200);
  const v = await res.json();
  const r = await repo.reservaPorToken(d.db, token);
  assert.deepEqual([r.estado, r.forma_pago, r.monto_centimos], ['pagando', 'transferencia', 108000]);
  assert.deepEqual([v.estado, v.forma_pago, v.monto_centimos, v.codigo, v.forma_fija], ['pagando', 'transferencia', 108000, codigoReserva(r.id), true]);
  assert.equal(d.preferencias.length, 0);
});

test('transferencia con forma completo sobre una reserva ya completa: lo de hoy', async () => {
  const d = deps();
  const { token } = await apartar(d);
  const res = await transferir(d, { ...datos, token, forma: 'completo' });
  assert.equal(res.status, 200);
  const r = await repo.reservaPorToken(d.db, token);
  assert.deepEqual([r.estado, r.forma_pago, r.monto_centimos], ['pagando', 'transferencia', 108000]);
});

test('transferencia con forma completo cuando el pago mensual ya empezó: el rechazo de siempre y nada cambia', async () => {
  const d = deps({ mp: { crearSuscripcion: async () => ({ planId: 'plan1', init_point: 'https://mp/sus' }), buscarSuscripcionDePlan: async () => null } });
  const { token } = await apartar(d, { forma: 'mensual' });
  assert.equal((await handlePagar(post('/api/reservas/pagar', { ...datos, token, acepto_suscripcion: true }), env, d)).status, 200);
  const antes = await repo.reservaPorToken(d.db, token);
  assert.deepEqual([antes.estado, antes.forma_pago], ['pagando', 'mensual']);
  const res = await transferir(d, { ...datos, token, forma: 'completo' });
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { ok: false, error: 'El pago mensual es solo con tarjeta. Para transferir, elige pagar todo ahora.', motivo: 'mensual' });
  assert.deepEqual(await repo.reservaPorToken(d.db, token), antes);
});

test('transferencia con forma completo y datos inválidos sobre una apartada mensual: 400 y la forma no cambia', async () => {
  const d = deps();
  const { token } = await apartar(d, { forma: 'mensual' });
  const antes = await repo.reservaPorToken(d.db, token);
  assert.equal((await transferir(d, { ...datos, token, forma: 'completo', email: 'malo' })).status, 400);
  assert.deepEqual(await repo.reservaPorToken(d.db, token), antes);
});

test('transferencia con forma completo sobre una apartada mensual ya vencida: 410 y nada cambia', async () => {
  const d = deps();
  const { token } = await apartar(d, { forma: 'mensual' });
  const antes = await repo.reservaPorToken(d.db, token);
  d.mover(16);
  const res = await transferir(d, { ...datos, token, forma: 'completo' });
  assert.equal(res.status, 410);
  assert.equal((await res.json()).motivo, 'vencida');
  assert.deepEqual(await repo.reservaPorToken(d.db, token), antes);
});

test('transferencia pidiendo forma mensual: no hay transferencia del cobro mensual, aunque la reserva esté guardada como completa', async () => {
  const d = deps();
  const { token } = await apartar(d);
  const antes = await repo.reservaPorToken(d.db, token);
  const res = await transferir(d, { ...datos, token, forma: 'mensual' });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).motivo, 'mensual');
  assert.deepEqual(await repo.reservaPorToken(d.db, token), antes);
});

test('transferencia del Plan Parejas con forma completo sobre una pareja apartada como mensual: las dos pasan a completo con la mitad del total', async () => {
  const d = deps();
  const cuerpo = { p1: P1, p2: P2, quien_paga: 'p1', autorizo_p2: true, acepto: true, novedades: false };
  const a = await apartar(d, { producto: 'pareja_constancia', inicio: '2026-10-06T19:00:00Z', forma: 'mensual' });
  const leer = async () => (await d.db.prepare('SELECT estado, forma_pago, monto_centimos FROM reservas ORDER BY pareja_orden').all()).results.map((x) => [x.estado, x.forma_pago, x.monto_centimos]);
  assert.deepEqual(await leer(), [['apartada', 'mensual', 32500], ['apartada', 'mensual', 32500]]);
  // Sin forma, el rechazo de hoy.
  const sin = await transferir(d, { token: a.token, ...cuerpo });
  assert.equal(sin.status, 400);
  assert.equal((await sin.json()).motivo, 'mensual');
  assert.deepEqual(await leer(), [['apartada', 'mensual', 32500], ['apartada', 'mensual', 32500]]);
  const res = await transferir(d, { token: a.token, ...cuerpo, forma: 'completo' });
  assert.equal(res.status, 200);
  const v = await res.json();
  assert.deepEqual([v.monto_centimos, v.forma_pago, v.forma_fija], [195000, 'transferencia', true]);
  assert.deepEqual(await leer(), [['pagando', 'transferencia', 97500], ['pagando', 'transferencia', 97500]]);
  assert.equal(d.preferencias.length, 0);
});

test('después de una transferencia, pagar con Mercado Pago: forma completo sigue como hoy; forma mensual ya no se puede', async () => {
  const d = deps();
  const { token } = await apartar(d);
  await transferir(d, { ...datos, token });
  const mensual = await handlePagar(post('/api/reservas/pagar', { ...datos, token, forma: 'mensual', acepto_suscripcion: true }), env, d);
  assert.equal(mensual.status, 409);
  assert.equal((await mensual.json()).motivo, 'forma_fija');
  assert.equal((await repo.reservaPorToken(d.db, token)).forma_pago, 'transferencia');
  const completo = await handlePagar(post('/api/reservas/pagar', { ...datos, token, forma: 'completo' }), env, d);
  assert.equal(completo.status, 200);
  const r = await repo.reservaPorToken(d.db, token);
  assert.deepEqual([r.forma_pago, r.monto_centimos], ['completo', 108000]);
  assert.equal(d.preferencias[0].montoCentimos, 108000);
});

test('transferencia con forma completo y el pago mensual empieza justo antes: el rechazo del mensual, sin cambiar la forma', async () => {
  const d = deps();
  const { token } = await apartar(d, { forma: 'mensual' });
  const prepare = d.db.prepare;
  d.db.prepare = (sql) => {
    if (/SET forma_pago = \?1, monto_centimos = \?2/.test(sql)) {
      d.db.prepare = prepare;
      const cambiar = prepare(sql);
      return { bind: (...p) => ({ run: async () => {
        await prepare(`UPDATE reservas SET estado = 'pagando' WHERE token = ?1`).bind(token).run();
        return cambiar.bind(...p).run();
      } }) };
    }
    return prepare(sql);
  };
  const res = await transferir(d, { ...datos, token, forma: 'completo' });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).motivo, 'mensual');
  const r = await repo.reservaPorToken(d.db, token);
  assert.deepEqual([r.estado, r.forma_pago, r.monto_centimos], ['pagando', 'mensual', 36000]);
});
