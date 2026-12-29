// Quién es la persona, qué aceptó y qué correos le llegan: leads.mjs y la serie de correos.mjs sobre una base con todas las migraciones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import {
  limpiarContacto, personaDe, escribirContacto, contactosDeOtraFicha, fusionar,
  aceptar, retirar, tienePermiso, novedadesPermitidas, taparCorreo, pedidoAnterior,
} from './leads.mjs';
import { abrirSerie, procesarCorreos, venceEl, TOPE_ENLACES, DIAS_ENTREGA } from './correos.mjs';
import { pedido, crearCaptura, terminar, WA_ROSA, WA_LUIS, PLAN } from './pedido-de-prueba.mjs';

const T = (min = 0) => new Date(Date.UTC(2026, 11, 28, 15, 0, 0) + min * 60000).toISOString();
const una = (db, sql, ...p) => db.prepare(sql).bind(...p).first();
const todas = async (db, sql, ...p) => (await db.prepare(sql).bind(...p).all()).results;
const n = async (db, desde, ...p) => (await una(db, `SELECT COUNT(*) AS n FROM ${desde}`, ...p)).n;
const sinLlavesRotas = async (db) => assert.deepEqual(await todas(db, 'PRAGMA foreign_key_check'), []);
const duenoDe = async (db, valor) => (await una(db, 'SELECT lead_id FROM lead_identificadores WHERE valor = ?1', valor))?.lead_id;

test('contacto: se escribe siempre igual; un número sin código de país o un correo roto no entran', async () => {
  assert.equal(limpiarContacto('correo', '  ROSA@Example.com '), 'rosa@example.com');
  assert.equal(limpiarContacto('whatsapp', '+51 987-654-321'), '+51987654321');
  assert.equal(limpiarContacto('whatsapp', '987654321'), null);
  assert.equal(limpiarContacto('correo', 'rosa@'), null);
  const db = d1DePrueba();
  const c = await crearCaptura(db, { iso: T() });
  await assert.rejects(escribirContacto(db, c, 'whatsapp', '987654321', T()), /no válido/);
  assert.equal(await n(db, 'leads'), 0);
});

test('mismo WhatsApp con otro correo: dos fichas que no se unen, y una sola persona para los frenos', async () => {
  const db = d1DePrueba();
  const a = await pedido(db, { correo: 'rosa@example.com', whatsapp: WA_ROSA, iso: T() });
  const b = await pedido(db, { correo: 'rosa.otra@example.com', whatsapp: WA_ROSA, iso: T(10) });
  assert.notEqual(a.lead, b.lead);
  assert.deepEqual(await personaDe(db, b.captura), [a.lead, b.lead]);
  assert.deepEqual(await personaDe(db, a.captura), [a.lead, b.lead], 'desde las dos se ve lo mismo');
  assert.deepEqual(await contactosDeOtraFicha(db),
    [{ captura: b.captura, prueba: 0, ficha: b.lead, ficha_del_contacto: a.lead, tipo: 'whatsapp' }], 'queda en la lista de revisión');
  const c = await pedido(db, { nombre: 'Luis', correo: 'luis@example.com', whatsapp: WA_LUIS, iso: T(20) });
  assert.deepEqual(await personaDe(db, c.captura), [c.lead]);
  assert.deepEqual((await todas(db, 'SELECT captura_id FROM recurso_secuencias ORDER BY id')).map((s) => s.captura_id),
    [a.captura, c.captura], 'una serie por persona, no por ficha');
});

test('sin correo, el WhatsApp decide la ficha; al llegar el correo, decide el correo', async () => {
  const db = d1DePrueba();
  const rosa = await pedido(db, { correo: 'rosa@example.com', whatsapp: WA_ROSA, iso: T() });
  const c = await crearCaptura(db, { iso: T(10) });
  assert.equal(await escribirContacto(db, c, 'whatsapp', WA_ROSA, T(10)), rosa.lead);
  const nueva = await escribirContacto(db, c, 'correo', 'luis@example.com', T(11));
  assert.notEqual(nueva, rosa.lead);
  assert.equal(await duenoDe(db, limpiarContacto('whatsapp', WA_ROSA)), rosa.lead, 'el número no se mueve: lo usa otra pasada');
});

