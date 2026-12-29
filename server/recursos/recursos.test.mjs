import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { handlePlanDosDias } from '../handlers/plan-dos-dias.mjs';
import { handleBaja } from '../handlers/baja.mjs';
import { handleRecursosTareas } from '../handlers/recursos-tareas.mjs';
import { procesarCorreos, armarCorreo, enlaceBaja, cabecerasDeBaja, modoCorreos, venceEl } from './correos.mjs';
import { aceptar, novedadesPermitidas } from './leads.mjs';
import CORREOS from './plantillas-plan-2-dias.mjs';
import { dispararRecursos, tareaDe } from '../../workers/resumen-cron/index.js';

const t0 = new Date('2026-12-25T15:00:00Z');
const DIA = 24 * 60 * 60 * 1000;
const en = (dias, h = 0) => new Date(t0.getTime() + dias * DIA + h * 3600 * 1000);

function mundo(env = {}) {
  let reloj = t0;
  const enviados = [];
  const simulados = [];
  const deps = {
    db: d1DePrueba(), ahora: () => reloj,
    sendEmail: async (c) => { enviados.push(c); return true; },
    simulador: (c) => simulados.push(c),
  };
  return { deps, env, enviados, simulados, ir: (d) => { reloj = d; } };
}
const post = (url, c) => new Request(url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(c) });
const p2 = async (m, c) => (await handlePlanDosDias(post('https://www.ajlnutricion.com/api/plan-2-dias', c), m.env, m.deps)).json();

async function registrar(m, { email = 'ana@correo.com', nacimiento = '1991-05-10', whatsapp = '987654321', peso = '75' } = {}) {
  const base = { visita: 'v1234567', o: 'ig-story-plan-261224' };
  const { clave } = await p2(m, { accion: 'paso', ...base, paso: 'email', nombre: 'Ana María', consentimiento: true, valor: email });
  await p2(m, { accion: 'paso', ...base, clave, paso: 'whatsapp', valor: whatsapp, codigo: 'PE' });
  await p2(m, { accion: 'paso', ...base, clave, paso: 'reto', valor: 'calle' });
  return p2(m, { accion: 'calcular', clave, sexo: 'mujer', peso, talla: '160', nacimiento, actividad: 'sentado' });
}
const tarea = (m) => procesarCorreos(m.deps.db, m.env, m.deps);

test('plantillas: 8 correos, cada uno con su enlace y su baja; el «Quiero mi plan» del 7 abre la precalificación', () => {
  assert.equal(CORREOS.length, 8);
  for (const c of CORREOS) {
    assert.match(c.html, /mis-2-dias\/\{\{enlace\}\}/);
    assert.match(c.html, /\{\{baja\}\}/);
  }
  assert.ok(CORREOS.every((c) => !c.retenido));
  // Firma: nombre y, debajo, cargo, en los 8.
  for (const c of CORREOS) {
    const nombre = c.n === 0 ? 'Alejandro Loayza' : 'Alejandro';
    assert.ok(c.html.includes(`>${nombre}<br><span style="font-weight:400;">Nutricionista y fundador de AJL Nutrición</span></p>`), `firma del correo ${c.n}`);
    assert.doesNotMatch(c.html, /y el equipo de AJL Nutrición/);
  }
  assert.match(CORREOS.find((c) => c.n === 7).html, /<a href="https:\/\/www\.ajlnutricion\.com\/quiero-mi-plan\/\?e=\{\{enlace\}\}&amp;desde=correo-7"[^>]*>Quiero mi plan<\/a>/);
});

