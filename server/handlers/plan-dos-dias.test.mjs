import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DIAS_MEMORIA, MEMORIA, leerMemoria, recordar, olvidar, memoriaDeLaPestana } from '../../src/scripts/memoria-plan.js';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { handlePlanDosDias } from './plan-dos-dias.mjs';
import { crearCaptura } from '../recursos/pedido-de-prueba.mjs';
import { darDeBaja } from '../recursos/leads.mjs';
import { borrarLead } from '../recursos/borrado.mjs';
import { TOPE_AVISOS_VISITANTE, TOPE_AVISOS_DIA, DIAS_TOPES } from '../rastreo/topes.mjs';
import { calcular, nivelDe, diasDelNivel, NIVELES, pesoCorregido, edadDe, VERSION_FORMULA, AVISO_YA_PIDIO } from '../../src/data/plan-dos-dias.js';
import menus, { VERSION_MENU } from '../../src/data/menus-dos-dias.js';

const t0 = new Date('2026-12-24T15:00:00Z');
const BASE = 'https://www.ajlnutricion.com/api/plan-2-dias';
const deps = () => ({ db: d1DePrueba(), ahora: () => t0 });
const post = (c) => new Request(BASE, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(c) });
const get = (q) => new Request(`${BASE}?${new URLSearchParams(q)}`);
const base = { visita: 'v1234567', o: 'ig-story-plan-261224', oe: '2026-12-24T14:58:00Z' };
const h = async (d, c) => (await handlePlanDosDias(post(c), {}, d)).json();

async function registrar(d, extra = {}) {
  const { clave } = await h(d, { accion: 'paso', ...base, paso: 'email', nombre: ' Ana  María ', consentimiento: true, valor: 'Ana@Correo.com', ...extra });
  await h(d, { accion: 'paso', ...base, clave, paso: 'whatsapp', valor: '987 654 321', codigo: 'PE' });
  const r = await h(d, { accion: 'paso', ...base, clave, paso: 'reto', valor: 'calle' });
  return { clave, r };
}
const MUJER = { sexo: 'mujer', peso: '75', talla: '160', nacimiento: '1991-05-10', actividad: 'sentado' };

test('cálculo: los tres ejemplos del documento de proteína caen en su nivel', () => {
  const a = calcular(MUJER, t0);
  assert.deepEqual([a.nivel, a.pesoAjustado, a.proteinaRef], [1400, 64, 96]);
  const b = calcular({ sexo: 'hombre', peso: 92, talla: 172, nacimiento: '1986-01-02', actividad: 'camino' }, t0);
  assert.deepEqual([b.nivel, b.pesoAjustado], [1800, 83]);
  assert.equal(calcular({ ...MUJER, talla: '1,60' }, t0).nivel, 1400);
});

test('cálculo: nivel más cercano, el punto medio baja, de 1 200 a 2 400', () => {
  assert.deepEqual([nivelDe(1100), nivelDe(1300), nivelDe(1301), nivelDe(2500), nivelDe(2501), nivelDe(3000)], [1200, 1200, 1400, 2400, 2400, 2400]);
});

test('cálculo: peso corregido como en consulta y piso único de 1 200', () => {
  assert.equal(pesoCorregido(60, 160), 60);
  assert.equal(pesoCorregido(70, 160), 25 * 1.6 * 1.6);
  assert.equal(pesoCorregido(90, 160), (90 + 64) / 2);
  const chica = calcular({ sexo: 'hombre', peso: 40, talla: 150, nacimiento: '1950-01-01', actividad: 'sentado' }, t0);
  assert.ok(chica.kcal >= 1200);
});

test('cálculo: edad y errores para la persona', () => {
  assert.equal(edadDe('2008-12-25', t0), 17);
  assert.equal(edadDe('2008-12-24', t0), 18);
  assert.equal(edadDe('2026-02-30', t0), null);
  assert.equal(calcular({ ...MUJER, nacimiento: '2010-01-01' }, t0).menor, true);
  assert.match(calcular({ ...MUJER, peso: '' }, t0).error, /Completa/);
  assert.match(calcular({ ...MUJER, peso: '700' }, t0).error, /peso/);
});

test('menús: 14 días del banco, cada nivel a 50 kcal o menos salvo la excepción de 1 200 en la calle', () => {
  assert.equal(menus.dias.length, 14);
  for (const n of NIVELES) {
    const { casa, calle } = diasDelNivel(n);
    assert.ok(casa && calle, `falta un día de ${n}`);
    assert.ok(Math.abs(casa.kcal - n) <= 50, `${n} casa: ${casa.kcal}`);
    if (n !== 1200) assert.ok(Math.abs(calle.kcal - n) <= 50, `${n} calle: ${calle.kcal}`);
  }
});

