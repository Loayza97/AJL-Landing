import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from './d1-prueba.mjs';
import { revisarAgenda, REPETIR_MS, CLAVE } from './salud-agenda.mjs';
import { handleSaludAgenda } from '../handlers/reservas.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';
import * as repo from './repo.mjs';

const env = { AVISOS_RESPALDO: 'joaquin@x.pe, ale@x.pe', RESUMEN_TOKEN: 'tok' };
const t0 = new Date('2026-11-14T04:00:00Z');

function armar() {
  let ahora = t0;
  const correos = [];
  const deps = {
    db: d1DePrueba(), nutricionistas, ahora: () => ahora, esperar: async () => {},
    sendEmail: async (c) => { correos.push(c); return true; },
    google: { listarEventos: async () => [] },
    calendarioAvisos: true,
  };
  return { deps, correos, mover: (ms) => { ahora = new Date(ahora.getTime() + ms); } };
}
const falla = async () => { throw new Error('Google token 400: invalid_grant — Token has been expired or revoked.'); };
const bien = async () => {};

test('agenda bien: no avisa a nadie', async () => {
  const { deps, correos } = armar();
  assert.deepEqual(await revisarAgenda(deps, env, bien, { esperar: async () => {} }), { ok: true, volvio: false });
  assert.equal(correos.length, 0);
});

test('una falla suelta que se arregla al reintentar no avisa', async () => {
  const { deps, correos } = armar();
  let n = 0;
  const r = await revisarAgenda(deps, env, async () => { if (n++ === 0) throw new Error('blip'); }, { esperar: async () => {} });
  assert.equal(r.ok, true);
  assert.equal(n, 2);
  assert.equal(correos.length, 0);
});

test('caída: avisa una vez con el error y la pista; repite a las 3 h; avisa cuando vuelve', async () => {
  const { deps, correos, mover } = armar();
  const r = await revisarAgenda(deps, env, falla, { esperar: async () => {} });
  assert.equal(r.ok, false);
  assert.equal(correos.length, 1);
  assert.deepEqual(correos[0].to, ['joaquin@x.pe', 'ale@x.pe']);
  assert.equal(correos[0].subject, 'La agenda web está caída');
  assert.match(correos[0].html, /invalid_grant/);
  assert.match(correos[0].html, /google-oauth\.mjs/);

  // Cada 15 min, sin repetir el correo hasta las 3 h.
  for (let i = 0; i < 11; i++) { mover(15 * 60000); await revisarAgenda(deps, env, falla, { esperar: async () => {} }); }
  assert.equal(correos.length, 1);
  mover(REPETIR_MS - 11 * 15 * 60000);
  await revisarAgenda(deps, env, falla, { esperar: async () => {} });
  assert.equal(correos.length, 2);
  assert.match(correos[1].subject, /sigue caída/);

  mover(15 * 60000);
  assert.deepEqual(await revisarAgenda(deps, env, bien, { esperar: async () => {} }), { ok: true, volvio: true });
  assert.equal(correos.length, 3);
  assert.equal(correos[2].subject, 'La agenda web volvió');
  assert.match(correos[2].html, /3 h/);
  assert.equal(await repo.leerSync(deps.db, CLAVE), '');

  // Ya volvió: la siguiente revisión no manda nada.
  mover(15 * 60000);
  await revisarAgenda(deps, env, bien, { esperar: async () => {} });
  assert.equal(correos.length, 3);
});

test('si D1 tampoco responde, avisa igual', async () => {
  const { deps, correos } = armar();
  deps.db = { prepare: () => { throw new Error('D1 caído'); } };
  const r = await revisarAgenda(deps, env, falla, { esperar: async () => {} });
  assert.equal(r.ok, false);
  assert.equal(correos.length, 1);
});

test('endpoint: pide POST y el token; con Google caído responde 200 y avisa', async () => {
  const llamar = (deps, init) => handleSaludAgenda(new Request('https://x.test/api/reservas/salud-agenda', init), env, deps);
  const a = armar();
  assert.equal((await llamar(a.deps, { method: 'GET' })).status, 405);
  assert.equal((await llamar(a.deps, { method: 'POST' })).status, 401);
  assert.equal((await llamar(a.deps, { method: 'POST', headers: { Authorization: 'Bearer otro' } })).status, 401);
  const ok = await llamar(a.deps, { method: 'POST', headers: { Authorization: 'Bearer tok' } });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).ok, true);

  const b = armar();
  b.deps.google = { listarEventos: falla };
  const caida = await llamar(b.deps, { method: 'POST', headers: { Authorization: 'Bearer tok' } });
  assert.equal(caida.status, 200);
  const d = await caida.json();
  assert.equal(d.ok, false);
  assert.match(d.error, /invalid_grant/);
  assert.equal(b.correos.length, 1);
});

test('endpoint: configuración de disponibilidad vacía avisa que la agenda está caída', async () => {
  const llamar = (deps) => handleSaludAgenda(new Request('https://x.test/api/reservas/salud-agenda',
    { method: 'POST', headers: { Authorization: 'Bearer tok' } }), env, deps);
  const a = armar();
  await a.deps.db.prepare('DELETE FROM disp_ajustes').run();
  const d = await (await llamar(a.deps)).json();
  assert.equal(d.ok, false);
  assert.match(d.error, /configuración de disponibilidad vacía/);
  assert.equal(a.correos.length, 1);
  assert.equal(a.correos[0].subject, 'La agenda web está caída');
});

