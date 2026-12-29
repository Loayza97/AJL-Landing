import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { handleGuias, handleOrigen } from './equipo-guias.mjs';

const t0 = new Date('2026-12-10T15:00:00Z');
function deps(acceso = { ok: true, admin: false, email: 'romi@x.pe' }) {
  return { db: d1DePrueba(), ahora: () => t0, acceso: async () => acceso };
}
const req = (ruta, metodo = 'GET', cuerpo) => new Request(`https://www.ajlnutricion.com${ruta}`, {
  method: metodo, headers: { 'Content-Type': 'application/json' }, ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}) });
const GUIA = { id: 'snacks-de-cine', titulo: 'Snacks de cine', promesa: '7 opciones', enlace: 'https://drive.google.com/x' };

test('sin sesión: 401 en guías y resultados', async () => {
  const d = deps({ ok: false });
  assert.equal((await handleGuias(req('/api/equipo/guias'), {}, d)).status, 401);
  assert.equal((await handleOrigen(req('/api/equipo/origen'), {}, d)).status, 401);
});

test('crear, listar y apagar una guía', async () => {
  const d = deps();
  assert.equal((await handleGuias(req('/api/equipo/guias', 'POST', GUIA), {}, d)).status, 200);
  assert.equal((await handleGuias(req('/api/equipo/guias', 'POST', { ...GUIA, titulo: 'Snacks', activa: false }), {}, d)).status, 200);
  const r = await (await handleGuias(req('/api/equipo/guias'), {}, d)).json();
  assert.deepEqual(r.guias.map((g) => [g.id, g.titulo, g.activa]), [['snacks-de-cine', 'Snacks', false]]);
});

test('guía con nombre corto o enlace inválido: 400', async () => {
  const d = deps();
  assert.equal((await handleGuias(req('/api/equipo/guias', 'POST', { ...GUIA, id: 'Snacks de cine' }), {}, d)).status, 400);
  assert.equal((await handleGuias(req('/api/equipo/guias', 'POST', { ...GUIA, enlace: 'http://x.pe' }), {}, d)).status, 400);
  assert.equal((await handleGuias(req('/api/equipo/guias', 'POST', { ...GUIA, enlace: 'javascript:alert(1)' }), {}, d)).status, 400);
});

test('resultados: periodo por defecto de 30 días en hora de Lima', async () => {
  const r = await (await handleOrigen(req('/api/equipo/origen'), {}, deps())).json();
  assert.deepEqual(r.periodo, { desde: '2026-11-11', hasta: '2026-12-10' });
  assert.deepEqual(r.filas, []);
});

test('CSV de personas: WhatsApp como texto y fórmulas neutralizadas', async () => {
  const d = deps();
  await d.db.prepare(`INSERT INTO guia_registros (visita, guia_id, origen, estado, paso, nombre, whatsapp, prueba, creado_en, actualizado_en)
    VALUES ('v1aaaa', 'snacks', 'ig-a-261210', 'completa', 'whatsapp', '=HYPERLINK(1)', '+51987654321', 0, ?1, ?1)`).bind(t0.toISOString()).run();
  const r = await handleOrigen(req('/api/equipo/origen?csv=1'), {}, d);
  const txt = await r.text();
  assert.match(r.headers.get('Content-Disposition'), /personas-guias-/);
  assert.ok(txt.includes("'=HYPERLINK(1)"));
  assert.ok(txt.includes('\t51987654321'));
});

test('quitar de novedades y borrar datos: 403 si no es súper usuario', async () => {
  const d = deps();
  assert.equal((await handleOrigen(req('/api/equipo/origen', 'POST', { accion: 'borrar_datos', whatsapp: '987654321' }), {}, d)).status, 403);
  const admin = deps({ ok: true, admin: true, email: 'ale@x.pe' });
  const r = await handleOrigen(req('/api/equipo/origen', 'POST', { accion: 'borrar_datos', whatsapp: '987654321' }), {}, admin);
  assert.equal(r.status, 200);
  assert.equal((await handleOrigen(req('/api/equipo/origen', 'POST', { accion: 'otra' }), {}, admin)).status, 400);
});

test('guía tipo lista (la clase): sin enlace; un archivo sigue exigiendo https', async () => {
  const d = deps();
  const CLASE = { id: 'clase-arma-tu-plan', tipo: 'lista', titulo: 'Clase', promesa: 'Lista de interesados' };
  assert.equal((await handleGuias(req('/api/equipo/guias', 'POST', CLASE), {}, d)).status, 200);
  assert.equal((await handleGuias(req('/api/equipo/guias', 'POST', { ...GUIA, tipo: 'archivo', enlace: '' }), {}, d)).status, 400);
  assert.equal((await handleGuias(req('/api/equipo/guias', 'POST', { ...GUIA, tipo: 'otro' }), {}, d)).status, 400);
  const r = await (await handleGuias(req('/api/equipo/guias'), {}, d)).json();
  assert.deepEqual(r.guias.map((g) => [g.id, g.tipo, g.enlace]), [['clase-arma-tu-plan', 'lista', '']]);
});