// ─── Reemplazar un contacto en la misma pasada ───
test('reemplazo: corrige su correo por uno nuevo; misma ficha y el mal escrito no queda guardado', async () => {
  const db = d1DePrueba();
  const c = await crearCaptura(db, { iso: T() });
  const f1 = await escribirContacto(db, c, 'correo', 'rsoa@example.com', T());
  await abrirSerie(db, c, T());
  assert.equal(await escribirContacto(db, c, 'correo', 'rosa@example.com', T(1)), f1);
  assert.deepEqual((await todas(db, 'SELECT valor FROM lead_identificadores')).map((r) => r.valor), ['rosa@example.com']);
  assert.equal(await n(db, 'leads'), 1);
  assert.equal(await n(db, 'recurso_secuencias'), 1);
});

test('reemplazo: corrige su correo por uno de otra ficha; la pasada sigue a su correo', async () => {
  const db = d1DePrueba();
  const rosa = await pedido(db, { correo: 'rosa@example.com', whatsapp: WA_ROSA, iso: T() });
  const c = await crearCaptura(db, { iso: T(10) });
  const nueva = await escribirContacto(db, c, 'correo', 'rsoa@example.com', T(10));
  await abrirSerie(db, c, T(10));
  await escribirContacto(db, c, 'whatsapp', WA_LUIS, T(11));
  assert.equal(await n(db, 'recurso_secuencias'), 2, 'todavía parecen dos personas');
  assert.equal(await escribirContacto(db, c, 'correo', 'rosa@example.com', T(12)), rosa.lead);
  assert.equal(await abrirSerie(db, c, T(12)), false, 'Rosa ya tiene la suya');
  assert.deepEqual((await todas(db, 'SELECT captura_id FROM recurso_secuencias')).map((s) => s.captura_id), [rosa.captura], 'la serie recién abierta se quitó');
  assert.equal(await n(db, 'leads WHERE id = ?1', nueva), 0, 'la ficha que nació por el error se borra');
  assert.equal(await duenoDe(db, 'rsoa@example.com'), undefined);
  assert.equal(await duenoDe(db, limpiarContacto('whatsapp', WA_LUIS)), rosa.lead, 'su otro contacto va con la pasada');
  await sinLlavesRotas(db);
});

test('reemplazo: un WhatsApp de otra ficha queda anotado y no une nada; al corregirlo, deja de alcanzarla', async () => {
  const db = d1DePrueba();
  const rosa = await pedido(db, { correo: 'rosa@example.com', whatsapp: WA_ROSA, iso: T() });
  const luis = await pedido(db, { nombre: 'Luis', correo: 'luis@example.com', whatsapp: WA_ROSA, iso: T(10), termina: false });
  assert.notEqual(luis.lead, rosa.lead);
  assert.equal(await duenoDe(db, limpiarContacto('whatsapp', WA_ROSA)), rosa.lead);
  assert.deepEqual(await personaDe(db, luis.captura), [rosa.lead, luis.lead]);
  await escribirContacto(db, luis.captura, 'whatsapp', WA_LUIS, T(12));
  assert.deepEqual(await personaDe(db, luis.captura), [luis.lead]);
  assert.deepEqual(await contactosDeOtraFicha(db), []);
  assert.equal(await abrirSerie(db, luis.captura, T(13)), true, 'y recupera su serie');
});

test('reemplazo: el contacto que otra pasada también usa no se va con la que cambia de ficha', async () => {
  const db = d1DePrueba();
  const rosa = await pedido(db, { correo: 'rosa@example.com', whatsapp: WA_ROSA, iso: T() });
  const b = await crearCaptura(db, { iso: T(10) });
  const nueva = await escribirContacto(db, b, 'correo', 'rsoa@example.com', T(10));
  await escribirContacto(db, b, 'whatsapp', WA_LUIS, T(11));
  const luis = await pedido(db, { nombre: 'Luis', correo: 'luis@example.com', whatsapp: WA_LUIS, iso: T(20), termina: false });
  assert.equal(await escribirContacto(db, b, 'correo', 'rosa@example.com', T(30)), rosa.lead);
  assert.equal(await duenoDe(db, limpiarContacto('whatsapp', WA_LUIS)), nueva, 'el número compartido se queda donde estaba');
  assert.equal(await n(db, 'leads WHERE id = ?1', nueva), 1, 'esa ficha no quedó vacía');
  assert.ok((await personaDe(db, luis.captura)).includes(rosa.lead), 'para los frenos, Luis comparte ese número con la pasada de Rosa');
  await sinLlavesRotas(db);
});

