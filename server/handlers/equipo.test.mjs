import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';
import { handleEquipoReservas, handleEquipoContactado, handleEquipoExcel } from './equipo.mjs';

const ahora = () => new Date('2026-10-12T20:00:00Z');
const dentro = async () => ({ ok: true, email: 'romi@x.pe' });
const fuera = async () => ({ ok: false });

async function base() {
  const db = d1DePrueba();
  const cliente = (id, nombre, email, extra = '') => db.prepare(
    `INSERT INTO clientes (id, nombre, nombres, apellido_paterno, apellido_materno, tipo_documento, dni, fecha_nacimiento, whatsapp, email, creado_en)
     VALUES (?1, ?2, ?2, 'Pérez', NULL, 'dni', '01234567', '1990-05-04', '+51987654321', ?3, 'x')`,
  ).bind(id, nombre, email).run();
  const reserva = (id, cli, estado, retencion, inicio) => db.prepare(
    `INSERT INTO reservas (id, token, cliente_id, producto, duracion_meses, monto_centimos, peso_tope, nutricionista_id, inicio_utc, fecha_lima,
       modalidad, estado, retencion_hasta, creado_en, actualizado_en)
     VALUES (?1, ?1, ?2, 'constancia', 3, 108000, 1, 'nico', ?5, '2026-10-20', 'video', ?3, ?4, '2026-10-10T00:00:00Z', 'x')`,
  ).bind(id, cli, estado, retencion, inicio).run();
  await cliente('c1', 'Ana', 'ana@x.pe');
  await cliente('c2', '=HYPERLINK("x")', 'mal@x.pe');
  await cliente('c3', 'Luis', 'luis@x.pe');
  await reserva('pagada', 'c1', 'confirmada', null, '2026-10-20T15:00:00Z');
  await db.prepare("INSERT INTO pagos (id, reserva_id, mp_payment_id, estado, monto_centimos, metodo, creado_en) VALUES ('p', 'pagada', '9', 'approved', 108000, 'visa', '2026-10-11T22:00:00Z')").run();
  await reserva('nopago', 'c2', 'expirada', '2026-10-11T10:00:00Z', '2026-10-20T16:00:00Z');
  await reserva('viejo', 'c3', 'expirada', '2026-09-01T10:00:00Z', '2026-09-05T16:00:00Z');
  return db;
}
const get = (ruta) => new Request(`https://x.test${ruta}`);
const post = (cuerpo) => new Request('https://x.test/api/equipo/contactado', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });

test('equipo: sin acceso, 401 y no se lee nada', async () => {
  const deps = { db: { prepare() { throw new Error('no debía leer'); } }, ahora, nutricionistas, acceso: fuera };
  for (const r of [await handleEquipoReservas(get('/api/equipo/reservas'), {}, deps), await handleEquipoExcel(get('/api/equipo/excel'), {}, deps),
    await handleEquipoContactado(post({ id: 'x', contactado: true }), {}, deps)]) assert.equal(r.status, 401);
});

test('equipo: lista pagadas y no pagadas de los últimos 30 días, con sus datos', async () => {
  const deps = { db: await base(), ahora, nutricionistas, acceso: dentro };
  const d = await (await handleEquipoReservas(get('/api/equipo/reservas'), {}, deps)).json();
  assert.equal(d.email, 'romi@x.pe');
  assert.deepEqual(d.pagadas.map((r) => [r.id, r.nombre, r.dni, r.pagado_en, r.metodo, r.nutricionista, r.titulo]),
    [['pagada', 'Ana', '01234567', '2026-10-11T22:00:00Z', 'visa', 'Nico', '2 sesiones al mes · 3 meses']]);
  assert.deepEqual(d.no_pagadas.map((r) => r.id), ['nopago']);
  assert.equal(d.no_pagadas[0].contactado_en, null);
});