const CAPTURA = `SELECT c.*, e.valor AS email, w.valor AS whatsapp, l.nombre AS ficha FROM capturas c LEFT JOIN leads l ON l.id = c.lead_id
  LEFT JOIN lead_identificadores e ON e.id = c.correo_id LEFT JOIN lead_identificadores w ON w.id = c.whatsapp_id ORDER BY c.id`;
const permisos = async (d) => (await d.db.prepare('SELECT tipo, version_texto, texto, otorgado_en, revocado_en FROM lead_permisos ORDER BY id').all()).results;

test('recurso: cuatro pasos guardan una sola captura con su origen; el reto la completa', async () => {
  const d = deps();
  const { clave, r } = await registrar(d, { novedades: false });
  assert.deepEqual(r, { ok: true, nombre: 'Ana' });
  const p = await d.db.prepare(CAPTURA).first();
  assert.equal(p.estado, 'completa');
  assert.equal(p.recurso_id, 'plan-2-dias');
  assert.equal(p.ficha, 'Ana María');
  assert.equal(p.nombre, 'Ana María');
  assert.equal(p.email, 'ana@correo.com');
  assert.equal(p.whatsapp, '+51987654321');
  assert.equal(p.origen, 'ig-story-plan-261224');
  assert.deepEqual((await permisos(d)).map((x) => x.tipo), ['uso_de_datos']);
  assert.notEqual(p.clave, clave, 'se guarda la huella, no la clave');
  assert.equal((await d.db.prepare('SELECT count(*) n FROM capturas').first()).n, 1);
});

test('recurso: la casilla de novedades marcada queda con su texto', async () => {
  const d = deps();
  await registrar(d, { novedades: true });
  const p = (await permisos(d))[1];
  assert.deepEqual([p.tipo, p.texto, p.version_texto], ['novedades', 'Opcional: quiero recibir por correo regalos, descuentos y novedades de AJL.', 'plan-2-dias-2026-12-27']); // en la pantalla del correo (26-dic-2026)
});

test('recurso: vuelve atrás y corrige nombre, correo y casilla; una captura, una ficha, y el nombre corregido', async () => {
  const d = deps();
  const { clave } = await registrar(d, { nombre: 'Aan', valor: 'aan@correo.com', novedades: true });
  const r = await h(d, { accion: 'paso', ...base, clave, paso: 'email', nombre: 'Ana', consentimiento: true, valor: 'ana@correo.com' });
  assert.equal(r.clave, clave);
  const filas = (await d.db.prepare(CAPTURA).all()).results;
  assert.deepEqual(filas.map((c) => [c.nombre, c.ficha, c.email, c.whatsapp]), [['Ana', 'Ana', 'ana@correo.com', '+51987654321']]);
  assert.equal((await d.db.prepare('SELECT count(*) n FROM leads').first()).n, 1);
  assert.deepEqual((await permisos(d)).map((x) => [x.tipo, x.revocado_en]), [['uso_de_datos', null], ['novedades', t0.toISOString()]]);
  assert.equal((await d.db.prepare('SELECT count(*) n FROM recurso_secuencias').first()).n, 1);
});

test('recurso: el nombre de la ficha es el de su primera captura completa; quien escribe después ese correo no lo cambia', async () => {
  const ficha = async (d) => (await d.db.prepare('SELECT nombre FROM leads').first()).nombre;
  const d = deps();
  const entrar = (nombre) => h(d, { accion: 'paso', ...base, paso: 'email', nombre, consentimiento: true, valor: 'ana@correo.com' });
  await entrar('Aan');
  await entrar('Otra');
  assert.equal(await ficha(d), 'Aan', 'una captura a medias no le cambia el nombre a una ficha que ya existía');
  await registrar(d);
  assert.equal(await ficha(d), 'Ana María', 'la primera completa');
  await registrar(d, { nombre: 'Luis' });
  assert.equal(await ficha(d), 'Ana María');
});

test('recurso: sin clave no se guarda nada y pide empezar de nuevo', async () => {
  const d = deps();
  const r = await h(d, { accion: 'paso', ...base, clave: 'z'.repeat(32), paso: 'whatsapp', valor: '987654321', codigo: 'PE' });
  assert.equal(r.reiniciar, true);
});

