// Ritmo de envío (26-dic-2026): 50 personas a la vez contra un Resend falso con el límite real (10 por segundo, ventanas
// de 1 s, 429 con retry-after) y, aparte, con el cupo diario agotado. Nada sale: el «Resend» es un fetch de mentira.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { crearSendEmail } from '../correo.mjs';
import { handleVideollamada } from '../handlers/videollamada.mjs';
import { procesarCorreos, venceEl, ENVIOS_POR_PASADA } from './correos.mjs';
import { procesarRecordatorios } from './videollamada.mjs';
import { pedido } from './pedido-de-prueba.mjs';

const t0 = new Date('2026-12-25T15:00:00Z');

// Un Resend de mentira con reloj propio: cada pedido toma 30 ms; esperar() adelanta el reloj.
function resendFalso({ porSegundo = 10, cupo = Infinity } = {}) {
  let ms = 0;
  const ventana = new Map();
  const claves = new Map();          // clave de idempotencia → cuerpo ya enviado
  const entregados = [];             // lo que de verdad «salió»
  let rechazos = 0;
  let caido = false;
  const fetch = async (_url, init) => {
    ms += 30;
    const seg = Math.floor(ms / 1000);
    const n = (ventana.get(seg) || 0) + 1;
    ventana.set(seg, n);
    const resp = (status, cuerpo, h = {}) => ({ ok: status < 300, status, text: async () => cuerpo, headers: new Map(Object.entries(h)) });
    if (caido) { rechazos++; return resp(429, '{"name":"rate_limit_exceeded"}', { 'retry-after': '1' }); }
    if (n > porSegundo) { rechazos++; return resp(429, '{"name":"rate_limit_exceeded"}', { 'retry-after': '1' }); }
    if (entregados.length >= cupo) { rechazos++; return resp(429, '{"name":"daily_quota_exceeded"}'); }
    const clave = init.headers['Idempotency-Key'];
    if (clave && claves.has(clave)) return resp(200, '{"id":"repetido"}');   // Resend no lo repite
    const c = JSON.parse(init.body);
    if (clave) claves.set(clave, init.body);
    entregados.push({ to: c.to, subject: c.subject, clave });
    return resp(200, '{"id":"x"}');
  };
  const esperar = async (t) => { ms += t; };
  return { fetch, esperar, entregados, get rechazos() { return rechazos; }, caer: (v) => { caido = v; } };
}

function mundo(r) {
  let reloj = t0;
  const sendEmail = crearSendEmail({ RESEND_API_KEY: 'x' }, r.fetch, r.esperar);
  const deps = { db: d1DePrueba(), ahora: () => reloj, sendEmail, dormir: r.esperar };
  const env = { CORREOS_RECURSOS: 'encendido', CORREOS_VIDEOLLAMADA: 'encendido', AVISO_VIDEOLLAMADA_PARA: 'equipo@ejemplo.com' };
  return { deps, env, ir: (d) => { reloj = d; } };
}
const post = (url, c) => new Request(url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(c) });
// Cada persona pide su plan y su entrega sale en el acto, como al terminar la calculadora.
async function registrar(m, i) {
  const p = await pedido(m.deps.db, { nombre: `Ana ${i}`, correo: `ana${i}@correo.com`, whatsapp: `+519${10000000 + i}`, iso: m.deps.ahora().toISOString() });
  await procesarCorreos(m.deps.db, m.env, m.deps, { capturaId: p.captura });
  return p;
}
const veces = (r, asunto) => {
  const k = new Map();
  for (const e of r.entregados.filter((x) => asunto.test(x.subject))) k.set(e.to, (k.get(e.to) || 0) + 1);
  return k;
};
const marcados = async (m, n) => (await m.deps.db.prepare("SELECT COUNT(*) AS c FROM recurso_correos WHERE numero = ?1 AND estado = 'enviado'").bind(n).first()).c;

test('50 terminan a la vez: el correo del plan llega a las 50, una sola vez cada una', async () => {
  const r = resendFalso();
  const m = mundo(r);
  for (let i = 0; i < 50; i++) await registrar(m, i);
  const k = veces(r, /ya está listo/);
  assert.equal(k.size, 50);
  assert.ok([...k.values()].every((v) => v === 1));
  assert.equal(await marcados(m, 0), 50);
});