test('equipo: marcar y desmarcar contactado guarda quién y cuándo', async () => {
  const db = await base();
  const deps = { db, ahora, nutricionistas, acceso: dentro };
  assert.equal((await handleEquipoContactado(post({ id: 'nopago', contactado: true }), {}, deps)).status, 200);
  let r = await db.prepare("SELECT contactado_en, contactado_por FROM reservas WHERE id = 'nopago'").first();
  assert.deepEqual(r, { contactado_en: '2026-10-12T20:00:00.000Z', contactado_por: 'romi@x.pe' });
  await handleEquipoContactado(post({ id: 'nopago', contactado: false }), {}, deps);
  r = await db.prepare("SELECT contactado_en, contactado_por FROM reservas WHERE id = 'nopago'").first();
  assert.deepEqual(r, { contactado_en: null, contactado_por: null });
  assert.equal((await handleEquipoContactado(post({ id: 'no-existe', contactado: true }), {}, deps)).status, 404);
  assert.equal((await handleEquipoContactado(post({ id: 'nopago' }), {}, deps)).status, 400);
});

test('equipo: Excel (CSV) con los dos grupos, sin fórmulas inyectables y con números como texto', async () => {
  const deps = { db: await base(), ahora, nutricionistas, acceso: dentro };
  const r = await handleEquipoExcel(get('/api/equipo/excel'), {}, deps);
  assert.match(r.headers.get('Content-Type'), /text\/csv/);
  assert.match(r.headers.get('Content-Disposition'), /reservas-ajl-2026-10-12\.csv/);
  const bytes = new Uint8Array(await r.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xEF, 0xBB, 0xBF], 'BOM para que Excel lea las tildes');
  const texto = new TextDecoder().decode(bytes);
  assert.ok(texto.startsWith('sep=,\r\n'));
  assert.ok(texto.includes('Pagó'));
  assert.ok(texto.includes('No pagó'));
  assert.ok(!texto.includes(',=HYPERLINK') && !texto.includes(',"=HYPERLINK'), 'fórmula neutralizada');
  assert.ok(texto.includes("\"'=HYPERLINK(\"\"x\"\")\""));
  assert.ok(texto.includes('\t01234567'), 'documento con cero inicial queda como texto');
});

test('equipo: las citas agendadas con link no aparecen en «Pagaron»', async () => {
  const db = await base();
  await db.prepare("UPDATE reservas SET link_id = 'L1' WHERE id = 'pagada'").run();
  const deps = { db, ahora, nutricionistas, acceso: dentro };
  const d = await (await handleEquipoReservas(get('/api/equipo/reservas'), {}, deps)).json();
  assert.deepEqual(d.pagadas, []);
});

test('equipo: la respuesta dice si quien entró es súper usuario', async () => {
  const db = await base();
  const d = await (await handleEquipoReservas(get('/api/equipo/reservas'), {}, { db, ahora, nutricionistas, acceso: dentro })).json();
  assert.equal(d.admin, false);
  const admin = async () => ({ ok: true, email: 'ale@x.pe', admin: true });
  const a = await (await handleEquipoReservas(get('/api/equipo/reservas'), {}, { db, ahora, nutricionistas, acceso: admin })).json();
  assert.equal(a.admin, true);
});

test('equipo: «No pagaron» trae el último intento de pago con su motivo real y n.º de operación', async () => {
  const db = await base();
  await db.prepare("INSERT INTO pagos (id, reserva_id, mp_payment_id, estado, monto_centimos, metodo, creado_en, detalle) VALUES ('p1', 'nopago', '111', 'rejected', 108000, 'visa', '2026-10-11T09:00:00Z', 'cc_rejected_insufficient_amount')").run();
  await db.prepare("INSERT INTO pagos (id, reserva_id, mp_payment_id, estado, monto_centimos, metodo, creado_en, detalle) VALUES ('p2', 'nopago', '222', 'rejected', 108000, 'visa', '2026-10-11T09:30:00Z', 'cc_rejected_high_risk')").run();
  const deps = { db, ahora, nutricionistas, acceso: dentro };
  const d = await (await handleEquipoReservas(get('/api/equipo/reservas'), {}, deps)).json();
  const f = d.no_pagadas[0];
  assert.deepEqual([f.intento_estado, f.intento_detalle, f.intento_id], ['rejected', 'cc_rejected_high_risk', '222']);
});