test('recurso: la calculadora da una dirección propia; la página muestra los 2 días y no el contacto', async () => {
  const d = deps();
  const { clave } = await registrar(d);
  const r = await h(d, { accion: 'calcular', clave, ...MUJER });
  assert.equal(r.nivel, 1400);
  assert.match(r.enlace, /^[A-Za-z0-9_-]{16,40}$/);
  const s = await d.db.prepare('SELECT * FROM recurso_secuencias').first();
  assert.equal(s.recurso_id, 'plan-2-dias');
  const m = await (await handlePlanDosDias(get({ e: r.enlace }), {}, d)).json();
  assert.equal(m.nombre, 'Ana');
  assert.equal(m.casa.nivel, 1400);
  assert.equal(m.calle.dia, 'calle');
  const texto = JSON.stringify(m);
  assert.ok(!texto.includes('correo.com') && !texto.includes('987654321'));
  const fila = await d.db.prepare('SELECT vistas, visto_en, version_formula, version_menu FROM recurso_plan_dos_dias').first();
  assert.deepEqual([fila.version_formula, fila.version_menu], [VERSION_FORMULA, VERSION_MENU]);
  assert.equal(fila.vistas, 1);
  assert.ok(fila.visto_en);
});

test('recurso: un menor de 18 no recibe dieta ni secuencia', async () => {
  const d = deps();
  const { clave } = await registrar(d);
  const r = await h(d, { accion: 'calcular', clave, ...MUJER, nacimiento: '2010-06-01' });
  assert.deepEqual(r, { ok: true, menor: true, nombre: 'Ana' });
  assert.equal((await d.db.prepare('SELECT count(*) n FROM recurso_plan_dos_dias').first()).n, 0);
  assert.equal((await d.db.prepare('SELECT count(*) n FROM recurso_secuencias').first()).n, 0);
  assert.equal((await d.db.prepare('SELECT menor FROM capturas').first()).menor, 1);
});

test('recurso: quien respondió ser menor no obtiene un plan con otra fecha, y el que ya tenía deja de abrir', async () => {
  const n = async (d) => (await d.db.prepare('SELECT count(*) n FROM recurso_plan_dos_dias').first()).n;
  const CERRADO = { ok: true, menor: true, nombre: 'Ana' };
  const d = deps();
  const { clave } = await registrar(d);
  const { enlace } = await h(d, { accion: 'calcular', clave, ...MUJER });
  assert.equal((await handlePlanDosDias(get({ e: enlace }), {}, d)).status, 200);
  assert.deepEqual(await h(d, { accion: 'calcular', clave, ...MUJER, nacimiento: '2010-06-01' }), CERRADO);
  assert.equal((await handlePlanDosDias(get({ e: enlace }), {}, d)).status, 404);
  assert.deepEqual(await h(d, { accion: 'calcular', clave, ...MUJER }), CERRADO);
  assert.equal(await n(d), 1, 'no nace otro plan');
  assert.deepEqual({ ...(await d.db.prepare('SELECT menor, nacimiento FROM capturas').first()) }, { menor: 1, nacimiento: '2010-06-01' });

  // Las dos fechas a la vez: si gana la de menor, la otra no la pisa.
  const b = deps();
  const { clave: k } = await registrar(b);
  await Promise.all([h(b, { accion: 'calcular', clave: k, ...MUJER, nacimiento: '2010-06-01' }), h(b, { accion: 'calcular', clave: k, ...MUJER })]);
  assert.equal((await b.db.prepare('SELECT menor FROM capturas').first()).menor, 1);
  assert.equal(await n(b), 0);
});

test('recurso: no calcula si la persona no terminó sus datos', async () => {
  const d = deps();
  const { clave } = await h(d, { accion: 'paso', ...base, paso: 'email', nombre: 'Ana', consentimiento: true, valor: 'ana@correo.com' });
  const r = await h(d, { accion: 'calcular', clave, ...MUJER });
  assert.equal(r.reiniciar, true);
});

test('recurso: campo trampa lleno responde bien y no guarda nada', async () => {
  const d = deps();
  const r = await h(d, { accion: 'paso', ...base, paso: 'email', nombre: 'Robot', consentimiento: true, valor: 'robot@spam.com', trampa: 'http://spam' });
  assert.equal(r.ok, true);
  assert.equal((await d.db.prepare('SELECT count(*) n FROM capturas').first()).n, 0);
});

test('recurso: una dirección que no existe responde 404', async () => {
  const res = await handlePlanDosDias(get({ e: 'no-existe-1234567890' }), {}, deps());
  assert.equal(res.status, 404);
});

