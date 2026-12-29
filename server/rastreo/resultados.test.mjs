import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { resultadosPorOrigen, personas, purgarGuias, borrarDatos, quitarNovedades, enlacesVistos, atribuir } from './resultados.mjs';
import { escribirContacto } from '../recursos/leads.mjs';

const T = '2026-12-10T15:00:00.000Z';
const periodo = { desde: '2026-12-01T00:00:00.000Z', hasta: '2026-12-31T00:00:00.000Z' };
let n = 0;

async function registro(db, o) {
  n += 1;
  const r = { visita: `vis${n}xyz`, guia_id: 'snacks', origen: null, origen_en: null, estado: 'completa', paso: 'whatsapp', nombre: 'Ana',
    email: null, whatsapp: null, quiere_taller: 0, acepta_novedades: 0, prueba: 0, creado_en: T, ...o };
  await db.prepare(`INSERT INTO guia_registros (visita, guia_id, origen, origen_en, estado, paso, nombre, email, whatsapp, quiere_taller,
    acepta_novedades, prueba, creado_en, actualizado_en) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?13)`)
    .bind(r.visita, r.guia_id, r.origen, r.origen_en, r.estado, r.paso, r.nombre, r.email, r.whatsapp, r.quiere_taller,
      r.acepta_novedades, r.prueba, r.creado_en).run();
}
async function evento(db, o) {
  await db.prepare(`INSERT INTO rastreo_eventos (visita, evento, origen, pagina, guia_id, prueba, creado_en) VALUES (?1,?2,?3,'/',NULL,?4,?5)`)
    .bind(o.visita, o.evento, o.origen, o.prueba ?? 0, o.creado_en ?? T).run();
}
// Una pasada de los recursos gratis, con los contactos que escribió.
async function captura(db, o) {
  const { id } = await db.prepare(`INSERT INTO capturas (recurso_id, clave, estado, paso, nombre, origen, origen_en, visita, prueba, creado_en, actualizado_en)
    VALUES ('plan-2-dias', ?1, ?2, 'reto', 'Ana', ?3, ?4, ?5, ?6, ?4, ?4) RETURNING id`)
    .bind(o.clave, o.estado ?? 'completa', o.origen, o.en ?? T, o.visita, o.prueba ?? 0).first();
  if (o.email) await escribirContacto(db, id, 'correo', o.email, o.en ?? T);
  if (o.whatsapp) await escribirContacto(db, id, 'whatsapp', o.whatsapp, o.en ?? T);
}
// Compra en la web: cliente + reserva confirmada + pago aprobado.
async function compra(db, { id, whatsapp = null, email = null, origen = null, pagado = T, monto = 100000, pareja = false, link = null, estado = 'confirmada' }) {
  await db.prepare('INSERT INTO clientes (id, whatsapp, email, creado_en) VALUES (?1, ?2, ?3, ?4)').bind(`c-${id}`, whatsapp, email, pagado).run();
  const fila = (rid, orden) => db.prepare(`INSERT INTO reservas (id, token, cliente_id, producto, duracion_meses, monto_centimos, peso_tope, nutricionista_id,
      inicio_utc, fecha_lima, modalidad, estado, creado_en, actualizado_en, origen, origen_en, pareja_id, pareja_orden, link_id)
    VALUES (?1, ?1, ?2, 'constancia', 3, ?3, 1, 'nico', ?10, '2026-12-20', 'presencial', ?9, ?4, ?4, ?5, ?4, ?6, ?7, ?8)`)
    .bind(rid, `c-${id}`, monto, pagado, origen, pareja ? id : null, pareja ? orden : null, link, estado, `2026-12-20T${String(10 + (++n % 12)).padStart(2, '0')}:${orden}0:00Z`).run();
  await fila(id, 1);
  if (pareja) await fila(`${id}-b`, 2);
  await db.prepare(`INSERT INTO pagos (id, reserva_id, mp_payment_id, estado, monto_centimos, creado_en) VALUES (?1, ?2, ?1, 'approved', ?3, ?4)`)
    .bind(`p-${id}`, id, monto, pagado).run();
}

test('la compra va al último video antes del pago; el primero se cuenta aparte, sin monto', async () => {
  const db = d1DePrueba();
  await registro(db, { origen: 'ig-reel-a-261201', origen_en: '2026-12-01T10:00:00.000Z', creado_en: '2026-12-01T10:00:00.000Z', whatsapp: '+51987654321' });
  await registro(db, { origen: 'ig-reel-b-261205', origen_en: '2026-12-05T10:00:00.000Z', creado_en: '2026-12-05T10:00:00.000Z', whatsapp: '+51987654321' });
  await compra(db, { id: 'r1', whatsapp: '987 654 321', pagado: '2026-12-08T10:00:00.000Z', monto: 125000 });
  const { filas, resumen } = await resultadosPorOrigen(db, periodo);
  const a = filas.find((f) => f.origen === 'ig-reel-a-261201');
  const b = filas.find((f) => f.origen === 'ig-reel-b-261205');
  assert.equal(b.compras, 1);
  assert.equal(b.monto_centimos, 125000);
  assert.deepEqual(b.tambien_paso_por, ['ig-reel-a-261201']);
  assert.equal(a.compras, 0);
  assert.equal(a.compras_primer_video, 1);
  assert.equal(b.compras_primer_video, 0);
  assert.deepEqual(resumen, { personas_con_datos: 1, personas_con_origen: 1, compras: 1, compras_con_origen: 1 });
});