test('serie diaria: 50 a la misma hora salen en 2 pasadas, a 10 por segundo como máximo, sin repetir ni perder', async () => {
  const r = resendFalso();
  const m = mundo(r);
  for (let i = 0; i < 50; i++) await registrar(m, i);
  const antes = r.entregados.length;
  const hora = new Date(venceEl(t0.toISOString(), 1));
  const pasadas = [];
  for (let k = 0; k < 4; k++) {
    m.ir(new Date(hora.getTime() + k * 15 * 60000));
    pasadas.push(await procesarCorreos(m.deps.db, m.env, m.deps));
  }
  assert.deepEqual(pasadas.map((p) => p.enviados), [ENVIOS_POR_PASADA, 50 - ENVIOS_POR_PASADA, 0, 0]);
  assert.equal(pasadas[0].pendientes, 50 - ENVIOS_POR_PASADA);
  const k = veces(r, /^«/);
  assert.equal(k.size, 50);
  assert.ok([...k.values()].every((v) => v === 1));
  assert.equal(r.entregados.length - antes, 50);
  assert.equal(await marcados(m, 1), 50);
});

test('serie diaria: si Resend rechaza por ritmo, nada queda marcado como enviado y sale en la pasada siguiente', async () => {
  const r = resendFalso();
  const m = mundo(r);
  for (let i = 0; i < 30; i++) await registrar(m, i);
  m.ir(new Date(venceEl(t0.toISOString(), 1)));
  r.caer(true);
  const p1 = await procesarCorreos(m.deps.db, m.env, m.deps);
  assert.equal(p1.enviados, 0);
  assert.equal(p1.fallos, 1, 'se frena al primer rechazo: no insiste con los demás');
  assert.equal(p1.frenado, true);
  assert.equal(await marcados(m, 1), 0);
  r.caer(false);
  for (let k = 1; k <= 3; k++) { m.ir(new Date(venceEl(t0.toISOString(), 1) + k * 15 * 60000)); await procesarCorreos(m.deps.db, m.env, m.deps); }
  const k = veces(r, /^«/);
  assert.equal(k.size, 30);
  assert.ok([...k.values()].every((v) => v === 1));
});

test('cupo diario agotado: se para en el primero, no reintenta, y sale cuando vuelve el cupo', async () => {
  const r = resendFalso({ cupo: 55 });     // 50 del plan + 5 del día 1
  const m = mundo(r);
  for (let i = 0; i < 50; i++) await registrar(m, i);
  m.ir(new Date(venceEl(t0.toISOString(), 1)));
  const p = await procesarCorreos(m.deps.db, m.env, m.deps);
  assert.equal(p.enviados, 5);
  assert.equal(p.fallos, 1);
  assert.equal(await marcados(m, 1), 5);
});

test('series terminadas no tapan a las nuevas (antes: LIMIT 50 sobre todas las abiertas)', async () => {
  const r = resendFalso({ porSegundo: 1000 });
  const m = mundo(r);
  for (let i = 0; i < 55; i++) await registrar(m, i);
  for (let d = 1; d <= 8; d++) for (let k = 0; k < 3; k++) {
    m.ir(new Date(venceEl(t0.toISOString(), d) + k * 15 * 60000));
    await procesarCorreos(m.deps.db, m.env, m.deps);
  }
  assert.equal(await marcados(m, 7), 55);
  // Una persona nueva, después de 55 series ya terminadas: su plan y su día 1 salen.
  m.ir(new Date(venceEl(t0.toISOString(), 9)));
  await registrar(m, 99);
  m.ir(new Date(m.deps.ahora().getTime() + 24 * 3600e3));
  await procesarCorreos(m.deps.db, m.env, m.deps);
  assert.equal(veces(r, /^«Mi trabajo/).get('ana99@correo.com'), 1);
});

test('confirmación de videollamada que no salió al agendar: la tarea de 15 min la manda una vez', async () => {
  const r = resendFalso();
  const m = mundo(r);
  const { enlace } = await registrar(m, 1);
  const origen = 'https://www.ajlnutricion.com';
  const dias = (await (await handleVideollamada(new Request(`${origen}/api/videollamada?e=${enlace}`), m.env, m.deps)).json()).dias;
  r.caer(true);
  await handleVideollamada(post(`${origen}/api/videollamada`, { accion: 'agendar', e: enlace, inicio: dias.flatMap((x) => x.horas)[0].inicio }), m.env, m.deps);
  r.caer(false);
  assert.equal(veces(r, /^Tu videollamada/).size, 0);
  m.ir(new Date(t0.getTime() + 5 * 60000));
  assert.equal((await procesarRecordatorios(m.deps.db, m.env, m.deps)).confirmaciones, 0, 'espera 10 min');
  m.ir(new Date(t0.getTime() + 15 * 60000));
  assert.equal((await procesarRecordatorios(m.deps.db, m.env, m.deps)).confirmaciones, 1);
  m.ir(new Date(t0.getTime() + 30 * 60000));
  assert.equal((await procesarRecordatorios(m.deps.db, m.env, m.deps)).confirmaciones, 0, 'nunca dos');
  assert.equal(veces(r, /^Tu videollamada/).get('ana1@correo.com'), 1);
});