test('recurso: el nombre solo no se guarda: el paso «nombre» ya no existe en el servidor (26-dic-2026)', async () => {
  const d = deps();
  const r = await h(d, { accion: 'paso', ...base, paso: 'nombre', consentimiento: true, valor: 'Ana' });
  assert.equal(r.ok, false);
  assert.equal((await d.db.prepare('SELECT count(*) n FROM capturas').first()).n, 0);
});

test('recurso: sin la casilla marcada no se guarda nada; con ella queda el texto y la fecha', async () => {
  const d = deps();
  for (const consentimiento of [undefined, false, 'true']) {
    const r = await h(d, { accion: 'paso', ...base, paso: 'email', nombre: 'Ana', consentimiento, valor: 'ana@correo.com' });
    assert.equal(r.ok, false);
  }
  assert.equal((await d.db.prepare('SELECT count(*) n FROM capturas').first()).n, 0);
  await registrar(d);
  assert.deepEqual(await permisos(d), [{ tipo: 'uso_de_datos', version_texto: 'plan-2-dias-2026-12-27',
    texto: 'Soy mayor de 18 y acepto el uso de mis datos para diseñar mi plan gratuito.', otorgado_en: t0.toISOString(), revocado_en: null }]); // 26-dic-2026
});

// La página confirma a qué correo salió el plan.
test('recurso: la página dice a qué correo se envió el plan solo si el correo 0 salió de verdad', async () => {
  const sin = deps();
  const a = await registrar(sin);
  const ra = await h(sin, { accion: 'calcular', clave: a.clave, ...MUJER });
  const ma = await (await handlePlanDosDias(get({ e: ra.enlace }), {}, sin)).json();
  assert.equal(ma.correo, null, 'con los correos apagados no se afirma el envío');

  const enviados = [];
  const con = { ...deps(), sendEmail: async (c) => { enviados.push(c.to); return true; } };
  const env = { CORREOS_RECURSOS: 'encendido' };
  const { clave } = await registrar(con);
  const r = await (await handlePlanDosDias(post({ accion: 'calcular', clave, ...MUJER }), env, con)).json();
  assert.equal(enviados.length, 1);
  const m = await (await handlePlanDosDias(get({ e: r.enlace }), env, con)).json();
  assert.equal(m.correo, 'a•••@correo.com', 'enmascarado: el enlace se puede reenviar');

  const falla = { ...deps(), sendEmail: async () => false };
  const b = await registrar(falla);
  const rb = await (await handlePlanDosDias(post({ accion: 'calcular', clave: b.clave, ...MUJER }), env, falla)).json();
  const mb = await (await handlePlanDosDias(get({ e: rb.enlace }), env, falla)).json();
  assert.equal(mb.correo, null, 'si el envío falla, no se afirma');
});

test('recurso: la página de un pedido no afirma un envío que fue de otro pedido de la misma persona', async () => {
  const env = { CORREOS_RECURSOS: 'encendido' };
  const enviados = [];
  const d = { ...deps(), sendEmail: async (c) => { enviados.push(c.to); return true; } };
  const pedir = async () => {
    const { clave } = await registrar(d);
    const { enlace } = await (await handlePlanDosDias(post({ accion: 'calcular', clave, ...MUJER }), env, d)).json();
    return (await (await handlePlanDosDias(get({ e: enlace }), env, d)).json()).correo;
  };
  const vistos = [];
  for (let i = 0; i < 4; i++) vistos.push(await pedir());
  assert.equal(enviados.length, 3, 'tope de 3 correos con enlace por dirección');
  assert.deepEqual(vistos, ['a•••@correo.com', 'a•••@correo.com', 'a•••@correo.com', null], 'el cuarto pedido no afirma un envío');
});

test('recurso: sin el permiso vigente en esa captura no se calcula, aunque la persona lo haya aceptado en otra', async () => {
  const d = deps();
  await registrar(d);
  const { clave } = await registrar(d);
  await d.db.prepare("UPDATE lead_permisos SET texto = 'un aviso anterior', version_texto = 'anterior' WHERE captura_id = 2").run();
  assert.equal((await h(d, { accion: 'calcular', clave, ...MUJER })).reiniciar, true);
  const r = (await d.db.prepare('SELECT enlace_gestion AS r FROM capturas WHERE id = 2').first()).r;
  assert.equal((await h(d, { accion: 'retomar', r })).paso, 'email', 'vuelve a la pantalla de la casilla');
});