// ─── Permisos ───
const AVISO = { version: 'plan-2-dias-2026-12-27', texto: 'Quiero novedades…' };

test('permisos: el mismo aviso no entra dos veces, y quien lo retiró puede volver a aceptarlo', async () => {
  const db = d1DePrueba();
  const a = await pedido(db, { correo: 'rosa@example.com', whatsapp: WA_ROSA, iso: T() });
  assert.equal(await aceptar(db, a.captura, 'novedades', { ...AVISO, iso: T(1) }), true);
  assert.equal(await aceptar(db, a.captura, 'novedades', { ...AVISO, iso: T(2) }), false, 'repetido');
  assert.equal(await retirar(db, a.captura, 'novedades', { iso: T(3) }), 1);
  assert.equal(await tienePermiso(db, a.captura, 'novedades'), false);
  assert.equal(await aceptar(db, a.captura, 'novedades', { ...AVISO, iso: T(4) }), true, 'vuelve a aceptar');
  assert.equal(await n(db, "lead_permisos WHERE tipo = 'novedades'"), 2, 'queda la historia: una retirada y una vigente');
  // Otro pedido de la misma ficha acepta lo mismo: retirar marca las dos filas vigentes.
  const b = await pedido(db, { correo: 'rosa@example.com', whatsapp: WA_ROSA, iso: T(10) });
  assert.equal(b.lead, a.lead);
  await aceptar(db, b.captura, 'novedades', { ...AVISO, iso: T(11) });
  assert.equal(await retirar(db, b.captura, 'novedades', { iso: T(12) }), 2);
  assert.equal(await tienePermiso(db, a.captura, 'novedades'), false);
});

test('permisos: un aviso sin versión no entra, y el de la clase dice de qué clase', async () => {
  const db = d1DePrueba();
  const a = await pedido(db, { correo: 'rosa@example.com', iso: T() });
  await assert.rejects(aceptar(db, a.captura, 'novedades', { texto: 'Quiero…', iso: T(1) }), /versión/);
  await assert.rejects(aceptar(db, a.captura, 'aviso_de_clase', { ...AVISO, iso: T(1) }), /CHECK/);
  await assert.rejects(aceptar(db, a.captura, 'novedades', { ...AVISO, recurso: 'clase', iso: T(1) }), /CHECK/);
  assert.equal(await aceptar(db, a.captura, 'aviso_de_clase', { ...AVISO, recurso: 'clase', iso: T(1) }), true);
  assert.equal(await tienePermiso(db, a.captura, 'aviso_de_clase', 'clase'), true);
});

test('novedades: la baja alcanza a quien comparte contacto, y un permiso posterior vuelve a valer', async () => {
  const db = d1DePrueba();
  const a = await pedido(db, { correo: 'rosa@example.com', whatsapp: WA_ROSA, iso: T() });
  const b = await pedido(db, { correo: 'rosa.otra@example.com', whatsapp: WA_ROSA, iso: T(10) });
  assert.equal(await novedadesPermitidas(db, b.captura), false, 'sin permiso, no');
  await aceptar(db, b.captura, 'novedades', { ...AVISO, iso: T(11) });
  assert.equal(await novedadesPermitidas(db, b.captura), true);
  assert.equal(await novedadesPermitidas(db, a.captura), false, 'el permiso es de su ficha, no de la vecina');
  await db.prepare('UPDATE leads SET baja_recursos_en = ?2 WHERE id = ?1').bind(b.lead, T(15)).run();
  assert.equal(await novedadesPermitidas(db, b.captura), true, 'la baja de los correos del plan no corta las novedades');
  await db.prepare('UPDATE leads SET baja_novedades_en = ?2 WHERE id = ?1').bind(a.lead, T(20)).run();
  assert.equal(await novedadesPermitidas(db, b.captura), false);
  const c = await pedido(db, { correo: 'rosa.otra@example.com', whatsapp: WA_ROSA, iso: T(30) });
  await aceptar(db, c.captura, 'novedades', { ...AVISO, iso: T(31) });
  assert.equal(await novedadesPermitidas(db, c.captura), true, 'volvió a marcar la casilla después de la baja');
});