test('endpoint: falta el horario del consultorio de un día de la semana que viene: avisa aunque hoy esté bien', async () => {
  const llamar = (deps) => handleSaludAgenda(new Request('https://x.test/api/reservas/salud-agenda',
    { method: 'POST', headers: { Authorization: 'Bearer tok' } }), env, deps);
  const a = armar(); // viernes 13-nov-2026, 23:00 en Lima: el miércoles que viene es el 18
  await a.deps.db.prepare("DELETE FROM disp_semana WHERE alcance = 'consultorio' AND dia = 3").run();
  const d = await (await llamar(a.deps)).json();
  assert.equal(d.ok, false);
  assert.match(d.error, /falta el horario del consultorio para el 2026-11-18/);
});

// ─── Avisos de la pestaña «Disponibilidad»: el cron de cada 15 min los reintenta por aquí ───

const pedirSalud = (deps) => handleSaludAgenda(new Request('https://x.test/api/reservas/salud-agenda',
  { method: 'POST', headers: { Authorization: 'Bearer tok' } }), env, deps);
const filaPendiente = (db) => db.prepare(`INSERT INTO disp_dia (id, fecha, alcance, nutricionista_id, tramos, lote, creado_por, creado_en, google_pendiente)
  VALUES ('d1', '2026-11-20', 'nutri', 'nico', '[]', 'l1', 'romi@ejemplo.pe', 'x', 1)`).run();
function enSegundoPlano() {
  const tareas = [];
  const f = (p) => { tareas.push(p); };
  f.tareas = tareas;
  return f;
}

test('endpoint: después de revisar la agenda escribe en segundo plano los avisos pendientes', async () => {
  const a = armar();
  await filaPendiente(a.deps.db);
  const creados = [];
  a.deps.google.crearAviso = async (x) => { creados.push(x); return { id: x.id, existia: false }; };
  a.deps.enSegundoPlano = enSegundoPlano();
  const r = await pedirSalud(a.deps);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, volvio: false });
  assert.equal(a.deps.enSegundoPlano.tareas.length, 1);
  await Promise.all(a.deps.enSegundoPlano.tareas);
  assert.deepEqual(creados.map((x) => [x.fecha, x.titulo, x.cambioId]), [['2026-11-20', 'Nico no viene (panel)', 'd1']]);
  assert.equal((await a.deps.db.prepare("SELECT google_pendiente FROM disp_dia WHERE id = 'd1'").first()).google_pendiente, 0);
});

test('endpoint: si los avisos fallan, la revisión responde igual y su aviso sale antes', async () => {
  for (const caida of [false, true]) {
    // Sin avisos pendientes ni segundo plano: la respuesta de referencia.
    const ref = armar();
    if (caida) ref.deps.google = { listarEventos: falla };
    const esperado = await (await pedirSalud(ref.deps)).json();

    const a = armar();
    await filaPendiente(a.deps.db);
    const orden = [];
    const enviar = a.deps.sendEmail;
    a.deps.sendEmail = async (c) => { orden.push('correo'); return enviar(c); };
    a.deps.google = {
      listarEventos: caida ? falla : async () => [],
      crearAviso: async () => { orden.push('aviso'); throw new Error('Google events.insert (aviso) 500'); },
    };
    a.deps.enSegundoPlano = enSegundoPlano();
    const r = await pedirSalud(a.deps);
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), esperado);
    assert.equal(a.correos.length, ref.correos.length);
    await Promise.all(a.deps.enSegundoPlano.tareas); // no rechaza
    assert.deepEqual(orden, caida ? ['correo', 'aviso'] : ['aviso']);

    // Ni con D1 rota para los avisos.
    const b = armar();
    if (caida) b.deps.google = { listarEventos: falla };
    const real = b.deps.db.prepare.bind(b.deps.db);
    b.deps.db.prepare = (sql) => (sql.includes('FROM disp_dia WHERE google_pendiente')
      ? { bind: () => ({ all: async () => { throw new Error('D1 caído'); } }) } : real(sql));
    b.deps.enSegundoPlano = enSegundoPlano();
    const rb = await pedirSalud(b.deps);
    assert.equal(rb.status, 200);
    assert.deepEqual(await rb.json(), esperado);
    await Promise.all(b.deps.enSegundoPlano.tareas);
  }
});

test('endpoint sin permiso para escribir en el calendario: revisa la agenda y no toca los avisos', async () => {
  const a = armar();
  a.deps.calendarioAvisos = false;
  await filaPendiente(a.deps.db);
  const creados = [];
  a.deps.google.crearAviso = async (x) => { creados.push(x); return { id: x.id, existia: false }; };
  a.deps.enSegundoPlano = enSegundoPlano();
  assert.equal((await pedirSalud(a.deps)).status, 200);
  await Promise.all(a.deps.enSegundoPlano.tareas);
  assert.equal(a.deps.enSegundoPlano.tareas.length, 0);
  assert.equal(creados.length, 0);
  assert.equal((await a.deps.db.prepare("SELECT google_pendiente FROM disp_dia WHERE id = 'd1'").first()).google_pendiente, 1);
});