test('recurso: el enlace personal de otro formulario no abre la calculadora', async () => {
  const d = deps();
  await crearCaptura(d.db, { recurso: 'llamada', iso: t0.toISOString() });
  const r = (await d.db.prepare('SELECT enlace_gestion AS r FROM capturas').first()).r;
  assert.equal((await h(d, { accion: 'retomar', r })).ok, false);
});

// ─── Aviso «ya pediste tu plan» (28-dic-2026) ───
// Rosa ya tiene su plan. Los demás pedidos llegan de otro aparato: solo comparten el contacto que escriben.
const ROSA = { nombre: 'Rosa', valor: 'rosa@example.com' };
const W_ROSA = '987 654 321';
function mundo(extra = {}) {
  let reloj = t0;
  const enviados = [];
  const d = { ...deps(), ahora: () => reloj, sendEmail: async (c) => { enviados.push(c); return true; } };
  const env = { CORREOS_RECURSOS: 'encendido', HUELLA_SECRETO: 'secreto-de-prueba', ...extra };
  const pedir = async (c, ip = '192.0.2.1') => {
    const req = post(c);
    req.headers.set('CF-Connecting-IP', ip);
    return (await handlePlanDosDias(req, env, d)).json();
  };
  const correo = (quien, ip, clave) => pedir({ accion: 'paso', ...base, clave, paso: 'email', consentimiento: true, ...quien }, ip);
  const whatsapp = (clave, valor, ip) => pedir({ accion: 'paso', ...base, clave, paso: 'whatsapp', valor, codigo: 'PE' }, ip);
  const terminar = async (clave, datos = {}) => {
    await pedir({ accion: 'paso', ...base, clave, paso: 'reto', valor: 'calle' });
    return pedir({ accion: 'calcular', clave, ...MUJER, ...datos });
  };
  const completo = async (quien, numero, datos) => {
    const { clave } = await correo(quien);
    await whatsapp(clave, numero);
    return terminar(clave, datos);
  };
  const n = async (desde) => (await d.db.prepare(`SELECT COUNT(*) n FROM ${desde}`).first()).n;
  return { d, env, enviados, pedir, correo, whatsapp, terminar, completo, n,
    confirmar: (clave) => pedir({ accion: 'confirmarReenvio', clave }), ir: (min) => { reloj = new Date(t0.getTime() + min * 60000); } };
}

test('aviso: con otro celular la pantalla recibe solo el correo tapado, y el plan va al correo guardado', async () => {
  const m = mundo();
  const { enlace } = await m.completo(ROSA, W_ROSA);
  const a = await m.correo({ nombre: 'Rosa', valor: 'rosa.otra@example.com' });
  assert.deepEqual(Object.keys(a), ['ok', 'clave'], 'ese correo es nuevo: sin aviso');
  assert.equal((await m.confirmar(a.clave)).enviado, false);
  const b = await m.whatsapp(a.clave, W_ROSA);
  assert.deepEqual(b, { ok: true, aviso: { correo: 'ro•••@e•••.com' } }, 'ni correo completo, ni nombre, ni peso, ni talla, ni fecha');
  const fichas = await m.n('leads');
  const antes = m.enviados.length;
  assert.deepEqual(await m.confirmar(a.clave), { ok: true, enviado: true });
  assert.equal(m.enviados.length, antes + 1);
  const { to, html } = m.enviados.at(-1);
  assert.equal(to, 'rosa@example.com', 'al guardado, no al recién escrito');
  const r = (await m.d.db.prepare('SELECT enlace_gestion AS r FROM capturas WHERE id = 1').first()).r;
  assert.ok(html.includes(`/mis-2-dias/${enlace}`) && html.includes(`/plan-2-dias/?datos=${r}`));
  assert.equal(await m.n('leads'), fichas, 'confirmar no une fichas');
  assert.equal(await m.n('recurso_secuencias'), 1, 'ni abre otra serie');
});

const llaveDe = async (m, id = 1) => (await m.d.db.prepare('SELECT enlace_gestion AS r FROM capturas WHERE id = ?1').bind(id).first()).r;
const NO_HAY = { ok: false, error: 'No encontramos tu enlace.' };