// ─── La ficha ───
test('dos pedidos a la vez con el mismo correo: una sola ficha y ningún lead sin contacto', async () => {
  const db = d1DePrueba();
  const [x, y] = [await crearCaptura(db, { iso: T() }), await crearCaptura(db, { iso: T() })];
  const fichas = await Promise.all([x, y].map((c) => escribirContacto(db, c, 'correo', 'rosa@example.com', T(1))));
  assert.equal(fichas[0], fichas[1]);
  assert.equal(await n(db, 'leads'), 1);
  assert.equal(await n(db, 'leads l WHERE NOT EXISTS (SELECT 1 FROM lead_identificadores i WHERE i.lead_id = l.id)'), 0);
});

test('la base rechaza una pasada con contacto y sin ficha', async () => {
  const db = d1DePrueba();
  await pedido(db, { correo: 'rosa@example.com', iso: T() });
  const c = await crearCaptura(db, { iso: T(6) });
  await assert.rejects(db.prepare('UPDATE capturas SET correo_id = (SELECT id FROM lead_identificadores LIMIT 1) WHERE id = ?1').bind(c).run(), /CHECK/);
});

test('pruebas aparte: una pasada de prueba no se reconoce contra un contacto real, ni al revés', async () => {
  const db = d1DePrueba();
  const real = await pedido(db, { correo: 'rosa@example.com', iso: T() });
  const prueba = await pedido(db, { correo: 'rosa@example.com', prueba: 1, iso: T(1) });
  assert.notEqual(real.lead, prueba.lead);
  assert.deepEqual((await todas(db, 'SELECT es_prueba FROM leads ORDER BY id')).map((r) => r.es_prueba), [0, 1]);
  assert.deepEqual(await personaDe(db, real.captura), [real.lead]);
  const otra = await pedido(db, { correo: 'ROSA@example.com ', iso: T(2) });
  assert.equal(otra.lead, real.lead);
  assert.equal(await fusionar(db, prueba.lead, real.lead, T(3)), false, 'tampoco se unen a mano');
});

test('unir a mano: las dos fichas cuentan como una persona y la serie repetida se detiene', async () => {
  const db = d1DePrueba();
  const a = await pedido(db, { correo: 'rosa@example.com', whatsapp: WA_ROSA, iso: T() });
  const b = await pedido(db, { correo: 'rosa.trabajo@example.com', whatsapp: WA_LUIS, iso: T(10) });
  assert.equal(await fusionar(db, b.lead, a.lead, T(20)), true);
  assert.deepEqual(await personaDe(db, b.captura), [a.lead, b.lead]);
  const series = await todas(db, 'SELECT lead_id, detenida_por FROM recurso_secuencias WHERE recurso_id = ?1 ORDER BY lead_id', PLAN);
  assert.deepEqual(series, [{ lead_id: a.lead, detenida_por: null }, { lead_id: b.lead, detenida_por: 'repetida' }]);
  await assert.rejects(db.prepare('UPDATE leads SET fusionado_en = id WHERE id = ?1').bind(a.lead).run(), /CHECK/);
});

// ─── La serie y la entrega ───
// Un mundo con reloj y un envío de mentira. `salidos` son los correos que «salieron»: número, dirección y clave.
function mundo() {
  const m = { db: d1DePrueba(), reloj: T(), salidos: [], falla: false };
  const deps = {
    ahora: () => new Date(m.reloj), pausaMs: 0,
    sendEmail: async (c) => {
      if (m.falla) return false;
      m.salidos.push({ n: Number(/-(-?\d)$/.exec(c.idempotencyKey)[1]), para: c.to, html: c.html });
      return true;
    },
  };
  m.tarea = (iso, solo) => { m.reloj = iso; return procesarCorreos(m.db, { CORREOS_RECURSOS: 'encendido' }, deps, solo); };
  m.numeros = () => m.salidos.map((c) => c.n);
  // Un pedido con su entrega, como lo hará la página: al terminar, la entrega de esa captura sale en el acto.
  m.pedido = async (datos) => {
    const p = await pedido(m.db, datos);
    if (p.enlace) await m.tarea(datos.iso, { capturaId: p.captura });
    return p;
  };
  m.serie = (lead) => una(m.db, 'SELECT * FROM recurso_secuencias WHERE lead_id = ?1', lead);
  return m;
}
const dia = (d) => new Date(venceEl(T(), d)).toISOString(); // a la hora en que toca el correo d de quien pidió en T()

