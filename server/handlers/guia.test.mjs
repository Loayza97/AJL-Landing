import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { handleGuia } from './guia.mjs';
import { TOPE_REGISTROS } from '../rastreo/topes.mjs';

const t0 = new Date('2026-12-09T15:00:00Z');
const BASE = 'https://www.ajlnutricion.com/api/guia';
const PDF = 'https://drive.google.com/file/d/abc/view';

async function preparar() {
  const db = d1DePrueba();
  await db.prepare("INSERT INTO guias (id, titulo, promesa, enlace, activa, creado_en, actualizado_en) VALUES ('snacks', 'Snacks de cine', 'Una línea', ?1, 1, 'x', 'x')").bind(PDF).run();
  await db.prepare("INSERT INTO guias (id, titulo, promesa, enlace, activa, creado_en, actualizado_en) VALUES ('vieja', 'Vieja', '', ?1, 0, 'x', 'x')").bind(PDF).run();
  return { db, ahora: () => t0 };
}
const post = (cuerpo, cookie, url = BASE) => new Request(url, {
  method: 'POST', headers: { 'Content-Type': 'text/plain', ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(cuerpo),
});
const get = (q, cookie) => new Request(`${BASE}?${new URLSearchParams(q)}`, { headers: cookie ? { Cookie: cookie } : {} });
const base = { visita: 'v1234567', g: 'snacks', o: 'ig-reel-paneton-261207', oe: '2026-12-09T14:58:00Z' };
const paso = (p, valor, extra = {}) => post({ accion: 'paso', ...base, paso: p, valor, ...extra });
const cuerpo = async (r) => r.json();
const cookieDe = (r) => (r.headers.get('Set-Cookie') || '').split(';')[0];
const filas = async (db) => (await db.prepare('SELECT * FROM guia_registros ORDER BY id').all()).results;

async function completar(deps, extra = {}) {
  await handleGuia(paso('nombre', '  Ana   María ', extra), {}, deps);
  await handleGuia(paso('email', 'Ana@Correo.com', extra), {}, deps);
  return handleGuia(paso('whatsapp', '987 654 321', { codigo: '51', novedades: true, ...extra }), {}, deps);
}

test('guia: los pasos guardan una sola fila con el origen y el enlace sale recién al final', async () => {
  const deps = await preparar();
  const r1 = await cuerpo(await handleGuia(paso('nombre', 'Ana María'), {}, deps));
  assert.deepEqual(r1, { ok: true });
  let [f] = await filas(deps.db);
  assert.equal(f.estado, 'parcial');
  assert.equal(f.origen, 'ig-reel-paneton-261207');
  assert.equal(f.origen_en, '2026-12-09T14:58:00.000Z');
  assert.match(f.permiso_texto, /14 años/);
  const r2 = await cuerpo(await handleGuia(paso('email', ' Ana@Correo.COM '), {}, deps));
  assert.equal(r2.enlace, undefined);
  const r3 = await handleGuia(paso('whatsapp', '987654321', { codigo: '51', novedades: true }), {}, deps);
  assert.deepEqual(await cuerpo(r3), { ok: true, enlace: PDF, nombre: 'Ana' });
  assert.match(r3.headers.get('Set-Cookie'), /^ajl_guia=.+; Path=\/api\/guia; HttpOnly; Secure; SameSite=Lax/);
  [f] = await filas(deps.db);
  assert.equal(f.estado, 'completa');
  assert.equal(f.email, 'ana@correo.com');
  assert.equal(f.whatsapp, '+51987654321');
  assert.equal(f.acepta_novedades, 1);
  assert.match(f.permiso_texto, /WhatsApp y correo/);
  assert.equal((await filas(deps.db)).length, 1);
  // Reintentar un paso no duplica.
  await handleGuia(paso('nombre', 'Ana María'), {}, deps);
  assert.equal((await filas(deps.db)).length, 1);
});

test('guia: datos inválidos se rechazan; un número de Perú tiene 9 dígitos que empiezan en 9', async () => {
  const deps = await preparar();
  assert.equal((await handleGuia(paso('nombre', '123'), {}, deps)).status, 400);
  assert.equal((await handleGuia(paso('email', 'ana@'), {}, deps)).status, 409); // sin nombre todavía: empieza de nuevo
  await handleGuia(paso('nombre', 'Ana'), {}, deps);
  assert.equal((await handleGuia(paso('email', 'ana@'), {}, deps)).status, 400);
  await handleGuia(paso('email', 'ana@x.com'), {}, deps);
  for (const malo of ['87654321', '887654321', '98765432']) {
    assert.equal((await handleGuia(paso('whatsapp', malo, { codigo: '51' }), {}, deps)).status, 400, malo);
  }
  assert.equal((await handleGuia(paso('whatsapp', '+34612345678', { codigo: '' }), {}, deps)).status, 200);
});

test('guia: al cargar no sale el enlace; guía apagada o inexistente se anota como enlace roto', async () => {
  const deps = await preparar();
  const ok = await cuerpo(await handleGuia(get({ g: 'snacks', v: 'v1234567', o: 'ig-reel-a-261209' }), {}, deps));
  assert.deepEqual(ok, { ok: true, guia: { id: 'snacks', tipo: 'archivo', titulo: 'Snacks de cine', promesa: 'Una línea' }, reconocido: null, prueba: false });
  assert.ok(!JSON.stringify(ok).includes('drive.google'));
  for (const g of ['vieja', 'no-existe']) {
    const r = await cuerpo(await handleGuia(get({ g, v: 'v1234567', o: 'ig-reel-a-261209' }), {}, deps));
    assert.equal(r.guia, null);
  }
  const { results } = await deps.db.prepare('SELECT evento, guia_id FROM rastreo_eventos ORDER BY id').all();
  assert.deepEqual(results, [
    { evento: 'visita', guia_id: 'snacks' },
    { evento: 'guia_no_encontrada', guia_id: 'vieja' },
    { evento: 'guia_no_encontrada', guia_id: 'no-existe' },
  ]);
  assert.equal((await handleGuia(paso('nombre', 'Ana', { g: 'vieja' }), {}, deps)).status, 404);
});

test('guia: el aparato reconocido saluda con el primer nombre y suma una pasada con el origen nuevo', async () => {
  const deps = await preparar();
  const cookie = cookieDe(await completar(deps));
  const r = await cuerpo(await handleGuia(get({ g: 'snacks', v: 'v7654321', o: 'ig-reel-cena-261214' }, cookie), {}, deps));
  assert.deepEqual(r.reconocido, { nombre: 'Ana' });
  assert.ok(!JSON.stringify(r).includes('correo') && !JSON.stringify(r).includes('987'));
  const a = await cuerpo(await handleGuia(post({ accion: 'abrir', visita: 'v7654321', g: 'snacks', o: 'ig-reel-cena-261214', oe: '2026-12-09T14:59:00Z' }, cookie), {}, deps));
  assert.deepEqual(a, { ok: true, enlace: PDF, nombre: 'Ana' });
  const [f1, f2] = await filas(deps.db);
  assert.equal(f1.origen, 'ig-reel-paneton-261207');
  assert.equal(f2.origen, 'ig-reel-cena-261214');
  assert.equal(f2.reconocido, 1);
  assert.equal(f2.whatsapp, f1.whatsapp);
  // Cookie falsa: no reconoce. «¿No eres…?» borra la cookie.
  assert.equal((await cuerpo(await handleGuia(get({ g: 'snacks', v: 'v7654321' }, 'ajl_guia=falsafalsafalsafalsafalsa'), {}, deps))).reconocido, null);
  assert.equal((await handleGuia(post({ accion: 'abrir', visita: 'v9999999', g: 'snacks' }, 'ajl_guia=falsafalsafalsafalsafalsa'), {}, deps)).status, 409);
  assert.match((await handleGuia(post({ accion: 'salir' }), {}, deps)).headers.get('Set-Cookie'), /Max-Age=0/);
});

test('guia: el campo trampa lleno entrega el enlace y no guarda nada', async () => {
  const deps = await preparar();
  assert.deepEqual(await cuerpo(await handleGuia(paso('nombre', 'Ana', { trampa: 'x' }), {}, deps)), { ok: true });
  assert.deepEqual(await cuerpo(await handleGuia(paso('whatsapp', '987654321', { trampa: 'x' }), {}, deps)), { ok: true, enlace: PDF });
  assert.deepEqual(await filas(deps.db), []);
});

test('guia: fuera de producción todo queda como prueba', async () => {
  const deps = await preparar();
  await handleGuia(post({ accion: 'paso', ...base, paso: 'nombre', valor: 'Ana' }, null, 'https://rastreo-origen.ajl-landing.pages.dev/api/guia'), {}, deps);
  assert.equal((await filas(deps.db))[0].prueba, 1);
});

test('guia: con el tope de registros del día alcanzado responde sinCupo y no guarda', async () => {
  const deps = await preparar();
  await deps.db.prepare('INSERT INTO rastreo_dia (dia, registros) VALUES (?1, ?2)').bind('2026-12-09', TOPE_REGISTROS).run();
  const r = await handleGuia(paso('nombre', 'Ana'), {}, deps);
  assert.equal(r.status, 503);
  assert.equal((await cuerpo(r)).sinCupo, true);
  assert.deepEqual(await filas(deps.db), []);
});

test('guia: respuestas válidas se guardan, las inventadas no; pedir el taller queda anotado', async () => {
  const deps = await preparar();
  await completar(deps);
  await handleGuia(paso('respuestas', { interes: 'taller', cuando: 'inventado' }), {}, deps);
  let [f] = await filas(deps.db);
  assert.equal(f.respuestas, '{"interes":"taller"}');
  assert.equal(f.quiere_taller, 1);
  await handleGuia(post({ accion: 'taller', ...base }), {}, deps);
  await handleGuia(post({ accion: 'abierta', ...base }), {}, deps);
  const { results } = await deps.db.prepare("SELECT evento FROM rastreo_eventos WHERE evento IN ('taller', 'guia_abierta') ORDER BY id").all();
  assert.deepEqual(results.map((e) => e.evento), ['taller', 'guia_abierta']);
});

async function conLista(deps) {
  await deps.db.prepare("INSERT INTO guias (id, tipo, titulo, promesa, enlace, activa, creado_en, actualizado_en) VALUES ('clase', 'lista', 'Clase arma tu plan', 'Aprende a armar tu plan', '', 1, 'x', 'x')").run();
  return deps;
}

test('guia lista: al completar no hay enlace, responde lista y la fila queda completa', async () => {
  const deps = await conLista(await preparar());
  const ex = { g: 'clase' };
  await handleGuia(post({ accion: 'paso', ...base, ...ex, paso: 'nombre', valor: 'Ana' }), {}, deps);
  await handleGuia(post({ accion: 'paso', ...base, ...ex, paso: 'email', valor: 'ana@correo.com' }), {}, deps);
  const r = await cuerpo(await handleGuia(post({ accion: 'paso', ...base, ...ex, paso: 'whatsapp', valor: '987654321', codigo: '51' }), {}, deps));
  assert.deepEqual(r, { ok: true, enlace: null, lista: true, nombre: 'Ana' });
  const [f] = await filas(deps.db);
  assert.equal(f.guia_id, 'clase');
  assert.equal(f.estado, 'completa');
  const g = await cuerpo(await handleGuia(get({ g: 'clase', v: 'v1234567' }), {}, deps));
  assert.equal(g.guia.tipo, 'lista');
});

test('guia recursos: GET ?recursos=1 lista las activas sin enlace, las listas al final', async () => {
  const deps = await conLista(await preparar());
  const r = await cuerpo(await handleGuia(get({ recursos: '1' }), {}, deps));
  assert.deepEqual(r.recursos, [
    { id: 'snacks', tipo: 'archivo', titulo: 'Snacks de cine', promesa: 'Una línea' },
    { id: 'clase', tipo: 'lista', titulo: 'Clase arma tu plan', promesa: 'Aprende a armar tu plan' },
  ]);
  assert.ok(!JSON.stringify(r).includes('drive.google'));
});

test('guia taller: sin registro de esa visita no responde ok ni anota el evento (no hay error silencioso)', async () => {
  const deps = await preparar();
  const r = await handleGuia(post({ accion: 'taller', ...base }), {}, deps);
  assert.equal(r.status, 409);
  assert.equal((await cuerpo(r)).reiniciar, true);
  const ev = (await deps.db.prepare("SELECT * FROM rastreo_eventos WHERE evento = 'taller'").all()).results;
  assert.equal(ev.length, 0);
  await completar(deps);
  const r2 = await handleGuia(post({ accion: 'taller', ...base }), {}, deps);
  assert.equal(r2.status, 200);
  const [f] = await filas(deps.db);
  assert.equal(f.quiere_taller, 1);
});