test('datos llenos: el enlace del correo reenviado los devuelve, con el contacto tapado, y deja actualizar el plan', async () => {
  const m = mundo();
  const { enlace } = await m.completo(ROSA, W_ROSA);
  const { clave } = await m.correo(ROSA);
  await m.confirmar(clave);
  const r = /\/plan-2-dias\/\?datos=([A-Za-z0-9_-]+)/.exec(m.enviados.at(-1).html)[1];
  const v = await m.pedir({ accion: 'misDatos', r });
  assert.deepEqual({ ...v, clave: null }, { ok: true, clave: null, paso: 'calculadora', enlace, correo: 'ro•••@e•••.com', whatsapp: `•••${W_ROSA.slice(-2)}`,
    datos: { nombre: 'Rosa', reto: 'calle', sexo: 'mujer', peso: 75, talla: 160, nacimiento: '1991-05-10', actividad: 'sentado' } });
  const texto = JSON.stringify(v);
  assert.ok(!texto.includes(ROSA.valor) && !texto.includes(W_ROSA.replace(/\D/g, '')), 'ni correo ni WhatsApp completos');
  const nuevo = await m.pedir({ accion: 'calcular', clave: v.clave, ...MUJER, peso: '70' });
  assert.ok(nuevo.enlace && nuevo.enlace !== enlace);
  assert.equal((await m.pedir({ accion: 'misDatos', r })).datos.peso, 70, 'el pedido más reciente');
});

test('datos llenos: sin la llave del correo no sale nada', async () => {
  const m = mundo();
  const { enlace } = await m.completo(ROSA, W_ROSA);
  const { clave } = await m.correo(ROSA);
  const antes = await m.d.db.prepare('SELECT clave FROM capturas WHERE id = 1').first();
  for (const r of [undefined, null, '', 'corto', 'x'.repeat(24), enlace, clave, ROSA.valor, W_ROSA, [await llaveDe(m)], { r: 1 }]) {
    assert.deepEqual(await m.pedir({ accion: 'misDatos', r, clave }), NO_HAY);
  }
  assert.deepEqual(await m.d.db.prepare('SELECT clave FROM capturas WHERE id = 1').first(), antes);
  assert.deepEqual(await m.pedir({ accion: 'misDatos', r: await llaveDe(m, 2) }), NO_HAY, 'un pedido sin plan no tiene datos que mostrar');
});

test('datos llenos: nada de un menor de edad, aunque antes tuviera un plan, ni de una ficha borrada', async () => {
  const m = mundo();
  await m.completo(ROSA, W_ROSA);
  const r = await llaveDe(m);
  const { clave } = await m.pedir({ accion: 'misDatos', r });
  assert.equal((await m.pedir({ accion: 'calcular', clave, ...MUJER, nacimiento: '2010-06-01' })).menor, true);
  assert.deepEqual(await m.pedir({ accion: 'misDatos', r }), NO_HAY);

  const b = mundo();
  await b.completo(ROSA, W_ROSA);
  const llave = await llaveDe(b);
  assert.equal((await b.pedir({ accion: 'misDatos', r: llave })).ok, true);
  await borrarLead(b.d.db, 1, t0);
  assert.deepEqual(await b.pedir({ accion: 'misDatos', r: llave }), NO_HAY);
});

test('datos llenos: al corregir el correo, la llave que pudo salir al equivocado deja de servir', async () => {
  const m = mundo();
  const { clave } = await m.correo({ nombre: 'Rosa', valor: 'equivocado@example.com' });
  const vieja = await llaveDe(m);
  await m.correo(ROSA, undefined, clave);
  const nueva = await llaveDe(m);
  assert.notEqual(nueva, vieja);
  await m.correo(ROSA, undefined, clave);
  assert.equal(await llaveDe(m), nueva, 'con el mismo correo no cambia');
  await m.whatsapp(clave, W_ROSA);
  await m.terminar(clave);
  for (const accion of ['misDatos', 'retomar']) assert.deepEqual(await m.pedir({ accion, r: vieja }), NO_HAY);
  assert.equal((await m.pedir({ accion: 'misDatos', r: nueva })).ok, true);
});

test('aviso: «no es mi correo» sigue como pedido nuevo y a la otra persona no le llega nada', async () => {
  const m = mundo();
  const rosa = await m.completo(ROSA, W_ROSA);
  const { clave } = await m.correo({ nombre: 'Luis', valor: 'luis@example.com' });
  assert.ok((await m.whatsapp(clave, W_ROSA)).aviso);
  const luis = await m.terminar(clave);
  assert.ok(luis.enlace && luis.enlace !== rosa.enlace);
  assert.deepEqual(m.enviados.map((c) => c.to), ['rosa@example.com', 'luis@example.com']);
  assert.equal(await m.n('leads'), 2);
});