test('serie: empezó en un celular y terminó en otro; una serie, con lo ya enviado', async () => {
  const m = mundo();
  const a = await m.pedido({ correo: 'rosa@example.com', whatsapp: WA_ROSA, iso: T(), termina: false });
  await m.tarea(T(120));
  assert.deepEqual(m.numeros(), [-1], 'el recordatorio de quien no terminó');
  // El otro celular lleva otro correo: la serie cambia de captura y de ficha.
  const b = await m.pedido({ correo: 'rosa.otra@example.com', whatsapp: WA_ROSA, iso: T(150) });
  assert.equal(await n(m.db, 'recurso_secuencias'), 1);
  assert.equal((await m.serie(b.lead)).captura_id, b.captura, 'ahora le escribe al pedido que sí terminó');
  await m.tarea(T(160)); await m.tarea(dia(1)); await m.tarea(dia(1));
  assert.deepEqual(m.numeros(), [-1, 0, 1], 'el recordatorio no se repite');
  assert.match(m.salidos[2].html, new RegExp(`mis-2-dias/${b.enlace}`));
  const filas = await todas(m.db, `SELECT k.numero, k.lead_id, k.captura_id, i.valor FROM recurso_correos k
    JOIN lead_identificadores i ON i.id = k.identificador_id ORDER BY k.id`);
  assert.deepEqual(filas, [
    { numero: -1, lead_id: b.lead, captura_id: a.captura, valor: 'rosa@example.com' },
    { numero: 0, lead_id: b.lead, captura_id: b.captura, valor: 'rosa.otra@example.com' },
    { numero: 1, lead_id: b.lead, captura_id: b.captura, valor: 'rosa.otra@example.com' },
  ], 'cada correo anota de qué captura salió y a qué dirección');
});

test('reemplazo: la serie ya envió y la pasada cambia a una ficha sin serie; la serie va con ella', async () => {
  const m = mundo();
  // Rosa ya tiene ficha por una videollamada directa: no tiene serie del plan.
  const v = await crearCaptura(m.db, { recurso: 'llamada', iso: T() });
  const rosa = await escribirContacto(m.db, v, 'correo', 'rosa@example.com', T());
  const c = await pedido(m.db, { correo: 'rsoa@example.com', iso: T(), termina: false });
  await m.tarea(T(120));
  const antes = await m.serie(c.lead);
  assert.equal(await escribirContacto(m.db, c.captura, 'correo', 'rosa@example.com', T(130)), rosa);
  assert.equal((await m.serie(rosa)).id, antes.id, 'la misma serie, ahora en la ficha de Rosa');
  assert.equal(await n(m.db, 'recurso_correos WHERE lead_id = ?1 AND numero = -1', rosa), 1);
  await m.tarea(T(140));
  assert.deepEqual(m.numeros(), [-1], 'el recordatorio no se repite');
  assert.equal(await n(m.db, "lead_identificadores WHERE valor = 'rsoa@example.com'"), 1, 'la dirección a la que ya se escribió no se borra');
  await sinLlavesRotas(m.db);
});

test('reemplazo: la serie ya envió y la ficha de destino tiene la suya; la de la pasada se detiene', async () => {
  const m = mundo();
  const rosa = await m.pedido({ correo: 'rosa@example.com', whatsapp: WA_ROSA, iso: T() });
  const c = await pedido(m.db, { correo: 'rsoa@example.com', iso: T(), termina: false });
  await m.tarea(T(120));
  assert.equal(await escribirContacto(m.db, c.captura, 'correo', 'rosa@example.com', T(130)), rosa.lead);
  assert.equal((await m.serie(c.lead)).detenida_por, 'repetida');
  assert.equal((await m.serie(rosa.lead)).detenida_por, null);
  assert.equal(await n(m.db, 'recurso_correos WHERE lead_id = ?1 AND numero = -1', c.lead), 1, 'lo ya enviado queda donde estaba');
  await m.tarea(dia(1));
  assert.deepEqual(m.numeros(), [0, -1, 1], 'un solo correo 1');
});