async function parejaPagada(db) {
  const cli = (id, nombre) => db.prepare(
    `INSERT INTO clientes (id, nombre, nombres, apellido_paterno, tipo_documento, dni, fecha_nacimiento, whatsapp, email, creado_en)
     VALUES (?1, ?2, ?2, 'Gómez', 'dni', '07654321', '1990-05-04', '+51987654321', ?3, 'x')`).bind(id, nombre, `${id}@x.pe`).run();
  await cli('cpa', 'Rosa'); await cli('cpb', 'Marco');
  const res = (id, cli, orden) => db.prepare(
    `INSERT INTO reservas (id, token, cliente_id, producto, duracion_meses, monto_centimos, peso_tope, nutricionista_id, inicio_utc, fecha_lima,
       modalidad, estado, creado_en, actualizado_en, pareja_id, pareja_orden)
     VALUES (?1, ?1, ?2, 'pareja_constancia', 3, 97500, 1, 'nico', ?4, '2026-10-21', 'video', 'confirmada', '2026-10-10T00:00:00Z', 'x', 'pa', ?3)`)
    .bind(id, cli, orden, orden === 1 ? '2026-10-21T15:00:00Z' : '2026-10-21T16:00:00Z').run();
  await res('pa', 'cpa', 1); await res('pb', 'cpb', 2);
  await db.prepare("INSERT INTO pagos (id, reserva_id, mp_payment_id, estado, monto_centimos, metodo, creado_en) VALUES ('ppa', 'pa', '8', 'approved', 195000, 'yape', '2026-10-11T23:00:00Z')").run();
}