test('aviso: con baja sale solo el correo del enlace; de un menor o de quien no terminó no hay aviso', async () => {
  const m = mundo();
  await m.completo(ROSA, W_ROSA);
  const { baja_token: token } = await m.d.db.prepare('SELECT baja_token FROM leads').first();
  await darDeBaja(m.d.db, token, 'recursos', t0.toISOString());
  const a = await m.correo(ROSA);
  assert.ok(a.aviso);
  assert.equal((await m.confirmar(a.clave)).enviado, true);
  assert.equal((await m.d.db.prepare('SELECT detenida_por FROM recurso_secuencias').first()).detenida_por, 'baja');
  const ana = { nombre: 'Ana', valor: 'ana@example.com' };
  await m.completo(ana, '987 654 322', { nacimiento: '2010-06-01' });
  const luis = { nombre: 'Luis', valor: 'luis@example.com' };
  await m.correo(luis);
  for (const quien of [ana, luis]) {
    const r = await m.correo(quien, '192.0.2.9');
    assert.equal(r.aviso, undefined);
    assert.equal((await m.confirmar(r.clave)).enviado, false);
  }
});

test('aviso: topes por visitante, por dirección y del día; pasado uno, responde como a un contacto nuevo', async () => {
  const m = mundo();
  await m.completo(ROSA, W_ROSA);
  const claves = [];
  for (let i = 0; i < TOPE_AVISOS_VISITANTE; i += 1) {
    const r = await m.correo(ROSA);
    assert.ok(r.aviso);
    claves.push(r.clave);
  }
  const cuarto = await m.correo(ROSA);
  assert.deepEqual(Object.keys(cuarto), ['ok', 'clave']);
  assert.deepEqual(await m.confirmar(cuarto.clave), { ok: true, enviado: false }, 'confirmar sin aviso no revela nada ni envía');
  assert.ok((await m.correo(ROSA, '192.0.2.2')).aviso, 'otro visitante sí lo ve');
  // La entrega ya contó 1: quedan 2.
  assert.deepEqual([(await m.confirmar(claves[0])).enviado, (await m.confirmar(claves[1])).enviado, (await m.confirmar(claves[2])).enviado], [true, true, false]);
  m.ir(10 * 60); // 01:00 UTC del día siguiente: la huella del visitante cambió, las 24 horas no pasaron
  assert.equal((await m.correo(ROSA)).aviso, undefined);
  m.ir(25 * 60);
  assert.ok((await m.correo(ROSA)).aviso);
  await m.d.db.prepare('UPDATE rastreo_dia SET avisos = ?1').bind(TOPE_AVISOS_DIA).run();
  assert.equal((await m.correo(ROSA, '192.0.2.3')).aviso, undefined);
});

test('aviso: varios pedidos a la vez del mismo visitante no pasan el tope', async () => {
  const m = mundo();
  await m.completo(ROSA, W_ROSA);
  const r = await Promise.all(Array.from({ length: 6 }, () => m.correo(ROSA)));
  assert.equal(r.filter((x) => x.aviso).length, TOPE_AVISOS_VISITANTE);
});

test('aviso: solo se confirma el aviso que se vio; cambiar el contacto después no lo hereda', async () => {
  const m = mundo();
  await m.completo(ROSA, W_ROSA);
  await m.completo({ nombre: 'Ana', valor: 'ana@example.com' }, '987 654 322');
  const { clave } = await m.correo(ROSA);
  await m.d.db.prepare('UPDATE rastreo_dia SET avisos = ?1').bind(TOPE_AVISOS_DIA).run();
  assert.equal((await m.correo({ nombre: 'Ana', valor: 'ana@example.com' }, undefined, clave)).aviso, undefined);
  assert.equal((await m.confirmar(clave)).enviado, false);
});

test('aviso: se pregunta por el último contacto escrito, no por el anterior', async () => {
  const m = mundo();
  await m.completo(ROSA, W_ROSA);
  const { clave, aviso } = await m.correo(ROSA);
  assert.ok(aviso);
  assert.deepEqual(await m.whatsapp(clave, '987 654 399'), { ok: true }, 'ese WhatsApp es nuevo');
});