test('menor: la hija pide con el correo de su madre y la serie de la madre sigue', async () => {
  const m = mundo();
  const madre = await m.pedido({ correo: 'rosa@example.com', whatsapp: WA_ROSA, iso: T() });
  const hija = await m.pedido({ nombre: 'Ana', correo: 'rosa@example.com', whatsapp: WA_ROSA, iso: T(10), menor: 1 });
  assert.equal(hija.lead, madre.lead, 'mismo correo: misma ficha');
  assert.equal(hija.enlace, null);
  await m.tarea(dia(1));
  assert.deepEqual(m.numeros(), [0, 1]);
  assert.equal(await n(m.db, 'recurso_correos WHERE captura_id = ?1', hija.captura), 0, 'a la hija no se le escribió');
});

test('menor: si la serie le escribe a la captura de un menor, no sale más', async () => {
  const m = mundo();
  const c = await pedido(m.db, { nombre: 'Ana', correo: 'ana@example.com', iso: T(), termina: false });
  await m.tarea(T(120));
  assert.deepEqual(m.numeros(), [-1], 'el recordatorio sale antes de saber su edad, como hoy');
  await terminar(m.db, c.captura, { menor: 1, iso: T(130) });
  for (let d = 1; d <= 8; d += 1) await m.tarea(dia(d));
  assert.deepEqual(m.numeros(), [-1]);
});

test('baja de otra ficha con el mismo WhatsApp: el envío detiene la serie y no se abre otra', async () => {
  const m = mundo();
  const rosa = await m.pedido({ correo: 'rosa@example.com', whatsapp: WA_ROSA, iso: T() });
  const otra = await m.pedido({ nombre: 'Luis', correo: 'luis@example.com', whatsapp: WA_LUIS, iso: T() });
  await escribirContacto(m.db, otra.captura, 'whatsapp', WA_ROSA, T(5)); // corrige su número: es el de Rosa
  await m.db.prepare('UPDATE leads SET baja_recursos_en = ?2 WHERE id = ?1').bind(rosa.lead, T(6)).run();
  m.salidos.length = 0;
  await m.tarea(dia(1));
  assert.deepEqual(m.numeros(), []);
  assert.equal((await m.serie(otra.lead)).detenida_por, 'baja');
  const c = await pedido(m.db, { correo: 'rosa.mas@example.com', whatsapp: WA_ROSA, iso: T(10), termina: false });
  assert.equal(await abrirSerie(m.db, c.captura, T(12)), false);
  // Tampoco si la baja es de alguien que nunca tuvo una serie.
  const v = await crearCaptura(m.db, { recurso: 'llamada', iso: T(20) });
  const eva = await escribirContacto(m.db, v, 'correo', 'eva@example.com', T(20));
  await m.db.prepare('UPDATE leads SET baja_recursos_en = ?2 WHERE id = ?1').bind(eva, T(21)).run();
  await pedido(m.db, { nombre: 'Eva', correo: 'eva@example.com', iso: T(30) });
  assert.equal(await m.serie(eva), null);
});

test('entrega: una por pedido, no la frena la baja, y no reabre la serie', async () => {
  const m = mundo();
  const a = await m.pedido({ correo: 'rosa@example.com', whatsapp: WA_ROSA, iso: T() });
  await m.db.prepare('UPDATE leads SET baja_recursos_en = ?2 WHERE id = ?1').bind(a.lead, T(5)).run();
  const b = await m.pedido({ correo: 'rosa@example.com', whatsapp: WA_ROSA, iso: T(10) });
  assert.deepEqual(m.numeros(), [0, 0]);
  assert.match(m.salidos[1].html, new RegExp(`mis-2-dias/${b.enlace}`));
  for (let d = 1; d <= 8; d += 1) await m.tarea(dia(d));
  assert.deepEqual(m.numeros(), [0, 0], 'ninguno de la serie');
  assert.equal(await n(m.db, 'recurso_secuencias'), 1);
});

