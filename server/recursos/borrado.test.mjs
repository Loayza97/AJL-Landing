// Borrar los datos de una persona: a pedido (borrarLead y la guía docs/legal/plantilla-respuesta-arco.md) y el borrado
// automático, que está bloqueado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { sha256Hex } from '../tokens.mjs';
import { borrarLead, borrarRecursos, borrarMenorAlMomento } from './borrado.mjs';
import { aceptar, escribirContacto, fusionar, personaDe } from './leads.mjs';
import { procesarCorreos, quitarSerieRepetida } from './correos.mjs';
import { pedido, WA_ROSA, WA_LUIS } from './pedido-de-prueba.mjs';

const t0 = new Date('2026-12-28T15:00:00Z');
const en = (dias) => new Date(t0.getTime() + dias * 86400000);
const iso = t0.toISOString();
const una = (db, sql, ...p) => db.prepare(sql).bind(...p).first();
const todas = async (db, sql, ...p) => (await db.prepare(sql).bind(...p).all()).results;
const n = async (db, desde, ...p) => (await una(db, `SELECT COUNT(*) AS n FROM ${desde}`, ...p)).n;
const sinLlavesRotas = async (db) => assert.deepEqual(await todas(db, 'PRAGMA foreign_key_check'), []);
const TABLAS = ['leads', 'lead_identificadores', 'capturas', 'lead_permisos', 'recurso_plan_dos_dias', 'recurso_precalificacion',
  'videollamadas', 'recurso_secuencias', 'recurso_correos', 'recurso_reenvios'];

// Rosa con algo en cada tabla, y Luis, que en su formulario escribió el WhatsApp de Rosa.
async function mundo() {
  const db = d1DePrueba();
  const rosa = await pedido(db, { correo: 'rosa@example.com', whatsapp: WA_ROSA, iso });
  const luis = await pedido(db, { nombre: 'Luis', correo: 'luis@example.com', whatsapp: WA_ROSA, iso });
  await procesarCorreos(db, { CORREOS_RECURSOS: 'encendido' }, { ahora: () => t0, pausaMs: 0, sendEmail: async () => true });
  for (const p of [rosa, luis]) await aceptar(db, p.captura, 'novedades', { version: 'v', texto: 't', iso });
  const pre = await una(db, `INSERT INTO recurso_precalificacion (clave, captura_id, empezo_en, actualizado_en) VALUES ('k', ?1, ?2, ?2) RETURNING id`, rosa.captura, iso);
  await db.prepare(`INSERT INTO videollamadas (lead_id, captura_id, precal_id, inicio_utc, fin_utc, evento_id, creado_en, actualizado_en)
    VALUES (?1, ?2, ?3, '2026-12-29T15:00:00.000Z', '2026-12-29T15:30:00.000Z', 'ev-1', ?4, ?4)`).bind(rosa.lead, rosa.captura, pre.id, iso).run();
  // Dos canceladas: a una el calendario no le borró el evento.
  for (const [evento, pendiente] of [['ev-2', 1], ['ev-3', 0]]) {
    await db.prepare(`INSERT INTO videollamadas (lead_id, captura_id, inicio_utc, fin_utc, estado, evento_id, calendario_pendiente, creado_en, actualizado_en)
      VALUES (?1, ?2, '2026-12-28T15:00:00.000Z', '2026-12-28T15:30:00.000Z', 'cancelada', ?3, ?4, ?5, ?5)`).bind(rosa.lead, rosa.captura, evento, pendiente, iso).run();
  }
  for (const c of ['rosa@example.com', 'luis@example.com']) {
    await db.prepare('INSERT INTO recurso_reenvios (huella, enviado, creado_en) VALUES (?1, 1, ?2)').bind(await sha256Hex(c), iso).run();
  }
  return { db, rosa, luis };
}

test('a pedido: borra todo lo de la ficha; el contacto que otra tiene anotado se vacía y esa pasada sigue entera', async () => {
  const { db, rosa, luis } = await mundo();
  const r = await borrarLead(db, rosa.lead, en(1));
  assert.deepEqual(r, { existia: true, porCancelar: [{ id: 1, evento_id: 'ev-1' }, { id: 2, evento_id: 'ev-2' }], vaciados: 1, conservada: true });
  assert.equal(await n(db, "lead_identificadores WHERE valor LIKE '%rosa%' OR valor LIKE '%000001'"), 0);
  assert.deepEqual(await una(db, 'SELECT nombre, baja_token, anonimizado_en FROM leads WHERE id = ?1', rosa.lead),
    { nombre: null, baja_token: null, anonimizado_en: en(1).toISOString() });
  // De Luis no se fue nada; de Rosa no quedó nada.
  for (const t of ['capturas', 'recurso_plan_dos_dias', 'recurso_correos', 'lead_permisos', 'recurso_reenvios']) assert.equal(await n(db, t), 1, t);
  for (const t of ['videollamadas', 'recurso_precalificacion', 'recurso_secuencias']) assert.equal(await n(db, t), 0, t);
  assert.ok((await una(db, 'SELECT whatsapp_id FROM capturas WHERE id = ?1', luis.captura)).whatsapp_id);
  assert.deepEqual(await personaDe(db, luis.captura), [rosa.lead, luis.lead]);
  await sinLlavesRotas(db);
});