test('un video de hace más de 60 días no se lleva la compra, pero sigue siendo el primero', async () => {
  const db = d1DePrueba();
  await registro(db, { origen: 'ig-reel-viejo-260901', origen_en: '2026-09-01T10:00:00.000Z', creado_en: '2026-09-01T10:00:00.000Z', email: 'ana@x.pe' });
  await compra(db, { id: 'r1', email: 'ANA@x.pe', pagado: '2026-12-08T10:00:00.000Z' });
  const { filas, resumen } = await resultadosPorOrigen(db, periodo);
  assert.equal(filas.length, 1);
  assert.equal(filas[0].compras, 0);
  assert.equal(filas[0].compras_primer_video, 1);
  assert.equal(resumen.compras_con_origen, 0);
});

test('el origen guardado en la propia reserva cuenta aunque no haya pasado por una guía', async () => {
  const db = d1DePrueba();
  await compra(db, { id: 'r1', whatsapp: '+51911111111', origen: 'ig-story-x-261207', pagado: '2026-12-07T10:00:00.000Z' });
  const { filas } = await resultadosPorOrigen(db, periodo);
  assert.equal(filas[0].origen, 'ig-story-x-261207');
  assert.equal(filas[0].compras, 1);
});

test('Plan Parejas cuenta una compra; links del equipo y filas de prueba no cuentan como compra web', async () => {
  const db = d1DePrueba();
  await compra(db, { id: 'p1', whatsapp: '+51922222222', origen: 'ig-reel-p-261203', pareja: true });
  await compra(db, { id: 'l1', whatsapp: '+51933333333', origen: 'ig-reel-p-261203', link: 'lk1' });
  await registro(db, { origen: 'ig-reel-p-261203', whatsapp: '+51944444444', prueba: 1 });
  const { filas, resumen } = await resultadosPorOrigen(db, periodo);
  assert.equal(filas[0].compras, 1);
  assert.equal(filas[0].dejaron_datos, 0);
  assert.equal(resumen.compras, 1);
});

test('embudo: visitas y WhatsApp por visita distinta, datos y taller por persona', async () => {
  const db = d1DePrueba();
  const o = 'ig-reel-e-261209';
  await evento(db, { visita: 'v1aaaa', evento: 'visita', origen: o });
  await evento(db, { visita: 'v1aaaa', evento: 'visita', origen: o });
  await evento(db, { visita: 'v2aaaa', evento: 'visita', origen: o });
  await evento(db, { visita: 'v3aaaa', evento: 'visita', origen: o, prueba: 1 });
  await evento(db, { visita: 'v2aaaa', evento: 'whatsapp', origen: o });
  await registro(db, { origen: o, whatsapp: '+51955555555', quiere_taller: 1 });
  await registro(db, { origen: o, whatsapp: '955555555', guia_id: 'otra' });
  await registro(db, { origen: o, estado: 'parcial', paso: 'email' });
  const f = (await resultadosPorOrigen(db, periodo)).filas[0];
  assert.deepEqual([f.visitas, f.tocaron_whatsapp, f.empezaron, f.dejaron_datos, f.pidieron_taller], [2, 1, 3, 1, 1]);
});

test('atribuir: sin pasadas no hay primero ni último', () => {
  assert.deepEqual(atribuir({ wa: '911', email: null }, [], T), { primero: null, ultimo: null, otros: [] });
});

test('Personas junta las pasadas de un mismo WhatsApp con primer y último video', async () => {
  const db = d1DePrueba();
  await registro(db, { origen: 'ig-a-261201', creado_en: '2026-12-01T10:00:00.000Z', whatsapp: '+51966666666', nombre: 'Lu' });
  await registro(db, { origen: 'ig-b-261206', creado_en: '2026-12-06T10:00:00.000Z', whatsapp: '+51966666666', nombre: 'Lu', acepta_novedades: 1 });
  const [p, ...resto] = await personas(db, periodo);
  assert.equal(resto.length, 0);
  assert.equal(p.pasadas.length, 2);
  assert.equal(p.primer_video, 'ig-a-261201');
  assert.equal(p.ultimo_video, 'ig-b-261206');
  assert.equal(p.acepta_novedades, true);
});