test('armar: nombre escapado, enlace y baja puestos, sin marcadores sueltos, con List-Unsubscribe', () => {
  const c = armarCorreo(0, { nombre: 'Ana <b>', enlace: 'abcDEF123456789012', bajaToken: 'tokTOK1234567890abc' });
  assert.equal(c.asunto, 'Ana, tu plan ya está listo');
  assert.match(c.html, /mis-2-dias\/abcDEF123456789012/);
  assert.match(c.html, /\/baja\/\?t=tokTOK1234567890abc/);
  assert.doesNotMatch(c.html, /\{\{|<b>/);
  assert.equal(c.headers['List-Unsubscribe'], '<https://www.ajlnutricion.com/api/baja?t=tokTOK1234567890abc>');
});

test('interruptor: sin definir, apagado y sin tocar nada', async () => {
  assert.equal(modoCorreos({}), 'apagado');
  assert.equal(modoCorreos({ CORREOS_RECURSOS: 'si' }), 'apagado');
  const m = mundo();
  await registrar(m);
  m.ir(en(10));
  assert.equal((await tarea(m)).modo, 'apagado');
  assert.equal(m.enviados.length + m.simulados.length, 0);
  assert.equal((await m.deps.db.prepare('SELECT COUNT(*) AS n FROM recurso_correos').first()).n, 0);
});

test('encendido: el 0 al terminar la calculadora; uno por día después; nunca dos veces; los ocho y nada más', async () => {
  const m = mundo({ CORREOS_RECURSOS: 'encendido' });
  await registrar(m);
  assert.equal(m.enviados.length, 1);
  assert.equal(m.enviados[0].from, 'Equipo AJL Nutrición <equipo@ajlnutricion.com>');
  assert.equal(m.enviados[0].replyTo, 'equipo@ajlnutricion.com');
  assert.equal(m.enviados[0].idempotencyKey.endsWith('-0'), true);
  await tarea(m); await tarea(m);
  assert.equal(m.enviados.length, 1, 'el mismo día no sale nada más');
  m.ir(new Date('2026-12-26T11:59:00Z')); await tarea(m);
  assert.equal(m.enviados.length, 1, 'antes de las 7:00 de Lima del día siguiente, nada');
  m.ir(new Date('2026-12-26T12:00:00Z')); await tarea(m);
  assert.equal(m.enviados.length, 2, 'a las 7:00 de Lima sale el 1');
  for (let d = 1; d <= 9; d++) { m.ir(en(d)); await tarea(m); await tarea(m); }
  assert.deepEqual(m.enviados.map((c) => c.idempotencyKey.split('-').pop()), ['0', '1', '2', '3', '4', '5', '6', '7']);
  assert.match(m.enviados[3].subject, /dieta/);
  const n = await m.deps.db.prepare("SELECT COUNT(*) AS n, COUNT(DISTINCT numero) AS d FROM recurso_correos WHERE modo = 'real'").first();
  assert.deepEqual([n.n, n.d], [8, 8]);
});

test('si Resend falla, se reintenta en la próxima pasada (con la misma clave)', async () => {
  const m = mundo({ CORREOS_RECURSOS: 'encendido' });
  let falla = true;
  m.deps.sendEmail = async (c) => { m.enviados.push(c); return !falla; };
  await registrar(m);
  assert.equal((await m.deps.db.prepare('SELECT COUNT(*) AS n FROM recurso_correos').first()).n, 0);
  falla = false;
  await tarea(m);
  assert.equal(m.enviados.length, 2);
  assert.equal(m.enviados[0].idempotencyKey, m.enviados[1].idempotencyKey);
  assert.equal((await m.deps.db.prepare("SELECT estado FROM recurso_correos").first()).estado, 'enviado');
});

test('simulado: arma los correos sin llamar a Resend, y no cuenta como enviado de verdad', async () => {
  const m = mundo({ CORREOS_RECURSOS: 'simulado' });
  await registrar(m);
  for (let d = 1; d <= 8; d++) { m.ir(en(d)); await tarea(m); }
  assert.equal(m.enviados.length, 0);
  assert.deepEqual(m.simulados.map((c) => c.n), [0, 1, 2, 3, 4, 5, 6, 7]);
  m.env.CORREOS_RECURSOS = 'encendido';
  await tarea(m);
  assert.equal(m.enviados.length, 1, 'al encender, empieza por el 0 de verdad');
});

test('menor de 18: ningún correo, ni el 0', async () => {
  const m = mundo({ CORREOS_RECURSOS: 'encendido' });
  const r = await registrar(m, { nacimiento: '2010-02-01' });
  assert.equal(r.menor, true);
  m.ir(en(3)); await tarea(m);
  assert.equal(m.enviados.length, 0);
});

test('baja: el GET no da de baja; el POST sí, y frena la secuencia', async () => {
  const m = mundo({ CORREOS_RECURSOS: 'encendido' });
  await registrar(m);
  // La dirección es la de la cabecera, tal cual: es a la que Gmail le hace el POST.
  const url = m.enviados[0].headers['List-Unsubscribe'].slice(1, -1);
  assert.equal(new URL(url).pathname, '/api/baja');
  assert.deepEqual(await (await handleBaja(new Request(url), {}, m.deps)).json(), { ok: true, yaDeBaja: false });
  assert.equal((await (await handleBaja(new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' }), {}, m.deps)).json()).ok, true);
  assert.equal((await (await handleBaja(new Request(url), {}, m.deps)).json()).yaDeBaja, true);
  m.ir(en(2)); await tarea(m);
  assert.equal(m.enviados.length, 1);
  assert.equal((await m.deps.db.prepare('SELECT detenida_por FROM recurso_secuencias').first()).detenida_por, 'baja');
  assert.equal((await handleBaja(new Request('https://www.ajlnutricion.com/api/baja?t=noexiste1234567890'), {}, m.deps)).status, 404);
});

test('comprar no detiene los correos (25-dic-2026)', async () => {
  const m = mundo({ CORREOS_RECURSOS: 'encendido' });
  await registrar(m);
  const db = m.deps.db;
  await db.prepare("INSERT INTO clientes (id, nombre, whatsapp, email, creado_en) VALUES ('c1', 'Ana', '+51 987 654 321', 'ana@correo.com', ?1)").bind(en(1).toISOString()).run();
  const cols = (await db.prepare("SELECT name, \"notnull\" AS nn, dflt_value AS d FROM pragma_table_info('reservas')").all()).results;
  const valores = { id: 'r1', token: 't1', cliente_id: 'c1', producto: 'constancia', duracion_meses: 1, monto_centimos: 44000, peso_tope: 0,
    nutricionista_id: 'n1', inicio_utc: en(5).toISOString(), fecha_lima: '2026-12-30', modalidad: 'video', estado: 'confirmada', creado_en: en(1).toISOString() };
  const usar = cols.filter((c) => c.name in valores || (c.nn && c.d == null));
  await db.prepare(`INSERT INTO reservas (${usar.map((c) => c.name).join(',')}) VALUES (${usar.map((_, i) => `?${i + 1}`).join(',')})`)
    .bind(...usar.map((c) => valores[c.name] ?? '')).run();
  m.ir(en(3)); await tarea(m);
  assert.equal(m.enviados.length, 2, 'compró y le sigue llegando el siguiente');
  assert.equal((await db.prepare('SELECT detenida_por FROM recurso_secuencias').first()).detenida_por, null);
});

test('hora de envío: 7:00 de Lima del día n; con null, misma hora; el 0 al instante', () => {
  const iso = '2026-12-25T07:00:00Z'; // 2:00 a. m. en Lima
  assert.equal(new Date(venceEl(iso, 1, null)).toISOString(), '2026-12-26T07:00:00.000Z');
  assert.equal(new Date(venceEl(iso, 1)).toISOString(), '2026-12-26T12:00:00.000Z');
  assert.equal(new Date(venceEl(iso, 1, 9)).toISOString(), '2026-12-26T14:00:00.000Z');
  assert.equal(venceEl(iso, 0, 9), Date.parse(iso));
});

test('tareas: piden el token; el Worker solo las dispara si RECURSOS_URL existe', async () => {
  const m = mundo({ RESUMEN_TOKEN: 'tok' });
  const req = (auth, tarea) => new Request('https://w/api/recursos/tareas', { method: 'POST', headers: { Authorization: auth }, body: JSON.stringify({ tarea }) });
  assert.equal((await handleRecursosTareas(req('Bearer no', 'correos'), m.env, m.deps)).status, 401);
  assert.equal((await (await handleRecursosTareas(req('Bearer tok', 'correos'), m.env, m.deps)).json()).modo, 'apagado');
  assert.equal((await (await handleRecursosTareas(req('Bearer tok', 'borrado'), m.env, m.deps)).json()).borrado, 'ensayo');
  assert.equal(await dispararRecursos('correos', { RESUMEN_TOKEN: 'tok' }, async () => { throw new Error('no debía llamar'); }), null);
  const pedidos = [];
  const f = async (url, init) => { pedidos.push([url, init?.body]); return new Response('{}', { status: 200 }); };
  await tareaDe('*/15 * * * *', { SALUD_URL: 'https://w/s', REVISION_URL: 'https://w/r', RECURSOS_URL: 'https://w/rec', RESUMEN_TOKEN: 'tok' }, f);
  assert.ok(pedidos.some(([u, b]) => u === 'https://w/rec' && JSON.parse(b).tarea === 'correos'));
  pedidos.length = 0;
  await tareaDe('0 13 * * *', { RESUMEN_URL: 'https://w/a', BARRIDO_URL: 'https://w/b', RECURSOS_URL: 'https://w/rec', RESUMEN_TOKEN: 'tok' }, f);
  assert.ok(pedidos.some(([u, b]) => u === 'https://w/rec' && JSON.parse(b).tarea === 'borrado'));
});

// ─── Pedido repetido (25-dic-2026): una sola serie por persona ───
const series = async (m) => (await m.deps.db.prepare('SELECT COUNT(*) AS n FROM recurso_secuencias').first()).n;

// Desde el 29-dic-2026 cada pedido recibe además su propio correo con el enlace (el 0); la serie sigue siendo una.
test('pide dos veces con el mismo correo: ve sus 2 días nuevos, le llega su enlace y la serie no se repite ni se reinicia', async () => {
  const m = mundo({ CORREOS_RECURSOS: 'encendido' });
  const a = await registrar(m);
  m.ir(en(2)); await tarea(m); // ya le llegó el 1
  const b = await registrar(m, { email: '  ANA@correo.com ', peso: '90' });
  assert.equal(b.ok, true);
  assert.notEqual(b.enlace, a.enlace, 'sus 2 días nuevos, con los datos nuevos');
  assert.equal(await series(m), 1);
  assert.deepEqual(m.enviados.map((c) => c.idempotencyKey.split('-').pop()), ['0', '1', '0'], 'el enlace nuevo, y la serie no empieza de nuevo');
  m.ir(en(3, 1)); await tarea(m);
  assert.deepEqual(m.enviados.map((c) => c.idempotencyKey.split('-').pop()), ['0', '1', '0', '2'], 'sigue la serie de antes');
});

test('mismo WhatsApp con otro correo: misma persona; otro correo y otro WhatsApp: otra serie', async () => {
  const m = mundo({ CORREOS_RECURSOS: 'encendido' });
  await registrar(m);
  await registrar(m, { email: 'otra@correo.com', whatsapp: '987 654 321' });
  assert.equal(await series(m), 1);
  await registrar(m, { email: 'luis@correo.com', whatsapp: '912345678' });
  assert.equal(await series(m), 2);
  assert.deepEqual(m.enviados.map((c) => c.to), ['ana@correo.com', 'otra@correo.com', 'luis@correo.com'], 'cada pedido, su enlace a su correo');
});

test('quien escribe un correo ajeno no ve nada de la otra persona; al buzón le llega solo el plan recién pedido', async () => {
  const m = mundo({ CORREOS_RECURSOS: 'encendido' });
  const ana = await registrar(m);
  const otro = await registrar(m, { whatsapp: '955555555', peso: '60' });
  const texto = JSON.stringify(otro);
  assert.ok(!texto.includes(ana.enlace), 'no ve el enlace de la otra persona');
  assert.deepEqual(m.enviados.map((c) => c.to), ['ana@correo.com', 'ana@correo.com']);
  assert.match(m.enviados[1].html, new RegExp(`/mis-2-dias/${otro.enlace}`));
  assert.ok(!m.enviados[1].html.includes(ana.enlace));
});

test('dos pedidos a la vez con el mismo correo abren una sola serie, y cada uno recibe su enlace', async () => {
  const m = mundo({ CORREOS_RECURSOS: 'encendido' });
  const [x, y] = await Promise.all([registrar(m), registrar(m)]);
  assert.ok(x.ok && y.ok);
  assert.equal(await series(m), 1);
  assert.deepEqual(m.enviados.map((c) => c.idempotencyKey.split('-').pop()), ['0', '0']);
});

// ─── Las dos bajas (29-dic-2026) ───
const baja = async (m, i, de, method = 'POST') => {
  const { baja_token: t } = await m.deps.db.prepare('SELECT baja_token FROM leads WHERE id = ?1').bind(i).first();
  return (await handleBaja(new Request(enlaceBaja(t, 'https://x/api', de), { method }), {}, m.deps)).json();
};
const novedades = (m, captura) => aceptar(m.deps.db, captura, 'novedades', { version: 'v', texto: 't', iso: m.deps.ahora().toISOString() });
const vigentes = async (m) => (await m.deps.db.prepare('SELECT tipo FROM lead_permisos WHERE revocado_en IS NULL ORDER BY id').all()).results.map((r) => r.tipo);

test('la baja manda: alcanza a la serie de otra ficha con su mismo WhatsApp, y no se abre otra', async () => {
  const m = mundo({ CORREOS_RECURSOS: 'encendido' });
  await registrar(m);
  // Una serie en otra ficha, de antes de saberse que comparten el número.
  await registrar(m, { email: 'otra@correo.com', whatsapp: '911111111' });
  assert.equal(await series(m), 2);
  await m.deps.db.prepare('UPDATE capturas SET whatsapp_id = (SELECT whatsapp_id FROM capturas WHERE id = 1) WHERE id = 2').run();
  await baja(m, 1);
  m.enviados.length = 0;
  m.ir(en(2)); await tarea(m);
  assert.equal(m.enviados.length, 0);
  const det = (await m.deps.db.prepare('SELECT detenida_por FROM recurso_secuencias ORDER BY id').all()).results.map((r) => r.detenida_por);
  assert.deepEqual(det, ['baja', 'baja']);
});

test('de baja y vuelve a pedir: le llega el enlace nuevo y nada más; reenviar también funciona', async () => {
  const m = mundo({ CORREOS_RECURSOS: 'encendido' });
  await registrar(m);
  await baja(m, 1);
  m.ir(en(2));
  const b = await registrar(m, { peso: '80' });
  assert.equal(m.enviados.length, 2);
  assert.match(m.enviados[1].html, new RegExp(`/mis-2-dias/${b.enlace}`));
  await reenviar(m, 'ana@correo.com');
  assert.equal(m.enviados.length, 3);
  for (let d = 3; d <= 9; d++) { m.ir(en(d)); await tarea(m); }
  assert.equal(m.enviados.length, 3, 'la serie no vuelve con un pedido nuevo');
  assert.equal((await baja(m, 1, '', 'GET')).yaDeBaja, true, 'pedir de nuevo no levanta la baja');
});

const PROMESA = /Mañana te llega tu regalo/;
test('entrega: promete el regalo solo a quien lo tiene por delante', async () => {
  // Si se regenera la plantilla con otra frase, esto avisa: FRASE_REGALO (correos.mjs) tiene que seguirla.
  assert.equal(CORREOS[0].html.split('Mañana te llega tu regalo').length, 2);
  const d = { nombre: 'Ana', enlace: 'abcDEF123456789012', bajaToken: 'tok123456789012345' };
  const con = armarCorreo(0, d).html;
  const sin = armarCorreo(0, { ...d, regalo: false }).html;
  assert.ok(PROMESA.test(con) && !PROMESA.test(sin));
  assert.ok(con.startsWith(sin.slice(0, 2000)) && con.length - sin.length < 400, 'solo se va esa frase');

  const deBaja = mundo({ CORREOS_RECURSOS: 'encendido' });
  await registrar(deBaja);
  assert.match(deBaja.enviados[0].html, PROMESA, 'el primer pedido sí la lleva');
  await baja(deBaja, 1);
  await registrar(deBaja);
  assert.doesNotMatch(deBaja.enviados[1].html, PROMESA, 'de baja: no');

  for (const dias of [1, 8]) { // recibió el primero; recibió los 7
    const m = mundo({ CORREOS_RECURSOS: 'encendido' });
    await registrar(m);
    for (let i = 1; i <= dias; i++) { m.ir(en(i)); await tarea(m); }
    await registrar(m);
    assert.match(m.enviados.at(-1).subject, /ya está listo/);
    assert.doesNotMatch(m.enviados.at(-1).html, PROMESA, `día ${dias}`);
  }

  const otra = mundo({ CORREOS_RECURSOS: 'encendido' });
  await registrar(otra);
  await registrar(otra, { email: 'otra@correo.com' });
  assert.doesNotMatch(otra.enviados[1].html, PROMESA, 'la serie le escribe a su otro correo');
});

test('dos bajas: la de los recursos no corta las novedades, y la de novedades no corta la serie', async () => {
  const m = mundo({ CORREOS_RECURSOS: 'encendido' });
  await registrar(m);
  await novedades(m, 1);
  await baja(m, 1);
  assert.equal(await novedadesPermitidas(m.deps.db, 1), true);
  assert.equal((await baja(m, 1, 'novedades', 'GET')).yaDeBaja, false);

  const n = mundo({ CORREOS_RECURSOS: 'encendido' });
  await registrar(n);
  await novedades(n, 1);
  assert.equal((await baja(n, 1, 'novedades', 'GET')).yaDeBaja, false);
  assert.equal((await baja(n, 1, 'novedades')).yaDeBaja, true);
  assert.equal(await novedadesPermitidas(n.deps.db, 1), false);
  assert.deepEqual(await vigentes(n), ['uso_de_datos'], 'retira solo el permiso de las novedades');
  assert.equal((await baja(n, 1, '', 'GET')).yaDeBaja, false);
  n.ir(en(1)); await tarea(n);
  assert.equal(n.enviados.length, 2, 'la serie sigue');
});

test('baja con un toque desde el lector de correo: cada cabecera da de baja solo de lo suyo', async () => {
  const m = mundo();
  await registrar(m);
  const { baja_token: t } = await m.deps.db.prepare('SELECT baja_token FROM leads').first();
  const toque = (de) => handleBaja(new Request(cabecerasDeBaja(t, undefined, de)['List-Unsubscribe'].slice(1, -1),
    { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' }), {}, m.deps);
  assert.equal((await toque('novedades')).status, 200);
  assert.deepEqual([(await baja(m, 1, 'novedades', 'GET')).yaDeBaja, (await baja(m, 1, '', 'GET')).yaDeBaja], [true, false]);
  assert.equal((await toque('')).status, 200);
  assert.equal((await baja(m, 1, '', 'GET')).yaDeBaja, true);
  // También en el recordatorio de quien dejó la calculadora a medias.
  assert.match(armarCorreo(-1, { nombre: 'Ana', enlace: 'x', bajaToken: t }).headers['List-Unsubscribe'], /\/api\/baja\?t=/);
});

test('novedades: un permiso nuevo después de la baja vuelve a valer, y la segunda baja también', async () => {
  const m = mundo();
  await registrar(m);
  await registrar(m, { email: 'otra@correo.com' }); // otra ficha, con el mismo WhatsApp
  await novedades(m, 1);
  await baja(m, 1, 'novedades');
  m.ir(en(1)); await novedades(m, 1); await novedades(m, 2);
  assert.equal(await novedadesPermitidas(m.deps.db, 1), true);
  assert.equal((await baja(m, 1, 'novedades', 'GET')).yaDeBaja, false, 'la página vuelve a ofrecer el botón');
  m.ir(en(2)); await baja(m, 1, 'novedades');
  assert.equal(await novedadesPermitidas(m.deps.db, 1), false);
  assert.equal(await novedadesPermitidas(m.deps.db, 2), false, 'alcanza a la otra ficha: la fecha es la de la última baja');
});

test('baja: un alcance que no existe no da de baja de nada', async () => {
  const m = mundo();
  await registrar(m);
  for (const de of ['otra', 'constructor']) assert.equal((await baja(m, 1, de)).ok, false);
  assert.equal((await baja(m, 1, '', 'GET')).yaDeBaja, false);
});

// ─── Enlace perdido (25-dic-2026) ───
const reenviar = (m, email) => p2(m, { accion: 'reenviar', email });

test('reenviar el enlace: misma respuesta exista o no el correo; manda el enlace más reciente', async () => {
  const m = mundo({ CORREOS_RECURSOS: 'encendido' });
  await registrar(m);
  const b = await registrar(m, { peso: '80' });
  m.enviados.length = 0;
  const si = await reenviar(m, ' Ana@Correo.com ');
  const no = await reenviar(m, 'nadie@correo.com');
  assert.deepEqual(si, no, 'la pantalla no dice si el correo existe');
  assert.equal(m.enviados.length, 1);
  assert.equal(m.enviados[0].to, 'ana@correo.com');
  assert.match(m.enviados[0].html, new RegExp(`/mis-2-dias/${b.enlace}`));
  assert.equal((await reenviar(m, 'no-es-un-correo')).ok, false);
});

test('reenviar: tope de 3 correos con enlace por dirección en 24 h (la entrega cuenta), apagado no manda, y nunca a un menor', async () => {
  const m = mundo({ CORREOS_RECURSOS: 'encendido' });
  await registrar(m);
  m.enviados.length = 0;
  for (let i = 0; i < 5; i++) assert.equal((await reenviar(m, 'ana@correo.com')).ok, true);
  assert.equal(m.enviados.length, 2, 'la entrega y dos reenvíos');
  m.ir(en(1, 1));
  await reenviar(m, 'ana@correo.com');
  assert.equal(m.enviados.length, 3, 'al día siguiente, de nuevo');

  const apagado = mundo();
  await registrar(apagado);
  await reenviar(apagado, 'ana@correo.com');
  assert.equal(apagado.enviados.length + apagado.simulados.length, 0);

  const menor = mundo({ CORREOS_RECURSOS: 'encendido' });
  await registrar(menor, { nacimiento: '2012-03-01' });
  await reenviar(menor, 'ana@correo.com');
  assert.equal(menor.enviados.length, 0);
});

test('reenviar: varios a la vez no pasan el tope, y el que falla no lo gasta', async () => {
  const m = mundo({ CORREOS_RECURSOS: 'encendido' });
  await registrar(m);
  await Promise.all([1, 2, 3, 4, 5].map(() => reenviar(m, 'ana@correo.com')));
  assert.equal(m.enviados.length, 3);
  m.ir(en(1, 1));
  m.deps.sendEmail = async () => false;
  for (let i = 0; i < 4; i++) await reenviar(m, 'ana@correo.com');
  m.deps.sendEmail = async (c) => { m.enviados.push(c); return true; };
  await reenviar(m, 'ana@correo.com');
  assert.equal(m.enviados.length, 4);
});

// ─── Calculadora a medias: correo 0 alternativo (25-dic-2026) ───
async function aMedias(m, { email = 'ana@correo.com' } = {}) {
  const base = { visita: 'vmedias0001' };
  const { clave } = await p2(m, { accion: 'paso', ...base, paso: 'email', nombre: 'Ana', consentimiento: true, valor: email });
  return clave;
}
const horas = (n) => new Date(t0.getTime() + n * 3600000);

test('a medias: nada antes de 2 h; luego el alternativo una vez, y del 1 al 7 con botón para terminar', async () => {
  const m = mundo({ CORREOS_RECURSOS: 'encendido' });
  await aMedias(m);
  m.ir(horas(1.9)); await tarea(m);
  assert.equal(m.enviados.length, 0);
  m.ir(horas(2)); await tarea(m); await tarea(m);
  assert.equal(m.enviados.length, 1);
  assert.match(m.enviados[0].subject, /te falta un paso/);
  assert.match(m.enviados[0].html, /plan-2-dias\/\?r=/);
  assert.match(m.enviados[0].html, /baja\/\?t=/);
  assert.doesNotMatch(m.enviados[0].html, /~|\{\{/);
  for (let d = 1; d <= 9; d++) { m.ir(en(d)); await tarea(m); await tarea(m); }
  assert.equal(m.enviados.length, 8);
  for (const c of m.enviados) assert.doesNotMatch(c.html, /mis-2-dias\/|Ver mi plan|Todavía no abres|\{\{/);
  assert.match(m.enviados[1].html, /Aún te falta un paso para tener tu plan\./);
});

test('a medias: el botón retoma donde quedó; al terminar sale el 0 y la serie no se reinicia', async () => {
  const m = mundo({ CORREOS_RECURSOS: 'encendido' });
  await aMedias(m);
  m.ir(horas(2)); await tarea(m);
  m.ir(en(1)); await tarea(m);
  const r = /plan-2-dias\/\?r=([A-Za-z0-9_-]+)/.exec(m.enviados[0].html)[1];
  const vuelta = await p2(m, { accion: 'retomar', r });
  assert.deepEqual([vuelta.ok, vuelta.paso, vuelta.nombre, 'email' in vuelta], [true, 'whatsapp', 'Ana', false]);
  await p2(m, { accion: 'paso', visita: 'vmedias0001', clave: vuelta.clave, paso: 'whatsapp', valor: '987654321', codigo: 'PE' });
  await p2(m, { accion: 'paso', visita: 'vmedias0001', clave: vuelta.clave, paso: 'reto', valor: 'calle' });
  const plan = await p2(m, { accion: 'calcular', clave: vuelta.clave, sexo: 'mujer', peso: '75', talla: '160', nacimiento: '1991-05-10', actividad: 'sentado' });
  assert.equal(m.enviados.length, 3);
  assert.match(m.enviados[2].subject, /ya está listo/);
  m.ir(en(2)); await tarea(m);
  assert.equal(m.enviados.length, 4);
  assert.match(m.enviados[3].html, new RegExp(`mis-2-dias/${plan.enlace}`));
  assert.equal((await p2(m, { accion: 'retomar', r })).enlace, plan.enlace);
  assert.equal((await m.deps.db.prepare('SELECT COUNT(*) AS n FROM recurso_secuencias').first()).n, 1);
});

test('a medias: si vuelve en otra pestaña y termina, la serie pasa a la ficha nueva y recibe su 0', async () => {
  const m = mundo({ CORREOS_RECURSOS: 'encendido' });
  await aMedias(m);
  m.ir(horas(2)); await tarea(m);
  await registrar(m);
  assert.equal(m.enviados.length, 2);
  assert.match(m.enviados[1].subject, /ya está listo/);
  for (let d = 1; d <= 9; d++) { m.ir(en(d)); await tarea(m); }
  assert.equal(m.enviados.length, 9, 'alternativo, 0 y del 1 al 7, sin series dobles');
});

test('una menor que usa el correo de su madre: sin plan ni correos para ella, y la serie de la madre sigue', async () => {
  const m = mundo({ CORREOS_RECURSOS: 'encendido' });
  await registrar(m);
  const hija = await registrar(m, { nacimiento: '2010-02-01', whatsapp: '955555555' });
  assert.equal(hija.menor, true);
  assert.equal(m.enviados.length, 1);
  m.ir(en(1)); await tarea(m);
  assert.equal(m.enviados.length, 2);
  await reenviar(m, 'ana@correo.com');
  assert.match(m.enviados[2].html, /mis-2-dias\//, 'el reenvío es del plan de la madre');
});

test('a medias: si termina y su fecha dice menor, no sale nada', async () => {
  const m = mundo({ CORREOS_RECURSOS: 'encendido' });
  await aMedias(m);
  const r = await registrar(m, { nacimiento: '2010-02-01' });
  assert.equal(r.menor, true);
  for (let d = 1; d <= 3; d++) { m.ir(en(d)); await tarea(m); }
  assert.equal(m.enviados.length, 0);
});

// Si la fecha de nacimiento da menor, ni plan ni ningún correo posterior,
// aunque ya le hayan llegado el recordatorio y el primer ejemplo antes de terminar la calculadora.
test('menor que termina la calculadora después de recibir correos: se cortan todos los programados', async () => {
  const m = mundo({ CORREOS_RECURSOS: 'encendido' });
  const clave = await aMedias(m);
  m.ir(horas(2)); await tarea(m);
  m.ir(en(1, 7)); await tarea(m);
  const antes = m.enviados.map((c) => c.subject);
  assert.equal(antes.length, 2, 'el recordatorio (−1) y el ejemplo 1 ya salieron');
  const base = { visita: 'vmedias0001' };
  await p2(m, { accion: 'paso', ...base, clave, paso: 'whatsapp', valor: '987654321', codigo: 'PE' });
  await p2(m, { accion: 'paso', ...base, clave, paso: 'reto', valor: 'calle' });
  const r = await p2(m, { accion: 'calcular', clave, sexo: 'mujer', peso: '60', talla: '160', nacimiento: '2010-02-01', actividad: 'sentado' });
  assert.deepEqual([r.menor, r.enlace], [true, undefined], 'sin plan');
  for (let d = 1; d <= 10; d++) for (const h of [0, 7, 13]) { m.ir(en(d, h)); await tarea(m); }
  assert.equal(m.enviados.length, 2, 'ni el 0 ni del 2 al 7');
  const plan = await m.deps.db.prepare('SELECT COUNT(*) AS n FROM recurso_plan_dos_dias').first();
  assert.equal(plan.n, 0);
});

// Invitación a la clase en los correos 3, 5 y 7 (27-dic-2026): preparada y apagada.
test('clase en los correos 3, 5 y 7: apagada no aparece; encendida, solo en esos tres y con su enlace', async () => {
  const { armarCorreo, CLASE_EN_CORREOS, POSDATA_CLASE } = await import('./correos.mjs');
  assert.equal(CLASE_EN_CORREOS, false);
  const d = { nombre: 'Ana', enlace: 'abcDEF123456789012', bajaToken: 'tok123456789012345' };
  const marca = POSDATA_CLASE.slice(0, 30);
  for (let n = 1; n <= 7; n++) {
    assert.ok(!armarCorreo(n, d).html.includes(marca), `apagada: correo ${n}`);
    const h = armarCorreo(n, d, undefined, { clase: true }).html;
    assert.equal(h.includes(marca), [3, 5, 7].includes(n), `encendida: correo ${n}`);
    if ([3, 5, 7].includes(n)) assert.match(h, new RegExp(`quiero-mi-plan/\\?e=abcDEF123456789012&amp;desde=correo-${n}-clase`));
  }
});