test('a pedido: si nadie más usa sus contactos la ficha desaparece; una ficha que no existe no hace nada', async () => {
  const db = d1DePrueba();
  const eva = await pedido(db, { nombre: 'Eva', correo: 'eva@example.com', whatsapp: WA_LUIS, iso });
  assert.deepEqual(await borrarLead(db, 999, t0), { existia: false, porCancelar: [], vaciados: 0, conservada: false });
  assert.equal((await borrarLead(db, eva.lead, t0)).conservada, false);
  for (const t of TABLAS) assert.equal(await n(db, t), 0, t);
  // Vuelve a pedir después: es alguien nuevo.
  assert.ok((await pedido(db, { correo: 'eva@example.com', iso })).enlace);
});

test('a pedido: una ficha con otra unida a ella queda vacía hasta que se borre también la otra', async () => {
  const db = d1DePrueba();
  const a = await pedido(db, { correo: 'rosa@example.com', iso });
  const b = await pedido(db, { correo: 'rosa.trabajo@example.com', iso });
  await fusionar(db, b.lead, a.lead, iso);
  assert.equal((await borrarLead(db, a.lead, t0)).conservada, true);
  assert.equal((await borrarLead(db, b.lead, t0)).conservada, false);
  assert.equal((await borrarLead(db, a.lead, t0)).conservada, false);
  assert.equal(await n(db, 'leads'), 0);
});

// Rosa ya tenía su plan. Vuelve, escribe mal el correo, le sale el recordatorio a esa dirección y lo corrige: la
// equivocada queda en otra ficha, con su nombre.
async function mundoConErrata() {
  const w = await mundo();
  const { db } = w;
  const otra = await pedido(db, { nombre: 'Rosa', correo: 'rosaa@example.com', termina: false, iso });
  await procesarCorreos(db, { CORREOS_RECURSOS: 'encendido' }, { ahora: () => new Date(t0.getTime() + 3 * 3600e3), pausaMs: 0, sendEmail: async () => true });
  await db.prepare('INSERT INTO recurso_reenvios (huella, enviado, creado_en) VALUES (?1, 1, ?2)').bind(await sha256Hex('rosaa@example.com'), iso).run();
  assert.equal(await escribirContacto(db, otra.captura, 'correo', 'rosa@example.com', iso), w.rosa.lead);
  await quitarSerieRepetida(db, otra.captura, iso);
  assert.equal((await una(db, 'SELECT nombre FROM leads WHERE id = ?1', otra.lead)).nombre, 'Rosa', 'la ficha suelta');
  return { ...w, suelta: otra.lead };
}

test('a pedido: se va también la ficha que dejó un correo mal escrito, y no la de otra persona', async () => {
  const { db, rosa, luis, suelta } = await mundoConErrata();
  assert.equal((await borrarLead(db, luis.lead, t0)).existia, true);
  assert.equal(await n(db, 'leads WHERE id = ?1', suelta), 1, 'borrar a Luis no la toca');
  await borrarLead(db, rosa.lead, t0);
  assert.equal(await n(db, 'leads WHERE id = ?1', suelta), 0);
  assert.equal(await n(db, "lead_identificadores WHERE valor LIKE '%rosa%'"), 0);
  assert.equal(await n(db, "leads WHERE nombre = 'Rosa'"), 0);
  assert.equal(await n(db, 'recurso_reenvios'), 0);
  await sinLlavesRotas(db);

  // Si después otra persona pidió su plan con esa dirección, la ficha ya es suya.
  const b = await mundoConErrata();
  const ajena = await pedido(b.db, { nombre: 'Rosaura', correo: 'rosaa@example.com', iso });
  assert.equal(ajena.lead, b.suelta);
  await borrarLead(b.db, b.rosa.lead, t0);
  assert.equal(await n(b.db, "lead_identificadores WHERE valor = 'rosaa@example.com'"), 1);
  assert.equal(await n(b.db, 'recurso_plan_dos_dias WHERE captura_id = ?1', ajena.captura), 1);
  await sinLlavesRotas(b.db);
});