test('aviso: con los correos apagados o si el envío falla no se afirma que salió; sin el secreto no hay aviso', async () => {
  const apagado = mundo({ CORREOS_RECURSOS: undefined });
  await apagado.completo(ROSA, W_ROSA);
  assert.equal((await apagado.confirmar((await apagado.correo(ROSA)).clave)).enviado, false);
  const falla = mundo();
  await falla.completo(ROSA, W_ROSA);
  falla.d.sendEmail = async () => false;
  assert.equal((await falla.confirmar((await falla.correo(ROSA)).clave)).enviado, false);
  const sin = mundo({ HUELLA_SECRETO: undefined });
  await sin.completo(ROSA, W_ROSA);
  const r = await sin.correo(ROSA);
  assert.deepEqual(Object.keys(r), ['ok', 'clave']);
  assert.equal((await sin.confirmar(r.clave)).enviado, false);
});

test('aviso: no se guarda la dirección de internet, y las filas de topes viejas se borran al escribir otra', async () => {
  const m = mundo();
  await m.completo(ROSA, W_ROSA);
  const vieja = (dias) => new Date(t0.getTime() - dias * 86400000).toISOString();
  for (const dias of [DIAS_TOPES + 1, DIAS_TOPES - 1]) {
    await m.d.db.prepare("INSERT INTO recurso_reenvios (huella, tipo, enviado, creado_en) VALUES ('h', 'reenvio', 1, ?1)").bind(vieja(dias)).run();
  }
  await m.correo(ROSA);
  const filas = (await m.d.db.prepare('SELECT * FROM recurso_reenvios').all()).results;
  assert.deepEqual(filas.filter((f) => f.huella === 'h').map((f) => f.creado_en), [vieja(DIAS_TOPES - 1)]);
  assert.ok(!JSON.stringify(filas).includes('192.0.2.1'));
});

test('confirmar: sin una clave válida pide empezar de nuevo', async () => {
  assert.equal((await mundo().confirmar('z'.repeat(32))).reiniciar, true);
});

test('aviso en pantalla: con tope o correos apagados no afirma que se envió', async () => {
  const apagado = mundo({ CORREOS_RECURSOS: undefined });
  await apagado.completo(ROSA, W_ROSA);
  const { clave, aviso } = await apagado.correo(ROSA);
  const r = await apagado.confirmar(clave);
  assert.doesNotMatch(AVISO_YA_PIDIO.resultado(r.enviado, aviso.correo), /enviamos|ro•••/);
  assert.match(AVISO_YA_PIDIO.resultado(true, aviso.correo), /te lo enviamos a ro•••@e•••\.com/);
});

const almacen = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

test('mismo celular: recuerda lo escrito 30 días desde la última vez y luego lo borra', () => {
  const a = almacen(), dia = 86400000;
  recordar(a, { nombre: 'Rosa' }, 0);
  recordar(a, { email: 'rosa@example.com' }, 10 * dia);
  assert.equal(leerMemoria(a, (10 + DIAS_MEMORIA) * dia - 1).nombre, 'Rosa');
  assert.equal(leerMemoria(a, (10 + DIAS_MEMORIA) * dia), null);
  assert.equal(a.getItem(MEMORIA), null);
});

test('enlace personal en el celular de otra persona: ni lee, ni mezcla, ni borra lo que ese navegador recuerda', () => {
  const a = almacen();
  recordar(a, { nombre: 'Luis', email: 'luis@example.com', peso: '90' });
  const antes = a.getItem(MEMORIA);
  const rosa = memoriaDeLaPestana(a, { porEnlace: true });
  assert.equal(rosa.leer(), null);
  rosa.recordar({ peso: '68', nacimiento: '1991-05-10', enlace: 'x' });
  rosa.olvidar();
  assert.equal(a.getItem(MEMORIA), antes);
  const luis = memoriaDeLaPestana(a, {});
  luis.recordar({ peso: '89' });
  assert.deepEqual([luis.leer().nombre, luis.leer().peso], ['Luis', '89']);
  luis.olvidar();
  assert.equal(luis.leer(), null);
  // La página usa la memoria solo por esa puerta; `olvidar` directo queda para «No soy yo».
  const pagina = readFileSync(new URL('../../src/scripts/plan-dos-dias.js', import.meta.url), 'utf8');
  assert.doesNotMatch(pagina, /leerMemoria|[^.]recordar\(/);
});

test('mismo celular: «No soy yo» borra los datos y la marca de «ya pedí»; sin almacenamiento no falla', () => {
  const a = almacen();
  a.setItem('ajl-pidio-2dias', '1');
  recordar(a, { nombre: 'Rosa', peso: '68' });
  olvidar(a);
  assert.equal(leerMemoria(a), null);
  assert.equal(a.getItem('ajl-pidio-2dias'), null);
  recordar(null, { nombre: 'Rosa' });
  olvidar(null);
  assert.equal(leerMemoria(null), null);
});
