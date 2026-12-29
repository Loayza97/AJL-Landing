import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { esDemo, hostLocal } from './local.mjs';
import { handleDemo, depsDemo, envDemo, enlaceDe, PERSONAS } from './demo.mjs';
import { handleVideollamada } from '../handlers/videollamada.mjs';
import { FILAS, llave } from './vistas.mjs';

const pedir = (url, cuerpo) => new Request(url, cuerpo ? { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(cuerpo) } : undefined);

test('demo: solo con DEMO_LOCAL y en esta Mac o en el wifi; nunca en producción ni en la vista previa', () => {
  const on = { DEMO_LOCAL: 'encendido' };
  assert.equal(esDemo(on, pedir('http://127.0.0.1:8790/x')), true);
  assert.equal(esDemo(on, pedir('http://192.168.1.20:8790/x')), true);
  assert.equal(esDemo(on, pedir('https://www.ajlnutricion.com/x')), false);
  assert.equal(esDemo(on, pedir('https://recurso-prueba-2.ajl-landing.pages.dev/x')), false);
  assert.equal(esDemo({}, pedir('http://127.0.0.1:8790/x')), false);
  assert.equal(hostLocal('8.8.8.8'), false);
  assert.equal(hostLocal('172.32.0.1'), false);
});

test('demo apagado: 404 y las dependencias y la configuración quedan iguales', async () => {
  const db = d1DePrueba();
  const ctx = { env: { DB: db, CORREOS_RECURSOS: 'real' }, request: pedir('https://www.ajlnutricion.com/api/demo/reiniciar', {}) };
  const deps = { db, ahora: () => new Date(), sendEmail: async () => true };
  assert.equal(depsDemo(ctx, deps), deps);
  assert.equal(envDemo(ctx), ctx.env);
  assert.equal((await handleDemo(ctx.request, ctx.env, depsDemo(ctx, deps))).status, 404);
});

test('demo encendido: siembra a las personas de ejemplo y cada correo de la checklist aparece en la bandeja (sin enviar nada)', async () => {
  const db = d1DePrueba();
  const enviados = [];
  const llamar = async (ruta, cuerpo) => {
    const ctx = { env: { DB: db, DEMO_LOCAL: 'encendido', CORREOS_RECURSOS: 'real' }, request: pedir(`http://127.0.0.1:8790/api/demo/${ruta}`, cuerpo) };
    const deps = depsDemo(ctx, { db, ahora: () => new Date(), sendEmail: async (c) => { enviados.push(c); return true; }, calendario: null });
    return handleDemo(ctx.request, envDemo(ctx), deps);
  };
  const r = await (await llamar('reiniciar', {})).json();
  assert.equal(r.ok, true);
  assert.ok(r.hechos.every((h) => !/no se pudo/.test(h)), r.hechos.join(' | '));
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM leads').first()).n, PERSONAS.length);
  for (const correo of ['serie-0', 'serie-3', 'serie-7', 'falta-un-paso', 'reenvio', 'confirmacion', 'equipo', 'cambio', 'cancelacion', 'recordatorio']) {
    const p = await (await llamar('preparar', { correo })).json();
    assert.equal(p.ok, true, `correo ${correo}`);
    const ver = await (await llamar(`correos?ver=${correo}`)).text();
    assert.match(ver, /Correo simulado/, correo);
    assert.match(ver, /http:\/\/127\.0\.0\.1:8790\//, `los enlaces de ${correo} abren el demo`);
    // F78/F79: la franja del demo deja aire arriba (22 px) para no quedar pegada al borde redondeado del celular.
    assert.match(ver, /id="demo-correo" style="[^"]*padding:22px 22px 14px/, correo);
    if (correo === 'confirmacion') assert.match(ver, /href="http:\/\/127\.0\.0\.1:8790\/reservar\/\?correo=vl-confirmacion"/, 'F73: enlace a los planes');
  }
  assert.equal(enviados.length, 0, 'nada pasó por el envío real');
  const a = await (await llamar('preparar', { persona: 'fio', estado: 'agendada' })).json();
  assert.equal(a.ok, true);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM videollamadas WHERE estado = 'agendada'").first()).n, 1);
});

test('checklist: llaves únicas, códigos nuevos desde F80 y cada fila con lo que tocar o mirar', () => {
  const llaves = FILAS.map(llave);
  assert.equal(new Set(llaves).size, llaves.length);
  for (const f of FILAS) {
    assert.match(f.cod, /^F\d+$/);
    assert.ok(f.url && f.ve && f.llega && f.cond, f.cod);
  }
  for (const viejo of ['F18', 'F19', 'F20', 'F28', 'F38', 'F40', 'F41', 'F48', 'F49', 'F50', 'F51', 'F52', 'F53', 'F54', 'F55']) {
    assert.ok(!FILAS.some((f) => f.cod === viejo), `${viejo} está retirado`);
  }
});

