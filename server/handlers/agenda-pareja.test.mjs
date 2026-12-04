// Plan Parejas: link de pareja para las citas siguientes (tarea 9). Datos inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';
import { sha256Hex } from '../tokens.mjs';
import * as sus from '../suscripciones/repo.mjs';
import { condicionesSuscripcion } from '../suscripciones/calculo.mjs';
import { handleAgendaLink, handleAgendaHoras, handleAgendaDni, handleAgendaConfirmar } from './agenda.mjs';
import * as agenda from '../agenda/repo.mjs';
import { handleLinks, handleLinksReactivar, handleLinksBorrar } from './equipo-links.mjs';

const t0 = new Date('2026-10-05T15:00:00Z'); // lunes 10:00 en Lima
const env = { PUBLIC_SITE_URL: 'https://www.ajlnutricion.com', NOTIFICATION_EMAIL: 'equipo@x.pe' };
// El mismo deps() de agenda.test.mjs, más el acceso del equipo.
function deps(extra = {}) {
  const correos = [];
  const eventos = [];
  return {
    db: d1DePrueba(), nutricionistas, ahora: () => t0, correos, eventos, acceso: async () => ({ ok: true, email: 'romi@x.pe' }),
    sendEmail: async (m) => { correos.push(m); return true; },
    google: { listarEventos: async () => [], crearEvento: async (e) => { eventos.push(e); return { id: `ev${eventos.length}`, meet: e.modalidad === 'video' ? `https://meet/${eventos.length}` : null }; } },
    ...extra,
  };
}
const get = (ruta) => new Request(`https://x.test${ruta}`);
const post = (ruta, cuerpo) => new Request(`https://x.test${ruta}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });

// Compra de pareja ya hecha: Ana (rA, orden 1) y Beto (rB, orden 2), primera sesión el 1-oct.
// mensual: con suscripción (madre m1) de `personas` personas.
async function compra(d, { mensual = true, personas = 2 } = {}) {
  const cliente = (id, nombres, email, dni) => d.db.prepare(
    `INSERT INTO clientes (id, nombre, nombres, apellido_paterno, email, whatsapp, dni, tipo_documento, creado_en)
     VALUES (?1, ?2 || ' Prueba', ?2, 'Prueba', ?3, '+51999000111', ?4, 'dni', ?5)`).bind(id, nombres, email, dni, t0.toISOString()).run();
  await cliente('c1', 'Ana', 'ana@x.pe', '40000001');
  await cliente('c2', 'Beto', 'beto@x.pe', '40000002');
  const reserva = (id, orden, clienteId) => d.db.prepare(
    `INSERT INTO reservas (id, token, producto, duracion_meses, monto_centimos, peso_tope, nutricionista_id, inicio_utc, fin_utc, duracion_min, fecha_lima,
       modalidad, estado, creado_en, actualizado_en, cliente_id, pareja_id, pareja_orden, forma_pago)
     VALUES (?1, ?2, 'pareja_constancia', 3, 0, 1, 'nico', ?3, ?4, 60, '2026-10-01', 'presencial', 'confirmada', ?5, ?5, ?6, 'rA', ?7, ?8)`,
  ).bind(id, `t${id}`, `2026-10-01T1${4 + orden}:00:00Z`, `2026-10-01T1${5 + orden}:00:00Z`, '2026-09-30T15:00:00Z', clienteId, orden,
    mensual ? 'mensual' : 'completo').run();
  await reserva('rA', 1, 'c1');
  await reserva('rB', 2, 'c2');
  if (!mensual) return;
  const c = condicionesSuscripcion('pareja_constancia', 3, personas);
  await sus.crear(d.db, { id: 'm1', token: 'tm', reserva_id: 'rA', nombre: 'Ana Prueba', email: 'ana@x.pe', dni: '40000001', whatsapp: '999000111',
    producto: 'pareja_constancia', duracion_meses: 3, cuota_centimos: c.cuota_centimos, precio_mes_centimos: c.precio_mes_centimos, precio_3m_centimos: null,
    estado: 'activa', cobros_aprobados: 1, mp_preapproval_id: 'pre1', personas, creado_en: '2026-09-30T15:00:00Z' });
}

const crearLinkPareja = (d, o = {}) => handleLinks(post('/api/equipo/links', { tipo: 'c30v', plan: 'pareja_constancia:3', cita: '4', pareja_de: 'rA', ...o }), env, d);
async function conLinkPareja(d, o) {
  const r = await (await crearLinkPareja(d, o)).json();
  assert.equal(r.ok, true, JSON.stringify(r));
  return { ...r, token: new URL(r.url).searchParams.get('l') };
}
const links = async (d) => (await d.db.prepare('SELECT * FROM links_agenda ORDER BY sus_clave, rowid').all()).results;
const confirmar = (d, l, o = {}) => handleAgendaConfirmar(post('/api/agenda/confirmar',
  { l, inicio: '2026-10-06T22:00:00Z', modalidad: 'video', ...o }), env, d);

test('crear link de pareja: dos filas y un solo token a la vista', async () => {
  const d = deps();
  await compra(d);
  const res = await crearLinkPareja(d);
  assert.equal(res.status, 200);
  const cuerpo = await res.json();
  const token = new URL(cuerpo.url).searchParams.get('l');
  const filas = await links(d);
  assert.equal(filas.length, 2);
  const [a, b] = filas;
  assert.ok(a.pareja_grupo && a.pareja_grupo === b.pareja_grupo);
  assert.deepEqual([a.cliente_id, b.cliente_id], ['c1', 'c2']);
  assert.deepEqual([a.sus_clave, b.sus_clave], ['s:m1:1', 's:m1:2']);
  assert.deepEqual([a.tipo, b.tipo, a.plan, b.plan, a.cita, b.cita], ['c30v', 'c30v', 'pareja_constancia:3', 'pareja_constancia:3', '4', '4']);
  // La URL abre la fila 1; la 2 tiene otro hash y su token no sale en la respuesta.
  assert.equal(a.token_hash, await sha256Hex(token));
  assert.notEqual(b.token_hash, a.token_hash);
  assert.equal(cuerpo.id, a.id);
  assert.equal(JSON.stringify(cuerpo).match(/\/agenda\/\?l=/g).length, 1);
  // Sin suscripción (pago completo) también se puede, sin clave de «Por agendar».
  const e = deps();
  await compra(e, { mensual: false });
  assert.equal((await crearLinkPareja(e)).status, 200);
  assert.deepEqual((await links(e)).map((l) => l.sus_clave), [null, null]);
  // Una reserva que no es la 1 de una pareja: 404.
  assert.equal((await crearLinkPareja(e, { pareja_de: 'rB' })).status, 404);
});

test('link de pareja desde una cita que agendó otro link de pareja: 409 y no se crea nada', async () => {
  const d = deps();
  await compra(d);
  const { token } = await conLinkPareja(d);
  assert.equal((await confirmar(d, token)).status, 200);
  const deLink = await d.db.prepare("SELECT id FROM reservas WHERE producto = 'link_c30v' AND pareja_orden = 1").first();
  const antes = (await links(d)).length;
  const res = await crearLinkPareja(d, { pareja_de: deLink.id });
  assert.equal(res.status, 409, await res.clone().text());
  assert.match((await res.json()).error, /compra en la web/);
  assert.equal((await links(d)).length, antes);
});

test('link de pareja desde una compra cancelada: 409; desde la confirmada o la pagada sin hora, sí', async () => {
  const d = deps();
  await compra(d);
  await d.db.prepare("UPDATE reservas SET estado = 'cancelada' WHERE id IN ('rA', 'rB')").run();
  const res = await crearLinkPareja(d);
  assert.equal(res.status, 409);
  assert.equal((await links(d)).length, 0);
  await d.db.prepare("UPDATE reservas SET estado = 'pagada_sin_hora' WHERE id IN ('rA', 'rB')").run();
  assert.equal((await crearLinkPareja(d)).status, 200);
  await d.db.prepare("UPDATE reservas SET estado = 'confirmada' WHERE id IN ('rA', 'rB')").run();
  assert.equal((await crearLinkPareja(d)).status, 200);
});

test('abrir link de pareja: sin paso de DNI y con los dos nombres', async () => {
  const d = deps();
  await compra(d);
  const { token } = await conLinkPareja(d);
  const r = await (await handleAgendaLink(get(`/api/agenda/link?l=${token}`), env, d)).json();
  assert.equal(r.estado, 'sin_usar');
  assert.equal(r.pareja, true);
  assert.deepEqual(r.nombres, ['Ana', 'Beto']);
  assert.equal(r.tipo.id, 'c30v');
});

test('horas c30v de pareja: bloques de 1 h en punto, virtuales', async () => {
  const d = deps();
  await compra(d);
  const { token } = await conLinkPareja(d);
  const r = await (await handleAgendaHoras(get(`/api/agenda/horas?l=${token}&desde=2026-10-06&dias=1&modalidad=video`), env, d)).json();
  const horas = r.dias[0].horas.map((h) => h.hora);
  assert.ok(horas.length > 0);
  assert.ok(horas.every((h) => h.endsWith(':00')), JSON.stringify(horas));
  assert.ok(horas.includes('17:00'), JSON.stringify(horas));
  // 13:00 no: la segunda media hora cae en el almuerzo (13:30).
  assert.ok(!horas.includes('13:00'), JSON.stringify(horas));
  assert.equal((await handleAgendaHoras(get(`/api/agenda/horas?l=${token}&desde=2026-10-06&dias=1&modalidad=presencial`), env, d)).status, 400);
});

test('confirmar: dos citas de 30 min seguidas (17:00 y 17:30), cada una con su cliente, y los dos links usados', async () => {
  const d = deps();
  await compra(d);
  const { token } = await conLinkPareja(d);
  // Sin dni ni datos.
  const res = await confirmar(d, token);
  assert.equal(res.status, 200, await res.clone().text());
  const v = await res.json();
  assert.equal(v.pareja, true);
  assert.equal(v.duracion_min, 30);
  const { results: rs } = await d.db.prepare("SELECT * FROM reservas WHERE producto = 'link_c30v' ORDER BY inicio_utc").all();
  assert.equal(rs.length, 2);
  const [a, b] = rs;
  assert.deepEqual([a.inicio_utc, a.fin_utc, b.inicio_utc, b.fin_utc], ['2026-10-06T22:00:00Z', '2026-10-06T22:30:00Z', '2026-10-06T22:30:00Z', '2026-10-06T23:00:00Z']);
  assert.deepEqual([a.cliente_id, b.cliente_id], ['c1', 'c2']);
  assert.deepEqual([a.estado, b.estado], ['confirmada', 'confirmada']);
  assert.deepEqual([a.pareja_id, b.pareja_id, a.pareja_orden, b.pareja_orden], [a.id, a.id, 1, 2]);
  assert.equal(a.nutricionista_id, b.nutricionista_id);
  assert.deepEqual([a.modalidad, b.modalidad], ['video', 'video']);
  const [la, lb] = await links(d);
  assert.ok(la.usado_en && lb.usado_en);
  assert.deepEqual([la.reserva_id, lb.reserva_id], [a.id, b.id]);
  assert.deepEqual([a.link_id, b.link_id], [la.id, lb.id]);
  // Cada cita con sus avisos, como una de link individual: su evento con su invitado y su correo.
  assert.deepEqual(d.eventos.map((e) => e.invitado.email), ['ana@x.pe', 'beto@x.pe']);
  assert.deepEqual(d.eventos.map((e) => [e.inicioUtc, e.finUtc]), [['2026-10-06T22:00:00Z', '2026-10-06T22:30:00Z'], ['2026-10-06T22:30:00Z', '2026-10-06T23:00:00Z']]);
  assert.deepEqual(d.correos.map((c) => c.to).filter((t) => typeof t === 'string').sort(), ['ana@x.pe', 'beto@x.pe']);
  assert.deepEqual(v.citas.map((c) => c.nombre), ['Ana', 'Beto']);
  // El link abierto ya muestra la cita.
  const l = await (await handleAgendaLink(get(`/api/agenda/link?l=${token}`), env, d)).json();
  assert.equal(l.estado, 'agendado');
});

test('confirmar un bloque con la segunda media hora ocupada: 409 y los links siguen sin usar', async () => {
  const d = deps();
  await compra(d);
  const { token } = await conLinkPareja(d);
  // Cita de otra persona con cada nutricionista justo en la segunda media hora del bloque.
  for (const n of nutricionistas) {
    await d.db.prepare(`INSERT INTO reservas (id, token, producto, duracion_meses, monto_centimos, peso_tope, nutricionista_id, inicio_utc, fin_utc,
      duracion_min, fecha_lima, modalidad, estado, creado_en, actualizado_en) VALUES (?1, ?1, 'link_c30v', 0, 0, 0, ?2, '2026-10-06T22:30:00Z',
      '2026-10-06T23:00:00Z', 30, '2026-10-06', 'video', 'confirmada', 'x', 'x')`).bind(`o-${n.id}`, n.id).run();
  }
  const r = await confirmar(d, token);
  assert.equal(r.status, 409);
  assert.deepEqual((await links(d)).map((l) => l.usado_en), [null, null]);
  // La base también lo impide aunque el motor no lo viera: el cruce se revisa sobre el bloque entero (una cita de
  // 22:40 a 23:10 no choca con ningún índice único, solo con la segunda media hora).
  await d.db.prepare(`INSERT INTO reservas (id, token, producto, duracion_meses, monto_centimos, peso_tope, nutricionista_id, inicio_utc, fin_utc,
    duracion_min, fecha_lima, modalidad, estado, creado_en, actualizado_en) VALUES ('o8', 'o8', 'link_c30v', 0, 0, 0, 'nico', '2026-10-08T22:40:00Z',
    '2026-10-08T23:10:00Z', 30, '2026-10-08', 'video', 'confirmada', 'x', 'x')`).run();
  const [la, lb] = await links(d);
  const res = await agenda.agendarParejaConLink(d.db, { linkA: la.id, linkB: lb.id, reservaA: { id: 'xa', token: 'xa' }, reservaB: { id: 'xb', token: 'xb' },
    tipoId: 'c30v', inicio: '2026-10-08T22:00:00Z', modalidad: 'video', nutricionista_id: 'nico', minutosCadaUno: 30, ahora: t0, tope: 9999, topeNutri: 9999 });
  assert.equal(res, 'ocupada');
  assert.equal((await d.db.prepare("SELECT COUNT(*) AS n FROM reservas WHERE id IN ('xa', 'xb')").first()).n, 0);
  // Y los topes cuentan el bloque completo (60 min): con 59 libres no entra.
  const { n: usados } = await d.db.prepare("SELECT COALESCE(SUM(duracion_min), 0) AS n FROM reservas WHERE fecha_lima = '2026-10-07' AND estado = 'confirmada'").first();
  const res2 = await agenda.agendarParejaConLink(d.db, { linkA: la.id, linkB: lb.id, reservaA: { id: 'ya', token: 'ya' }, reservaB: { id: 'yb', token: 'yb' },
    tipoId: 'c30v', inicio: '2026-10-07T22:00:00Z', modalidad: 'video', nutricionista_id: 'nico', minutosCadaUno: 30, ahora: t0, tope: usados + 59, topeNutri: 9999 });
  assert.equal(res2, 'tope');
  // Paso de DNI: un link de pareja no lo tiene.
  assert.equal((await handleAgendaDni(post('/api/agenda/dni', { l: token, dni: '40000001' }), env, d)).status, 400);
});

test('segundo uso del link → 410', async () => {
  const d = deps();
  await compra(d);
  const { token } = await conLinkPareja(d);
  assert.equal((await confirmar(d, token)).status, 200);
  assert.equal((await confirmar(d, token, { inicio: '2026-10-07T22:00:00Z' })).status, 410);
  assert.equal((await handleAgendaHoras(get(`/api/agenda/horas?l=${token}&desde=2026-10-07&dias=1&modalidad=video`), env, d)).status, 410);
  assert.equal((await d.db.prepare("SELECT COUNT(*) AS n FROM reservas WHERE producto = 'link_c30v'").first()).n, 2);
});

test('link de pareja cuando una persona ya salió → 409', async () => {
  const d = deps();
  await compra(d, { personas: 1 });
  const r = await crearLinkPareja(d);
  assert.equal(r.status, 409);
  assert.equal((await r.json()).error, 'Esta pareja ya no va junta: usa links individuales.');
  assert.equal((await links(d)).length, 0);
});

test('reactivar y borrar mueven las dos filas', async () => {
  const d = deps();
  await compra(d);
  const { id } = await conLinkPareja(d);
  // Ocho días después, los dos vencieron: reactivar uno reactiva los dos.
  const tarde = { ...d, ahora: () => new Date(t0.getTime() + 8 * 86400000) };
  const r = await handleLinksReactivar(post('/api/equipo/links-reactivar', { id }), env, tarde);
  assert.equal(r.status, 200);
  const { vence_en } = await r.json();
  assert.deepEqual((await links(d)).map((l) => l.vence_en), [vence_en, vence_en]);
  assert.ok((await links(d)).every((l) => l.reactivado_en));
  // Borrar uno borra los dos.
  assert.equal((await handleLinksBorrar(post('/api/equipo/links-borrar', { id }), env, d)).status, 200);
  assert.equal((await links(d)).length, 0);
  // Con el link usado no se borra ninguno.
  const { id: id2, token } = await conLinkPareja(d);
  assert.equal((await confirmar(d, token)).status, 200);
  assert.equal((await handleLinksBorrar(post('/api/equipo/links-borrar', { id: id2 }), env, d)).status, 409);
  assert.equal((await links(d)).length, 2);
});

test('lista de links del panel: la pareja es una sola fila, con el nombre de la otra persona, y se cuenta una vez', async () => {
  const d = deps();
  await compra(d);
  await crearLinkPareja(d);
  await agenda.crearLink(d.db, { id: 'solo', tokenHash: 'h-solo', tipo: 'c30v', creadoPor: 'romi@x.pe', ahora: t0, plan: 'constancia:3', cita: '2' });
  const j = await (await handleLinks(get('/api/equipo/links?periodo=todo'), env, d)).json();
  assert.equal(j.filas.length, 2);
  assert.equal(j.conteos.todos, 2);
  assert.equal(j.conteos.sin_usar, 2);
  const par = j.filas.find((f) => f.pareja);
  assert.ok(par);
  assert.equal(j.filas.filter((f) => !f.pareja).length, 1);
  assert.equal(Object.hasOwn(j.filas.find((f) => !f.pareja), 'pareja'), false);
});

test('lista de suscripciones: la fila hija trae el nombre de quien salió y la madre sus datos de traspaso', async () => {
  const d = deps();
  await compra(d);
  await sus.crearHija(d.db, { madreId: 'm1', id: 'h1', token: 'th1', reservaId: 'rB', cobros: 1, cuota: 10000, precioMes: 10000, precio3m: null, penalidad: 0, ahora: t0 }).run();
  await d.db.prepare("UPDATE suscripciones SET traspaso_estado = 'pendiente', traspaso_limite = '2026-10-20T15:00:00Z', personas = 1 WHERE id = 'm1'").run();
  const { handleEquipoSuscripciones } = await import('./equipo-suscripciones.mjs');
  const j = await (await handleEquipoSuscripciones(get('/api/equipo/suscripciones?filtro=todas'), env, d)).json();
  const hija = j.filas.find((f) => f.id === 'h1');
  const madre = j.filas.find((f) => f.id === 'm1');
  assert.equal(hija.pareja_de, 'm1');
  assert.equal(hija.persona, 'Beto Prueba');
  assert.deepEqual([madre.traspaso_estado, madre.traspaso_limite, Object.hasOwn(madre, 'persona')], ['pendiente', '2026-10-20T15:00:00Z', false]);
});

// «Agendar» desde «Por agendar»: una pareja intacta no recibe links sueltos (rompería el bloque, el día y la nutricionista).
const agendarSuelto = (d, sus, o = {}) => handleLinks(post('/api/equipo/links', { tipo: 'c30v', plan: 'pareja_constancia:3', cita: '4', sus, ...o }), env, d);

test('«Agendar» de una persona de una pareja intacta: 409 y no se crea ningún link', async () => {
  const d = deps();
  await compra(d);
  for (const clave of ['s:m1:1', 's:m1:2']) {
    const res = await agendarSuelto(d, clave);
    assert.equal(res.status, 409);
    assert.match((await res.json()).error, /va junta.*Link de pareja/);
  }
  assert.equal((await links(d)).length, 0);
});

test('«Agendar» tras una salida: quien salió y quien sigue sí pueden recibir su link', async () => {
  const d = deps();
  await compra(d);
  await sus.crearHija(d.db, { madreId: 'm1', id: 'h1', token: 'th1', reservaId: 'rB', cobros: 1, cuota: 10000, precioMes: 10000, precio3m: null, penalidad: 0, ahora: t0 }).run();
  await d.db.prepare("UPDATE suscripciones SET personas = 1 WHERE id = 'm1'").run();
  assert.equal((await agendarSuelto(d, 's:m1:1')).status, 200); // la que sigue
  assert.equal((await agendarSuelto(d, 's:m1:2')).status, 200); // quien salió
  assert.deepEqual((await links(d)).map((l) => l.sus_clave), ['s:m1:1', 's:m1:2']);
});

test('«Agendar» de una suscripción individual sigue igual', async () => {
  const d = deps();
  await compra(d);
  await d.db.prepare("UPDATE reservas SET pareja_id = NULL, pareja_orden = NULL").run();
  await d.db.prepare("UPDATE suscripciones SET producto = 'constancia', personas = 1 WHERE id = 'm1'").run();
  const res = await handleLinks(post('/api/equipo/links', { tipo: 'c30v', plan: 'constancia:3', cita: '2', sus: 's:m1' }), env, d);
  assert.equal(res.status, 200, JSON.stringify(await res.json()));
});
