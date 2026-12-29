import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { handleLeads } from './equipo-leads.mjs';
import { borrarLead } from '../recursos/borrado.mjs';
import { darDeBaja, fusionar } from '../recursos/leads.mjs';
import { handlePlanDosDias } from './plan-dos-dias.mjs';
import { handleQuieroMiPlan } from './quiero-mi-plan.mjs';
import { PREGUNTAS } from '../../src/data/precalificacion.js';

const RESPUESTAS = PREGUNTAS.map((p) => [p.id, p.opciones[0].id ?? p.opciones[0].valor ?? p.opciones[0][0]]);

const t0 = new Date('2026-12-25T15:00:00Z');
const PROD = 'https://www.ajlnutricion.com';
const PREVIEW = 'https://recurso-plan-2-dias.ajl-landing.pages.dev';
const deps = (ok = true) => ({ db: d1DePrueba(), ahora: () => t0, acceso: async () => ({ ok, email: 'equipo@x.pe' }) });
const ver = (d, sitio = PROD) => handleLeads(new Request(`${sitio}/api/equipo/leads`), {}, d);

async function persona(d, sitio, nombre, { plan = false, correo, whatsapp = '987654321', novedades = false } = {}) {
  const h = async (c) => (await handlePlanDosDias(new Request(`${sitio}/api/plan-2-dias`, { method: 'POST', body: JSON.stringify(c) }), {}, d)).json();
  const base = { accion: 'paso', visita: 'v1234567', o: 'ig-reel-x-261225' };
  const { clave } = await h({ ...base, paso: 'email', nombre, valor: correo ?? `${nombre.toLowerCase()}@example.com`, consentimiento: true, novedades });
  if (!plan) return;
  await h({ ...base, clave, paso: 'whatsapp', valor: whatsapp, codigo: 'PE' });
  await h({ ...base, clave, paso: 'reto', valor: 'calle' });
  await h({ accion: 'calcular', clave, sexo: 'mujer', peso: '75', talla: '160', nacimiento: '1991-05-10', actividad: 'sentado' });
}

test('leads: sin sesión no se ve nada', async () => {
  const r = await ver(deps(false));
  assert.equal(r.status, 401);
  assert.equal((await r.json()).leads, undefined);
});

test('leads: paso, video y detalle; en producción sin pruebas ni borrados', async () => {
  const d = deps();
  await persona(d, PROD, 'Ana', { plan: true });
  await persona(d, PROD, 'Beto');
  await persona(d, PREVIEW, 'Prueba');
  await persona(d, PROD, 'Borrada');
  await borrarLead(d.db, (await d.db.prepare("SELECT id FROM leads WHERE nombre = 'Borrada'").first()).id, t0);
  const { leads } = await (await ver(d)).json();
  assert.deepEqual(leads.map((l) => [l.nombre, l.paso, l.video]).sort(), [['Ana', 'plan', 'ig-reel-x-261225'], ['Beto', 'empezo', 'ig-reel-x-261225']]);
  const ana = leads.find((l) => l.nombre === 'Ana');
  assert.deepEqual([ana.detalle.peso, ana.detalle.talla, ana.detalle.edad, ana.novedades, ana.prueba], [75, 160, 35, false, false]);
  const enPrueba = (await (await ver(d, PREVIEW)).json()).leads;
  assert.equal(enPrueba.find((l) => l.nombre === 'Prueba').prueba, true);
  assert.ok(!enPrueba.some((l) => l.nombre === 'Borrada'));
});

test('leads: agendar pesa más que la lista y el presupuesto', async () => {
  const d = deps();
  await persona(d, PROD, 'Ana', { plan: true });
  const t = t0.toISOString();
  await d.db.prepare("INSERT INTO recurso_precalificacion (clave, captura_id, presupuesto, empezo_en, actualizado_en) VALUES ('c', 1, 'mas600', ?1, ?1)").bind(t).run();
  await d.db.prepare("INSERT INTO videollamadas (lead_id, captura_id, inicio_utc, fin_utc, creado_en, actualizado_en) VALUES (1, 1, '2026-12-28T15:00:00.000Z', '2026-12-28T15:30:00.000Z', ?1, ?1)").bind(t).run();
  const [l] = (await (await ver(d)).json()).leads;
  assert.deepEqual([l.paso, l.presupuesto, l.videollamada], ['agendo', 'Más de S/600', '2026-12-28T15:00:00.000Z']);
});