test('notas del checklist (28-dic-2026): se guardan en la Mac, se combinan sin pisar y reiniciar no las borra', async () => {
  const db = d1DePrueba();
  const llamar = async (ruta, cuerpo) => {
    const ctx = { env: { DB: db, DEMO_LOCAL: 'encendido' }, request: pedir(`http://192.168.1.7:8790/api/demo/${ruta}`, cuerpo) };
    return (await handleDemo(ctx.request, envDemo(ctx), depsDemo(ctx, { db, ahora: () => new Date(), sendEmail: async () => true, calendario: null }))).json();
  };
  let r = await llamar('notas', { accion: 'combinar', notas: { F4: { v: 'mal', n: 'pegado' }, F7: { v: 'bien' }, F8: {} } });
  assert.deepEqual(r.conflictos, []);
  assert.deepEqual(Object.keys(r.notas).sort(), ['F4', 'F7']);
  // Otro navegador trae la misma (no cuenta) y una distinta para F4: se conservan las dos.
  r = await llamar('notas', { accion: 'combinar', notas: { F7: { v: 'bien' }, F4: { v: 'bien', n: 'ya está' }, F9: { v: 'bien' } } });
  assert.deepEqual(r.conflictos, ['F4']);
  assert.deepEqual(r.notas.F4, { v: 'mal', n: 'pegado', otras: [{ v: 'bien', n: 'ya está' }] });
  assert.equal((await llamar('notas', { accion: 'guardar', marca: 'F9', nota: { v: 'mal', n: 'otra' } })).ok, true);
  await llamar('reiniciar', {});
  const g = (await llamar('notas')).notas;
  assert.deepEqual(g.F9, { v: 'mal', n: 'otra' });
  assert.equal(g.F4.otras.length, 1);
  // Tampoco borra la configuración de horarios que siembran las migraciones (sin ella /reservar/ no daba horas).
  assert.ok((await db.prepare('SELECT COUNT(*) AS n FROM disp_ajustes').first()).n > 0);
  // Con el demo apagado (producción, vista previa) no existe.
  const fuera = pedir('https://www.ajlnutricion.com/api/demo/notas');
  assert.equal((await handleDemo(fuera, {}, depsDemo({ env: {}, request: fuera }, { db }))).status, 404);
});

test('F81-desde-calendario: «Llevarme ahí» deja el botón a la vista; F4, F21–F23, F84 y F81 vuelven a quedar por revisar', () => {
  const f = FILAS.find((x) => llave(x) === 'F81-desde-calendario');
  assert.deepEqual(f.pasos, [['toca', 'Prefiero ver los planes y sus precios']]);
  const rehechas = FILAS.filter((x) => x.rehecho).map(llave).sort();
  assert.deepEqual(rehechas, ['F21', 'F22', 'F23', 'F4', 'F81-desde-calendario', 'F84']);
});

test('demo: reiniciar dos veces una base ya sembrada, con las llaves foráneas activas; las notas siguen', async () => {
  const db = d1DePrueba();
  assert.equal((await db.prepare('PRAGMA foreign_keys').first()).foreign_keys, 1);
  const llamar = async (ruta, cuerpo) => {
    const ctx = { env: { DB: db, DEMO_LOCAL: 'encendido' }, request: pedir(`http://127.0.0.1:8790/api/demo/${ruta}`, cuerpo) };
    return (await handleDemo(ctx.request, envDemo(ctx), depsDemo(ctx, { db, ahora: () => new Date(), sendEmail: async () => true, calendario: null }))).json();
  };
  const n = async (desde) => (await db.prepare(`SELECT COUNT(*) AS n FROM ${desde}`).first()).n;
  const recursos = await n('recursos');
  await llamar('reiniciar', {});
  await llamar('notas', { accion: 'guardar', marca: 'F4', nota: { v: 'mal', n: 'queda' } });
  // Con hijas de todo: la clase, una videollamada, un correo de la serie y un reenvío.
  await llamar('preparar', { correo: 'serie-1' });
  await llamar('preparar', { correo: 'reenvio' });
  await llamar('preparar', { persona: 'fio', estado: 'agendada' });
  for (const vuelta of [1, 2]) {
    const r = await llamar('reiniciar', {});
    assert.ok(r.ok && r.hechos.every((h) => !/no se pudo/.test(h)), `vuelta ${vuelta}: ${r.hechos?.join(' | ')}`);
    assert.equal(await n('leads'), PERSONAS.length);
    assert.equal(await n('recursos'), recursos);
    assert.equal((await llamar('notas')).notas.F4.n, 'queda');
  }
});

test('demo: «datos ya usados» avisa que ya hay una videollamada, y preparar otra fila lo deshace', async () => {
  const db = d1DePrueba();
  const llamar = async (ruta, cuerpo) => {
    const ctx = { env: { DB: db, DEMO_LOCAL: 'encendido' }, request: pedir(`http://127.0.0.1:8790/api/demo/${ruta}`, cuerpo) };
    return (await handleDemo(ctx.request, envDemo(ctx), depsDemo(ctx, { db, ahora: () => new Date(), sendEmail: async () => true, calendario: null }))).json();
  };
  const agendar = async () => {
    const ctx = { env: { DB: db, DEMO_LOCAL: 'encendido' }, request: pedir('http://127.0.0.1:8790/api/videollamada') };
    const deps = depsDemo(ctx, { db, ahora: () => new Date(), sendEmail: async () => true, calendario: null });
    const url = 'http://127.0.0.1:8790/api/videollamada';
    const g = await (await handleVideollamada(new Request(`${url}?e=${enlaceDe('caro')}`), envDemo(ctx), deps)).json();
    return (await handleVideollamada(pedir(url, { accion: 'agendar', e: enlaceDe('caro'), inicio: g.dias[1].horas[0].inicio }), envDemo(ctx), deps)).json();
  };
  await llamar('reiniciar', {});
  await llamar('preparar', { persona: 'caro', estado: 'datos-usados' });
  assert.equal((await agendar()).yaAgendada, true);
  await llamar('preparar', { persona: 'caro', estado: 'libre' });
  assert.equal((await agendar()).ok, true);
});