test('entrega: a una dirección no le salen más de 3 correos con enlace en 24 h, contando los reenvíos', async () => {
  const m = mundo();
  const { sha256Hex } = await import('../tokens.mjs');
  const reenvio = async (enviado) => m.db.prepare("INSERT INTO recurso_reenvios (huella, tipo, enviado, creado_en) VALUES (?1, 'reenvio', ?2, ?3)")
    .bind(await sha256Hex('rosa@example.com'), enviado, T()).run();
  await reenvio(1); await reenvio(0); await reenvio(0); // los que no salieron no cuentan
  const pedidos = [];
  for (let i = 0; i < 4; i += 1) pedidos.push(await m.pedido({ correo: 'rosa@example.com', whatsapp: WA_ROSA, iso: T(10 + i) }));
  assert.equal(m.salidos.length, TOPE_ENLACES - 1);
  await m.pedido({ nombre: 'Luis', correo: 'luis@example.com', whatsapp: WA_LUIS, iso: T(20) });
  assert.equal(m.salidos.at(-1).para, 'luis@example.com', 'el tope es por dirección');
  m.salidos.length = 0;
  await m.tarea(T(24 * 60 + 5));
  const cero = m.salidos.filter((c) => c.n === 0);
  assert.equal(cero.length, 1, 'al día siguiente sale solo el pedido más reciente');
  assert.match(cero[0].html, new RegExp(`mis-2-dias/${pedidos[3].enlace}`));
});

test('entrega: si el envío falla se reintenta, y la serie espera a que salga', async () => {
  const m = mundo();
  m.falla = true;
  const a = await m.pedido({ correo: 'rosa@example.com', whatsapp: WA_ROSA, iso: T() });
  assert.equal(await n(m.db, 'recurso_correos'), 0, 'no queda marcada como enviada');
  await m.tarea(dia(1));
  m.falla = false;
  await m.tarea(dia(1));
  assert.deepEqual(m.numeros(), [0], 'primero el enlace, uno por pasada');
  await m.tarea(dia(1));
  assert.deepEqual(m.numeros(), [0, 1]);
  assert.equal(await n(m.db, "recurso_correos WHERE captura_id = ?1 AND estado = 'enviado'", a.captura), 2);
});

test('entrega: pasados los días de reintento ya no sale, y la serie deja de esperarla', async () => {
  const m = mundo();
  await pedido(m.db, { correo: 'rosa@example.com', whatsapp: WA_ROSA, iso: T() });
  await m.tarea(T((DIAS_ENTREGA + 1) * 24 * 60));
  assert.deepEqual(m.numeros(), [1]);
});

test('dos pedidos a la vez de la misma persona abren una sola serie', async () => {
  const m = mundo();
  const datos = { correo: 'rosa@example.com', whatsapp: WA_ROSA, iso: T() };
  const [a, b] = await Promise.all([m.pedido(datos), m.pedido(datos)]);
  assert.equal(a.lead, b.lead);
  assert.equal(await n(m.db, 'recurso_secuencias'), 1);
  assert.deepEqual(m.numeros(), [0, 0], 'cada pedido recibe su enlace');
});

// ─── «Ya pediste tu plan» ───
test('correo tapado: ni el usuario ni el dominio completos', () => {
  assert.equal(taparCorreo('rosa@example.com'), 'ro•••@e•••.com');
  assert.equal(taparCorreo('ana@empresa.com.pe'), 'a•••@e•••.pe');
  for (const roto of ['', null, 'rosa', 'rosa@', 'borrado-7']) assert.equal(taparCorreo(roto), '');
});

test('pedido anterior: el más reciente con plan; una prueba no encuentra a una real, ni se encuentra un correo ya borrado', async () => {
  const db = d1DePrueba();
  await pedido(db, { correo: 'rosa@example.com', whatsapp: WA_ROSA, iso: T() });
  const b = await pedido(db, { correo: 'rosa@example.com', whatsapp: WA_ROSA, iso: T(10) });
  const nueva = async (prueba) => {
    const c = await crearCaptura(db, { prueba, iso: T(20) });
    await escribirContacto(db, c, 'correo', 'rosa@example.com', T(20));
    return c;
  };
  const c = await nueva(0);
  assert.equal((await pedidoAnterior(db, c)).captura_id, b.captura);
  assert.equal(await pedidoAnterior(db, await nueva(1)), null);
  await db.prepare("UPDATE lead_identificadores SET valor = 'borrado-1' WHERE tipo = 'correo' AND es_prueba = 0").run();
  assert.equal(await pedidoAnterior(db, c), null);
});