test('leads: lo que responde desde el botón del correo 7 sale en su ficha', async () => {
  const d = deps();
  await persona(d, PROD, 'Ana', { plan: true });
  const { enlace } = await d.db.prepare('SELECT enlace FROM recurso_plan_dos_dias').first();
  const q = async (c) => (await handleQuieroMiPlan(new Request(`${PROD}/api/quiero-mi-plan`, { method: 'POST', body: JSON.stringify(c) }), {}, d)).json();
  const { clave } = await q({ accion: 'empezar', e: enlace, desde: 'correo-7' });
  for (const [pregunta, valor] of RESPUESTAS) await q({ accion: 'responder', clave, pregunta, valor });
  const [ana] = (await (await ver(d)).json()).leads;
  assert.equal(ana.paso, 'presupuesto');
  assert.ok(ana.presupuesto);
});

test('leads: resumen por día y video, con las visitas de quien no dejó datos; en producción sin pruebas ni robots', async () => {
  const d = deps();
  const visitar = (sitio, v, o, ua = 'Mozilla/5.0') => handlePlanDosDias(new Request(`${sitio}/api/plan-2-dias?v=${v}${o ? `&o=${o}` : ''}`, { headers: { 'User-Agent': ua } }), {}, d);
  await visitar(PROD, 'visita0001', 'ig-reel-x-261225');
  await visitar(PROD, 'visita0002', 'ig-reel-x-261225');
  await visitar(PROD, 'visita0003', null);
  await visitar(PROD, 'visita0004', null, 'facebookexternalhit');
  await visitar(PREVIEW, 'visita0005', null);
  await persona(d, PROD, 'Ana', { plan: true });
  await persona(d, PROD, 'Beto');
  const { resumen } = await (await ver(d)).json();
  assert.deepEqual(resumen.map((f) => [f.dia, f.origen, f.visitas, f.empezaron, f.planes]), [
    ['2026-12-25', 'ig-reel-x-261225', 2, 2, 1],
    ['2026-12-25', null, 1, 0, 0],
  ]);
});

test('leads: el ID de ManyChat guardado en la pasada sale en la tarjeta', async () => {
  const d = deps();
  await persona(d, PROD, 'Ana');
  await d.db.prepare("UPDATE capturas SET manychat_id = '123456789'").run();
  assert.equal((await (await ver(d)).json()).leads[0].manychat, '123456789');
});

test('leads: se cuenta por personas: dos pasadas con el mismo correo son una tarjeta y una en el resumen', async () => {
  const d = deps();
  await persona(d, PROD, 'Ana', { plan: true });
  await persona(d, PROD, 'Ana');
  const r = await (await ver(d)).json();
  assert.deepEqual(r.leads.map((l) => [l.nombre, l.paso, l.detalle.peso, l.whatsapp]), [['Ana', 'plan', 75, '+51987654321']]);
  assert.deepEqual(r.resumen.map((f) => [f.empezaron, f.planes]), [[1, 1]]);
  assert.deepEqual(r.revisar, []);
});

test('leads: un contacto de otra ficha sale en la lista por revisar y no une; al unirlas a mano deja de salir', async () => {
  const d = deps();
  await persona(d, PROD, 'Ana', { plan: true });
  await persona(d, PROD, 'Rosa', { plan: true });
  const antes = await (await ver(d)).json();
  assert.equal(antes.leads.length, 2);
  assert.deepEqual(antes.revisar.map((x) => [x.tipo, x.contacto, x.nombre, x.otraFicha]), [['whatsapp', '+51987654321', 'Rosa', 'Ana']]);
  await fusionar(d.db, 2, 1, t0.toISOString());
  const despues = await (await ver(d)).json();
  assert.deepEqual([despues.leads.length, despues.revisar.length, despues.resumen[0].empezaron], [1, 0, 1]);
});

test('leads: la baja de novedades de quien comparte el WhatsApp también se ve', async () => {
  const d = deps();
  await persona(d, PROD, 'Ana', { plan: true, novedades: true });
  await persona(d, PROD, 'Rosa', { plan: true, novedades: true });
  const marcas = async () => Object.fromEntries((await (await ver(d)).json()).leads.map((l) => [l.nombre, l.novedades]));
  assert.deepEqual(await marcas(), { Ana: true, Rosa: true });
  const { baja_token } = await d.db.prepare('SELECT baja_token FROM leads WHERE id = 1').first();
  await darDeBaja(d.db, baja_token, 'novedades', new Date(t0.getTime() + 1000).toISOString());
  assert.deepEqual(await marcas(), { Ana: false, Rosa: false });
});
