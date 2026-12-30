// Hasta dónde llega cada visita en /mis-2-dias/ (30-dic-2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { handleRastreo } from '../handlers/rastreo.mjs';
import { handleLeads } from '../handlers/equipo-leads.mjs';
import { resolverSalto } from './saltos.mjs';
import { TOPE_MEDICION } from './topes.mjs';
import { vigilarPlan } from '../../src/scripts/pasos-plan.js';

const t0 = new Date('2026-12-30T15:00:00Z');
const PROD = 'https://www.ajlnutricion.com';
const mundo = () => ({ db: d1DePrueba(), ahora: () => t0, acceso: async () => ({ ok: true, email: 'equipo@x.pe' }) });
const mandar = (d, cuerpo, sitio = PROD) => handleRastreo(new Request(`${sitio}/api/rastreo`, {
  method: 'POST', headers: { 'User-Agent': 'Mozilla/5.0' }, body: JSON.stringify(cuerpo),
}), {}, d);
const paso = (d, visita, p, sitio) => mandar(d, { visita, evento: 'paso', paso: p }, sitio);
const toque = (d, visita) => mandar(d, { visita, evento: 'boton', boton: 'quiero-mi-plan' });
const filas = async (d) => (await d.db.prepare('SELECT evento, origen, guia_id, pagina, detalle, prueba FROM rastreo_eventos ORDER BY id').all()).results;

test('pasos del plan: solo los de la lista, sin origen ni dirección personal, dentro del cupo de medición', async () => {
  const d = mundo();
  await mandar(d, { visita: 'visita0001', evento: 'paso', paso: 'dia2', origen: 'ig-reel-a-261209', pagina: '/mis-2-dias/EnlacePersonal0001?correo=3', detalle: 'ana@x.pe' });
  await paso(d, 'visita0001', 'otro');
  assert.deepEqual(await filas(d), [{ evento: 'visita', origen: null, guia_id: null, pagina: '/mis-2-dias/', detalle: 'plan:dia2', prueba: 0 }]);
  await d.db.prepare('UPDATE rastreo_dia SET eventos = ?1').bind(TOPE_MEDICION).run();
  await paso(d, 'visita0002', 'abrio');
  assert.equal((await filas(d)).length, 1);
});

test('panel: las cuatro cifras salen de las mismas visitas y sin pruebas', async () => {
  const d = mundo();
  await toque(d, 'antes0001'); // tocó antes de que se midiera la apertura: no entra
  for (const v of ['visita0001', 'visita0002', 'visita0003']) await paso(d, v, 'abrio');
  await paso(d, 'visita0001', 'abrio'); // repetido: la misma visita cuenta una vez
  for (const v of ['visita0001', 'visita0002']) await paso(d, v, 'dia2');
  await paso(d, 'visita0001', 'boton');
  await toque(d, 'visita0001');
  for (const p of ['abrio', 'dia2', 'boton']) await paso(d, 'prueba0001', p, 'https://x.ajl-landing.pages.dev');
  // La marca del correo es otra fila con el mismo código: no suma ni resta.
  await mandar(d, { visita: 'visita0001', evento: 'correo', correo: '0', pagina: '/mis-2-dias/EnlacePersonal0001' });
  const { funnel } = await (await handleLeads(new Request(`${PROD}/api/equipo/leads`), {}, d)).json();
  assert.deepEqual(funnel.pasos.find((g) => g.pagina === 'Su plan de 2 días').pasos.map((p) => p.n), [3, 2, 1, 1]);
  assert.equal(funnel.correos.find((c) => c.correo === '0').visitas, 1);
  assert.equal(resolverSalto(`${PROD}/mis-2-dias/Ab3_x-9?correo=0`).destino, '/mis-2-dias/?e=Ab3_x-9&correo=0');
});

// Navegador de mentira: el observador avisa cuando la prueba lo dice.
function pantalla(estado = 'visible') {
  const vistos = [], oyentes = {}, observados = new Map();
  const doc = { visibilityState: estado, addEventListener: (t, f) => { oyentes[t] = f; }, removeEventListener: (t) => { delete oyentes[t]; } };
  class Observador {
    constructor(f) { this.f = f; }
    observe(el) { observados.set(el, this); }
    disconnect() { for (const [el, o] of observados) if (o === this) observados.delete(el); }
  }
  const boton = { addEventListener: (_t, f) => { oyentes.click = f; } };
  const segundoDia = {};
  const entra = (el) => observados.get(el)?.f([{ isIntersecting: true }]);
  const montar = (extra) => vigilarPlan({ segundoDia, boton, doc, Observador, anotar: (p) => vistos.push(p), alTocar: () => vistos.push('toco'), ...extra });
  return { doc, oyentes, vistos, segundoDia, boton, entra, montar };
}

test('navegador: cada paso se anota cuando entra en pantalla', () => {
  const p = pantalla();
  p.montar();
  assert.deepEqual(p.vistos, ['abrio']);
  p.entra(p.segundoDia);
  assert.deepEqual(p.vistos, ['abrio', 'abrio', 'dia2']); // anotarPasoPlan quita los repetidos
  p.entra(p.segundoDia);
  assert.equal(p.vistos.length, 3, 'ya no lo vigila');
  p.oyentes.click();
  assert.deepEqual(p.vistos.slice(3), ['abrio', 'dia2', 'boton', 'toco']);
});

test('navegador: con la pestaña oculta no se cuenta nada hasta que se muestra', () => {
  const p = pantalla('hidden');
  p.montar();
  p.entra(p.boton);
  p.oyentes.visibilitychange();
  assert.deepEqual(p.vistos, []);
  p.doc.visibilityState = 'visible';
  p.oyentes.visibilitychange();
  assert.deepEqual(p.vistos, ['abrio']);
  p.doc.visibilityState = 'hidden';
  p.entra(p.segundoDia);
  assert.deepEqual(p.vistos, ['abrio']);
});

test('navegador: saltar directo al botón cuenta el segundo día; sin observador, apertura y toque', () => {
  const a = pantalla();
  a.montar();
  a.entra(a.boton);
  assert.deepEqual(a.vistos, ['abrio', 'abrio', 'dia2', 'boton']);
  const b = pantalla();
  b.montar({ Observador: null });
  assert.deepEqual(b.vistos, ['abrio']);
});