test('la guía para responder a quien pide borrar sus datos hace lo mismo que borrarLead', async () => {
  const guia = readFileSync(new URL('../../docs/legal/plantilla-respuesta-arco.md', import.meta.url), 'utf8');
  const parte = guia.slice(guia.indexOf('### «Tu plan de 2 días»'), guia.indexOf('## Paso 4'));
  assert.doesNotMatch(parte, /\bpersonas\b|lista_clase|persona_id/);
  const [buscar, sueltas, agenda, borrar] = [...parte.matchAll(/```sql\n([\s\S]*?)```/g)].map((m) => m[1]);
  const a = await mundoConErrata();
  const b = await mundoConErrata();
  const quien = (sql, id = b.rosa.lead) => sql.replace('correo@pedido.com', 'rosa@example.com').replace('+51900000000', '+00000000001').replace(/\bID\b/g, String(id));
  assert.deepEqual([...new Set((await todas(b.db, quien(buscar))).map((r) => r.id))], [b.rosa.lead], 'la suelta no sale en la búsqueda');
  const otras = await todas(b.db, quien(sueltas));
  assert.deepEqual(otras.map((r) => [r.id, r.valor]), [[b.suelta, 'rosaa@example.com']]);
  assert.deepEqual((await todas(b.db, quien(agenda))).map((r) => r.evento_id), ['ev-1', 'ev-2']);
  for (const [id, correo] of [[b.rosa.lead, 'rosa@example.com'], ...otras.map((r) => [r.id, r.valor])]) {
    const huella = await sha256Hex(correo);
    for (const x of borrar.split(';').map((y) => y.trim()).filter(Boolean)) await b.db.prepare(quien(x, id).replace('HUELLA', huella)).run();
  }
  await borrarLead(a.db, a.rosa.lead, t0);
  // Se compara todo menos lo que nace al azar y la hora.
  const foto = async (db) => {
    const f = {};
    for (const t of TABLAS) {
      f[t] = (await todas(db, `SELECT * FROM ${t} ORDER BY id`)).map((r) => {
        for (const k of ['clave', 'enlace', 'enlace_gestion', 'baja_token', 'anonimizado_en', 'actualizado_en']) if (r[k] != null) r[k] = 'x';
        return r;
      });
    }
    return f;
  };
  assert.deepEqual(await foto(b.db), await foto(a.db));
  assert.equal((await todas(b.db, quien(buscar))).length, 0, 'la búsqueda final no encuentra nada');
  await sinLlavesRotas(b.db);
});

// ─── El automático ───
// 27-dic-2026: bloqueado en el código.
const ENCENDIDO = { BORRADO_RECURSOS: 'encendido', BORRAR_MENORES: 'encendido' };
async function tres() {
  const db = d1DePrueba();
  const ana = await pedido(db, { nombre: 'Ana', correo: 'ana@example.com', whatsapp: WA_ROSA, iso });
  const nina = await pedido(db, { nombre: 'Lía', correo: 'lia@example.com', whatsapp: WA_LUIS, menor: 1, iso });
  const parcial = await pedido(db, { nombre: 'Eva', correo: 'eva@example.com', termina: false, iso });
  await db.prepare("UPDATE capturas SET origen = 'ig-story-plan-261224'").run();
  return { db, ana, nina, parcial };
}

test('automático bloqueado: aunque se enciendan los interruptores, solo cuenta y no borra nada', async () => {
  const { db, nina } = await tres();
  const foto = async () => JSON.stringify(await Promise.all(TABLAS.map((t) => todas(db, `SELECT * FROM ${t} ORDER BY id`))));
  const antes = await foto();
  const r = await borrarRecursos(db, ENCENDIDO, en(400));
  assert.deepEqual(r, { borrado: 'ensayo', menores: 'ensayo', sinTerminar: 1, terminadas: 2, precalSueltas: 0, menoresBorrados: 1 });
  assert.equal(await borrarMenorAlMomento(db, ENCENDIDO, nina.captura, t0), false);
  assert.equal(await foto(), antes, 'no borra ni anonimiza nada');
});

// Cómo borraría sin el bloqueo. Se comprueban poniendo BORRADO_PERMITIDO = true a mano.
test.skip('automático permitido: 30 días sin terminar, 12 meses terminado, menores aparte', async () => {
  const { db } = await tres();
  await borrarRecursos(db, { BORRADO_RECURSOS: 'encendido' }, en(31));
  assert.equal(await n(db, 'capturas'), 2);
  assert.equal(await n(db, "leads WHERE nombre = 'Eva'"), 0, 'la ficha que quedó vacía se va');
  assert.ok((await una(db, 'SELECT nombre FROM capturas WHERE menor = 1')).nombre, 'menores: apagado, no se tocan');
  await borrarRecursos(db, ENCENDIDO, en(400));
  const filas = await todas(db, 'SELECT nombre, correo_id, whatsapp_id, nacimiento, origen FROM capturas');
  assert.equal(filas.length, 2);
  for (const f of filas) assert.deepEqual(f, { nombre: null, correo_id: null, whatsapp_id: null, nacimiento: null, origen: 'ig-story-plan-261224' });
  for (const t of ['lead_identificadores', 'recurso_plan_dos_dias', 'leads WHERE anonimizado_en IS NULL']) assert.equal(await n(db, t), 0, t);
  await sinLlavesRotas(db);
});

test.skip('automático permitido: los datos del menor se borran en el acto', async () => {
  const { db, nina } = await tres();
  assert.equal(await borrarMenorAlMomento(db, ENCENDIDO, nina.captura, t0), true);
  assert.deepEqual(await una(db, 'SELECT nombre, correo_id, whatsapp_id, menor FROM capturas WHERE id = ?1', nina.captura),
    { nombre: null, correo_id: null, whatsapp_id: null, menor: 1 });
  assert.equal(await n(db, "lead_identificadores WHERE valor = 'lia@example.com'"), 0);
});