test('quitar de novedades y borrar datos alcanzan todas las filas de esa persona', async () => {
  const db = d1DePrueba();
  await registro(db, { whatsapp: '+51977777777', acepta_novedades: 1 });
  await registro(db, { whatsapp: '+51977777777', email: 'z@x.pe', acepta_novedades: 1, guia_id: 'otra' });
  assert.equal(await quitarNovedades(db, { whatsapp: '977 777 777' }, new Date(T)), 2);
  assert.equal((await db.prepare('SELECT SUM(acepta_novedades) AS s FROM guia_registros').first()).s, 0);
  assert.equal(await borrarDatos(db, { correo: 'Z@x.pe' }, new Date(T)), 1);
  assert.equal(await borrarDatos(db, {}, new Date(T)), 0);
});

test('borrado a plazo: a medias a los 30 días; completas a los 12 meses de la última pasada', async () => {
  const db = d1DePrueba();
  await registro(db, { estado: 'parcial', paso: 'nombre', creado_en: '2026-10-01T00:00:00.000Z' });
  await registro(db, { whatsapp: '+51988888888', creado_en: '2025-11-01T00:00:00.000Z' });
  await registro(db, { whatsapp: '+51999999999', creado_en: '2025-11-01T00:00:00.000Z' });
  await registro(db, { whatsapp: '+51999999999', creado_en: '2026-06-01T00:00:00.000Z' });
  await purgarGuias(db, new Date(T));
  const { results } = await db.prepare('SELECT nombre, whatsapp FROM guia_registros ORDER BY id').all();
  assert.deepEqual(results.map((r) => r.whatsapp), [null, null, '+51999999999', '+51999999999']);
  assert.equal(results[0].nombre, null);
});

test('enlaces vistos separa prueba y lista guías no encontradas', async () => {
  const db = d1DePrueba();
  await evento(db, { visita: 'v1aaaa', evento: 'visita', origen: 'ig-x-261210' });
  await evento(db, { visita: 'v2aaaa', evento: 'visita', origen: 'ig-x-261210', prueba: 1 });
  await db.prepare(`INSERT INTO rastreo_eventos (visita, evento, origen, pagina, guia_id, prueba, creado_en) VALUES ('v9aaaa','guia_no_encontrada','ig-y-261210','/guia/','nada',0,?1)`).bind(T).run();
  const { vistos, rotos } = await enlacesVistos(db, new Date(T));
  assert.equal(vistos[0].hoy, 1);
  assert.ok(vistos[0].ultima_prueba);
  assert.equal(rotos[0].guia_id, 'nada');
});

test('recurso «tu plan de 2 días»: quien deja sus datos cuenta en «empezaron» y «dejaron datos», y su compra va a su video', async () => {
  const db = d1DePrueba();
  const persona = (o) => captura(db, o);
  await persona({ clave: 'k1', origen: 'ig-story-plan-261224', whatsapp: '+51911222333', visita: 'pv1xyzab' });
  await persona({ clave: 'k2', origen: 'ig-story-plan-261224', estado: 'parcial', visita: 'pv2xyzab' });
  await persona({ clave: 'k3', origen: 'ig-story-plan-261224', whatsapp: '+51900000000', visita: 'pv3xyzab', prueba: 1 });
  await compra(db, { id: 'r9', whatsapp: '911 222 333', pagado: '2026-12-15T10:00:00.000Z', monto: 44000 });
  const f = (await resultadosPorOrigen(db, periodo)).filas.find((x) => x.origen === 'ig-story-plan-261224');
  assert.deepEqual([f.empezaron, f.dejaron_datos, f.compras, f.monto_centimos], [2, 1, 1, 44000]);
});

test('enlaces vistos: «hoy» cuenta una llegada por visita, aunque haya dos filas', async () => {
  const db = d1DePrueba();
  const o = 'ig-reel-h-261210';
  await evento(db, { visita: 'v1aaaa', evento: 'visita', origen: o });
  await evento(db, { visita: 'v1aaaa', evento: 'visita', origen: o });
  const { vistos } = await enlacesVistos(db, new Date(T));
  assert.equal(vistos[0].hoy, 1);
});

test('recursos gratis: una ficha es una persona aunque cambie de WhatsApp entre pedidos', async () => {
  const db = d1DePrueba();
  const o = 'ig-reel-f-261209';
  await captura(db, { clave: 'f1', origen: o, visita: 'fv1xyzab', email: 'ana@x.pe', whatsapp: '+51911000001' });
  await captura(db, { clave: 'f2', origen: o, visita: 'fv2xyzab', email: 'ana@x.pe', whatsapp: '+51911000002' });
  const f = (await resultadosPorOrigen(db, periodo)).filas[0];
  assert.deepEqual([f.empezaron, f.dejaron_datos], [2, 1]);
});
