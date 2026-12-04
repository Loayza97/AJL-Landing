import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';
import { handleHoras, contexto, libresDeBloque } from './reservas.mjs';
import * as repo from '../reservas/repo.mjs';

const t0 = new Date('2026-10-05T15:00:00Z');
const env = { PUBLIC_SITE_URL: 'https://www.ajlnutricion.com', NOTIFICATION_EMAIL: 'equipo@x.pe', MP_WEBHOOK_SECRET: 'sec', RESUMEN_TOKEN: 'tok', SUSCRIPCIONES_ABIERTAS: '1' };
function deps(extra = {}) {
  return {
    db: d1DePrueba(), nutricionistas, ahora: () => t0, sendEmail: async () => true,
    google: { listarEventos: async () => [], crearEvento: async () => ({ id: 'ev', meet: null }) },
    ...extra,
  };
}
const get = (ruta) => new Request(`https://x.test${ruta}`);
// Martes 6-oct-2026, Nico, presencial: ventana de 11 a 20 y almuerzo de 13 a 14.
const horasDe = async (d, { producto, duracion = 3, fecha = '2026-10-06', nutricionista = 'nico', modalidad = 'presencial' }) => {
  const r = await handleHoras(get(`/api/reservas/horas?desde=${fecha}&dias=1&modalidad=${modalidad}&producto=${producto}&duracion=${duracion}&nutricionista=${nutricionista}`), env, d);
  assert.equal(r.status, 200);
  return (await r.json()).dias[0].horas.map((h) => h.hora);
};
const PAREJA = { producto: 'pareja_constancia' };
// Cita individual de 60 min de Nico, a la hora de Lima `h` (Lima = UTC-5).
const cita = (d, h, id = `c${h}`) => repo.crearRetencion(d.db, { id, token: `t${id}`, producto: 'constancia', duracion_meses: 3, monto_centimos: 108000,
  peso_tope: 1, nutricionista_id: 'nico', inicio_utc: `2026-10-06T${h + 5}:00:00Z`, fecha_lima: '2026-10-06', modalidad: 'presencial', tope: 9999, topeNutri: 9999, ahora: t0 });
const cambioDia = (db, { fecha, tramos }) => db.prepare(
  `INSERT INTO disp_dia (id, fecha, alcance, nutricionista_id, tramos, modalidad, sin_tope, tope_equipo_min, cerrado, lote, creado_por, creado_en)
   VALUES ('pz1', ?1, 'nutri', 'nico', ?2, 'ambas', 0, NULL, 0, 'l', 'romi@x.pe', 'x')`).bind(fecha, JSON.stringify(tramos)).run();

test('pareja: solo horas en punto y con el bloque entero libre', async () => {
  const horas = await horasDe(deps(), { ...PAREJA });
  assert.ok(horas.length && horas.every((h) => h.endsWith(':00')));
  assert.ok(horas.includes('11:00') && horas.includes('18:00'));
  assert.ok(!horas.includes('12:00')); // 12 a 14 cruza el almuerzo
  assert.ok(!horas.includes('19:00')); // 19 a 21 no cabe
});

test('pareja: una cita en la segunda hora tumba el bloque', async () => {
  const d = deps();
  await cita(d, 16);
  const horas = await horasDe(d, { ...PAREJA });
  assert.ok(!horas.includes('15:00') && !horas.includes('16:00'));
  assert.ok(horas.includes('14:00') && horas.includes('17:00'));
});

test('pareja: si el turno empieza a y media, se ofrece la hora en punto siguiente', async () => {
  const d = deps();
  await cambioDia(d.db, { fecha: '2026-10-06', tramos: [[630, 1200]] });
  const horas = await horasDe(d, { ...PAREJA });
  assert.ok(horas.every((h) => h.endsWith(':00')));
  assert.equal(horas[0], '11:00');
});

test('pareja: el bloque cuenta 120 min en el tope de la nutricionista', async () => {
  const d = deps();
  for (const h of [11, 14, 15]) await cita(d, h); // 180 de 240 min
  assert.deepEqual(await horasDe(d, { ...PAREJA }), []);
  // con solo 2 citas (120 min) todavía cabe un bloque de 120
  const d2 = deps();
  for (const h of [11, 14]) await cita(d2, h);
  assert.ok((await horasDe(d2, { ...PAREJA })).length > 0);
});

test('individual: /horas sigue igual', async () => {
  const horas = await horasDe(deps(), { producto: 'constancia' });
  assert.deepEqual(horas, ['11:00', '12:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00']);
});

test('libresDeBloque: con citas de 30 min el bloque es de 1 h en punto', async () => {
  const d = deps();
  const ctx = await contexto(d, '2026-10-06', 1);
  const libres = libresDeBloque(d, ctx, { fecha: '2026-10-06', modalidad: 'presencial', filtro: 'nico', minutosCadaUno: 30 });
  assert.ok(libres.length && libres.every((h) => h.hora.endsWith(':00') && h.nutricionista_id === 'nico'));
  assert.ok(libres.some((h) => h.hora === '12:00')); // 12 a 13 cabe antes del almuerzo
  assert.ok(libres.some((h) => h.hora === '19:00')); // 19 a 20 cabe
  assert.ok(!libres.some((h) => h.hora === '13:00'));
});
