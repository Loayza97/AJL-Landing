import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { COMPLETA_SEIS } from '../../src/data/completa-seis.js';
import { plans } from '../../src/data/plans.js';
import { condicionesSuscripcion, penalidadAlCancelar } from './calculo.mjs';
import { cotizar } from '../reservas/catalogo.mjs';
import { citasDePlan, citasDeCobros, productosDeTipo, duracionesDeProducto, etiquetaPlan, planValido } from '../agenda/opciones.mjs';
import { filasPorAgendar } from './citas.mjs';
import * as sus from './repo.mjs';
import { handleEquipoSuscripciones } from '../handlers/equipo-suscripciones.mjs';
import { handleSuscripcionLink } from '../handlers/suscripciones.mjs';

const t0 = new Date('2026-12-28T15:00:00Z');
const env = { PUBLIC_SITE_URL: 'https://www.ajlnutricion.com', SUSCRIPCIONES_ABIERTAS: '1' };
const post = (ruta, b) => new Request(`https://x.test${ruta}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });

test('cuotas de 230, 290 y 426, y con los 3 primeros meses suman el paquete de 6', () => {
  assert.deepEqual(COMPLETA_SEIS.map((c) => [c.id, c.cuota]), [['completa6_acompanamiento', 230], ['completa6_constancia', 290], ['completa6_transformacion', 426]]);
  for (const c of COMPLETA_SEIS) {
    const total = (n) => plans[c.plan].programs.find((g) => g.months === n).totalSoles;
    assert.equal(total(3) + c.cuota * 3, total(6));
  }
});

test('3 cobros; otra duración no existe; la web pública no lo cotiza', () => {
  const c = condicionesSuscripcion('completa6_constancia', 3);
  assert.equal(c.cuota_centimos, 29000);
  assert.equal(c.cobros, 3);
  assert.equal(c.titulo, '2 sesiones al mes · completa tus 6 meses · pago mensual');
  for (const m of [1, 6]) assert.equal(condicionesSuscripcion('completa6_constancia', m), null);
  for (const p of ['completa6_basico', 'completa6_']) assert.equal(condicionesSuscripcion(p, 3), null);
  for (const f of ['completo', 'mensual']) assert.equal(cotizar('completa6_constancia', 3, f), null);
});

test('si cancela antes, la diferencia con el mes a mes de los meses de la renovación', () => {
  const s = { ...condicionesSuscripcion('completa6_constancia', 3) };
  assert.deepEqual([0, 1, 2, 3].map((n) => penalidadAlCancelar({ ...s, cobros_aprobados: n })), [0, 15000, 30000, 0]);
});

test('citas: las del mes, sin la evaluación del primer mes', () => {
  assert.deepEqual(COMPLETA_SEIS.map((c) => citasDePlan(`${c.id}:3`).length), [3, 6, 12]);
  assert.deepEqual([0, 1, 2, 3].map((n) => citasDeCobros('completa6_constancia:3', n)), [0, 2, 4, 6]);
  assert.deepEqual(duracionesDeProducto('completa6_constancia').map((d) => d.id), ['3']);
  assert.equal(planValido('completa6_constancia:6'), false);
  assert.equal(etiquetaPlan('completa6_constancia:3'), 'Completa 6 meses Constancia, 3 meses');
  assert.ok(!productosDeTipo('c30v').some((p) => p.id === 'completa6_acompanamiento'));
});

test('del panel al pago: crea el link, el paciente lo ve y Mercado Pago recibe 3 cobros de 290', async () => {
  const pedidos = [];
  const deps = { db: d1DePrueba(), ahora: () => t0, acceso: async () => ({ ok: true, email: 'equipo@x.pe' }),
    mp: { crearSuscripcion: async (p) => { pedidos.push(p); return { planId: 'plan1', init_point: 'https://mp.test/1' }; } } };
  const j = await (await handleEquipoSuscripciones(post('/api/equipo/suscripciones', { nombre: 'Lucía Ramos', producto: 'completa6_constancia', meses: 3 }), env, deps)).json();
  assert.equal(j.cuota_centimos, 29000);
  const l = new URL(j.url).searchParams.get('l');
  const visto = await (await handleSuscripcionLink(new Request(`https://x.test/api/suscripciones/link?l=${l}`), env, deps)).json();
  assert.equal(visto.cuota_centimos, 29000);
  assert.equal(visto.cobros, 3);
  const r = await handleSuscripcionLink(post('/api/suscripciones/link', { l, email: 'lucia@x.pe', tipo_documento: 'dni', documento: '12345678', whatsapp: '+51900000000', acepto: true }), env, deps);
  assert.equal(r.status, 200);
  assert.equal(pedidos[0].cuotaCentimos, 29000);
  assert.equal(pedidos[0].cobros, 3);
});

test('«Por agendar»: el primer cobro de la renovación pide 2 citas', async () => {
  const db = d1DePrueba();
  await sus.crear(db, { id: 'r', token: 'r', producto: 'completa6_constancia', duracion_meses: 3, cuota_centimos: 29000, precio_mes_centimos: 44000,
    estado: 'activa', cobros_aprobados: 1, nombre: 'Lucía', dni: '12345678', creado_en: t0.toISOString() });
  const [f] = await filasPorAgendar(db, t0, { todas: true });
  assert.equal(f.dadas, 2);
  assert.equal(f.faltan, 2);
});