test('equipo: una pareja pagada da dos filas de S/975 con su pago, el título del plan y la otra persona', async () => {
  const db = await base();
  await parejaPagada(db);
  const deps = { db, ahora, nutricionistas, acceso: dentro };
  const d = await (await handleEquipoReservas(get('/api/equipo/reservas'), {}, deps)).json();
  const pareja = d.pagadas.filter((r) => r.id === 'pa' || r.id === 'pb').sort((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(pareja.map((r) => [r.id, r.monto_centimos, r.pagado_en, r.metodo, r.titulo, r.pareja]), [
    ['pa', 97500, '2026-10-11T23:00:00Z', 'yape', 'Plan Parejas · Constancia, 3 meses', { orden: 1, con: 'Marco' }],
    ['pb', 97500, '2026-10-11T23:00:00Z', 'yape', 'Plan Parejas · Constancia, 3 meses', { orden: 2, con: 'Rosa' }],
  ]);
});

test('Excel del panel: dos filas que suman el pago', async () => {
  const db = await base();
  await parejaPagada(db);
  const r = await handleEquipoExcel(get('/api/equipo/excel'), {}, { db, ahora, nutricionistas, acceso: dentro });
  const filas = (await r.text()).split('\r\n').filter((l) => l.startsWith('Pagó,') && l.includes('Plan Parejas'));
  assert.equal(filas.length, 2);
  const montos = filas.map((l) => Number(l.match(/"Plan Parejas · Constancia, 3 meses",([\d.]+),/)[1]));
  assert.deepEqual(montos, [975, 975]);
  assert.equal(montos[0] + montos[1], 1950);
});

test('las individuales no cambian en la lista de pagadas ni en el Excel', async () => {
  const db = await base();
  const sin = await (await handleEquipoReservas(get('/api/equipo/reservas'), {}, { db, ahora, nutricionistas, acceso: dentro })).json();
  assert.equal(Object.hasOwn(sin.pagadas[0], 'pareja'), false);
  assert.deepEqual(Object.keys(sin.pagadas[0]).sort(), ['id', 'estado', 'producto', 'duracion_meses', 'monto_centimos', 'inicio_utc', 'modalidad', 'nutricionista_id',
    'forma_pago', 'creado_en', 'retencion_hasta', 'contactado_en', 'contactado_por', 'nombre', 'nombres', 'apellido_paterno', 'apellido_materno', 'tipo_documento',
    'dni', 'fecha_nacimiento', 'whatsapp', 'email', 'paciente_es_pagador', 'pagador_nombres', 'pagador_apellido_paterno', 'pagador_apellido_materno',
    'pagador_tipo_documento', 'pagador_documento', 'pagador_fecha_nacimiento', 'pagado_en', 'metodo', 'titulo', 'etiqueta', 'nutricionista', 'pasarela'].sort());
  const csv = await (await handleEquipoExcel(get('/api/equipo/excel'), {}, { db, ahora, nutricionistas, acceso: dentro })).text();
  assert.ok(csv.includes('Pagó,2026-10-11 17:00,Ana,Pérez,,DNI,\t01234567,1990-05-04,\t51987654321,ana@x.pe,2 sesiones al mes · 3 meses,1080.00,visa,'));
});

test('paga otra persona: el Excel dice quién y su fecha de nacimiento; si paga el paciente, van vacías', async () => {
  const db = await base();
  const cliente = await db.prepare("SELECT id FROM clientes WHERE nombres = 'Ana'").first();
  const lineas = async () => (await (await handleEquipoExcel(get('/api/equipo/excel'), {}, { db, ahora, nutricionistas, acceso: dentro })).text()).split('\r\n');
  const suya = (ls) => ls.find((l) => l.startsWith('Pagó,') && l.includes(',Ana,Pérez,'));
  assert.ok((await lineas()).some((l) => l.endsWith('Contactado por,Paga otra persona,Fecha de nacimiento de quien paga,Pasarela')));
  assert.ok(suya(await lineas()).endsWith(',,,Mercado Pago'));
  await db.prepare("UPDATE clientes SET paciente_es_pagador = 0, pagador_nombres = 'Carmen', pagador_apellido_paterno = 'Rojas', pagador_fecha_nacimiento = '1985-02-03' WHERE id = ?1").bind(cliente.id).run();
  assert.ok(suya(await lineas()).endsWith(',Carmen Rojas,1985-02-03,Mercado Pago'));
});

test('equipo: las filas y el Excel dicen la pasarela; vacía si fue por transferencia', async () => {
  const db = await base();
  const deps = { db, ahora, nutricionistas, acceso: dentro };
  const ver = async () => {
    const d = await (await handleEquipoReservas(get('/api/equipo/reservas'), {}, deps)).json();
    const csv = (await (await handleEquipoExcel(get('/api/equipo/excel'), {}, deps)).text()).trim().split('\r\n').slice(2);
    return { filas: [d.pagadas[0].pasarela, d.no_pagadas[0].pasarela], csv: csv.map((l) => l.split(',').at(-1)) };
  };
  assert.deepEqual(await ver(), { filas: ['mercadopago', 'mercadopago'], csv: ['Mercado Pago', 'Mercado Pago'] });
  await db.prepare("UPDATE reservas SET pasarela = 'culqi'").run();
  assert.deepEqual(await ver(), { filas: ['culqi', 'culqi'], csv: ['Culqi', 'Culqi'] });
  await db.prepare("UPDATE pagos SET metodo = 'transferencia'").run();
  await db.prepare("UPDATE reservas SET forma_pago = 'transferencia' WHERE id = 'nopago'").run();
  assert.deepEqual((await ver()).csv, ['', '']);
});
