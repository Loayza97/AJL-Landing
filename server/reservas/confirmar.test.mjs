import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from './d1-prueba.mjs';
import * as repo from './repo.mjs';
import { procesarPago } from './confirmar.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';

const t0 = new Date('2026-10-05T15:00:00Z');
const env = { NEWSLETTER_FROM: 'AJL <hola@ajlnutricion.com>', NOTIFICATION_EMAIL: 'equipo@x.pe', PUBLIC_SITE_URL: 'https://www.ajlnutricion.com' };

async function preparar({ pagos = {}, eventosCalendario = [], fallaCalendario = false } = {}) {
  const db = d1DePrueba();
  const correos = [];
  const creados = [];
  const eliminados = [];
  let reloj = t0;
  const deps = {
    db, nutricionistas,
    ahora: () => reloj,
    sendEmail: async (m) => { correos.push(m); return true; },
    google: {
      listarEventos: async () => eventosCalendario,
      eliminarEvento: async (id) => { eliminados.push(id); },
      crearEvento: async (e) => { if (fallaCalendario) throw new Error('google caído'); creados.push(e); return { id: `ev${creados.length}`, meet: e.modalidad === 'video' ? 'https://meet/x' : null }; },
    },
    mp: { obtenerPago: async (id) => pagos[id] },
  };
  await repo.crearRetencion(db, { id: 'r1', token: 'tok1', producto: 'constancia', duracion_meses: 3, monto_centimos: 108000, peso_tope: 1,
    nutricionista_id: 'nico', inicio_utc: '2026-10-06T17:00:00Z', fecha_lima: '2026-10-06', modalidad: 'presencial', tope: 300, topeNutri: 240, ahora: t0 });
  const r = await repo.reservaPorToken(db, 'tok1');
  await repo.guardarDatosYPagar(db, { reserva: r, cliente: { nombre: 'Ana Pérez', whatsapp: '+51987654321', email: 'ana@x.pe', dni: '12345678' },
    condicionesVersion: 'v', novedades: false, ahora: t0 });
  return { db, deps, correos, creados, eliminados, mover: (min) => { reloj = new Date(t0.getTime() + min * 60000); } };
}
const aprobado = (o = {}) => ({ id: 555, status: 'approved', external_reference: 'r1', transaction_amount: 1080, currency_id: 'PEN', payment_method_id: 'visa', ...o });

test('aprobado a tiempo: confirma, crea el evento «1 de N» y manda dos correos', async () => {
  const { db, deps, correos, creados } = await preparar({ pagos: { 555: aprobado() } });
  assert.deepEqual(await procesarPago(deps, env, '555'), { estado: 'confirmada' });
  const r = await repo.reservaPorId(db, 'r1');
  assert.equal(r.estado, 'confirmada');
  assert.equal(r.google_event_id, 'ev1');
  assert.equal(creados[0].titulo, 'Ana Pérez · 2 sesiones al mes · 1 de 7');
  assert.match(creados[0].descripcion, /^Producto: Constancia · 3 meses$/m);
  assert.match(creados[0].descripcion, /^Procedencia: Web \(pagado\)$/m);
  assert.deepEqual(correos.map((c) => c.to).sort(), ['ana@x.pe', 'equipo@x.pe']);
});

test('guarda el neto de Mercado Pago; un aviso posterior sin neto no lo borra', async () => {
  const { db, deps } = await preparar({ pagos: { 555: aprobado({ transaction_details: { net_received_amount: 1031.7 } }) } });
  await procesarPago(deps, env, '555');
  assert.equal((await db.prepare("SELECT neto_centimos FROM pagos WHERE mp_payment_id = '555'").first()).neto_centimos, 103170);
  await repo.registrarPago(db, { reserva_id: 'r1', mp_payment_id: '555', estado: 'approved', monto_centimos: 108000, metodo: 'visa', ahora: new Date() });
  assert.equal((await db.prepare("SELECT neto_centimos FROM pagos WHERE mp_payment_id = '555'").first()).neto_centimos, 103170);
});

test('pago pendiente con neto 0: queda sin neto', async () => {
  const { db, deps } = await preparar({ pagos: { 9: aprobado({ id: 9, status: 'pending', transaction_details: { net_received_amount: 0 } }) } });
  await procesarPago(deps, env, '9');
  assert.equal((await db.prepare("SELECT neto_centimos FROM pagos WHERE mp_payment_id = '9'").first()).neto_centimos, null);
});

test('procesar dos veces el mismo pago: un solo evento y un solo par de correos', async () => {
  const { deps, correos, creados } = await preparar({ pagos: { 555: aprobado() } });
  await Promise.all([procesarPago(deps, env, '555'), procesarPago(deps, env, '555')]);
  await procesarPago(deps, env, '555');
  assert.equal(creados.length, 1);
  assert.equal(correos.length, 2);
});

test('pendiente o rechazado: no confirma ni manda correos', async () => {
  const { db, deps, correos } = await preparar({ pagos: { 1: aprobado({ id: 1, status: 'pending' }), 2: aprobado({ id: 2, status: 'rejected' }) } });
  assert.equal((await procesarPago(deps, env, '1')).pago, 'pending');
  assert.equal((await procesarPago(deps, env, '2')).pago, 'rejected');
  assert.equal((await repo.reservaPorId(db, 'r1')).estado, 'pagando');
  assert.equal(correos.length, 0);
});

test('monto distinto: no confirma y alerta al equipo', async () => {
  const { db, deps, correos } = await preparar({ pagos: { 555: aprobado({ transaction_amount: 10 }) } });
  assert.deepEqual(await procesarPago(deps, env, '555'), { estado: 'monto_invalido' });
  assert.equal((await repo.reservaPorId(db, 'r1')).estado, 'pagando');
  assert.equal(correos[0].to, 'equipo@x.pe');
});

test('aprobado tarde con la hora tomada: pagada_sin_hora y link para reubicar', async () => {
  const { db, deps, correos, mover } = await preparar({ pagos: { 555: aprobado() } });
  mover(40);
  await repo.crearRetencion(db, { id: 'otro', token: 'tok2', producto: 'basico', duracion_meses: 1, monto_centimos: 25000, peso_tope: 1,
    nutricionista_id: 'jussara', inicio_utc: '2026-10-06T17:00:00Z', fecha_lima: '2026-10-06', modalidad: 'presencial', tope: 300, topeNutri: 240, ahora: deps.ahora() });
  assert.deepEqual(await procesarPago(deps, env, '555'), { estado: 'pagada_sin_hora' });
  assert.equal((await repo.reservaPorId(db, 'r1')).estado, 'pagada_sin_hora');
  const alPaciente = correos.find((c) => c.to === 'ana@x.pe');
  assert.match(alPaciente.html, /\/reservar\/reubicar\/\?r=tok1/);
});

test('aprobado tarde con la hora todavía libre: confirma igual', async () => {
  const { db, deps, mover } = await preparar({ pagos: { 555: aprobado() } });
  mover(40);
  await repo.crearRetencion(db, { id: 'x', token: 'tx', producto: 'basico', duracion_meses: 1, monto_centimos: 25000, peso_tope: 1,
    nutricionista_id: 'paolo', inicio_utc: '2026-10-07T19:00:00Z', fecha_lima: '2026-10-07', modalidad: 'presencial', tope: 300, topeNutri: 240, ahora: deps.ahora() });
  assert.deepEqual(await procesarPago(deps, env, '555'), { estado: 'confirmada' });
});

test('si Google falla tras el pago: queda confirmada, marcada pendiente y el equipo lo sabe', async () => {
  const { db, deps, correos } = await preparar({ pagos: { 555: aprobado() }, fallaCalendario: true });
  assert.deepEqual(await procesarPago(deps, env, '555'), { estado: 'confirmada' });
  const r = await repo.reservaPorId(db, 'r1');
  assert.equal(r.calendario_pendiente, 1);
  assert.match(correos.find((c) => c.to === 'equipo@x.pe').html, /a mano/);
});

test('si falla el aviso de la confirmación (correo caído): igual queda confirmada y el equipo recibe una alerta', async () => {
  const { db, deps, correos } = await preparar({ pagos: { 555: aprobado() } });
  const original = deps.sendEmail;
  deps.sendEmail = async (m) => (m.to === 'ana@x.pe' ? Promise.reject(new Error('Resend caído')) : original(m));
  assert.deepEqual(await procesarPago(deps, env, '555'), { estado: 'confirmada' });
  const r = await repo.reservaPorId(db, 'r1');
  assert.equal(r.estado, 'confirmada');
  assert.equal(r.google_event_id, 'ev1');
  assert.equal(correos.filter((c) => c.to === 'ana@x.pe').length, 0);
  const alerta = correos.find((c) => c.subject?.includes('Reserva confirmada sin aviso'));
  assert.ok(alerta);
  assert.equal(alerta.to, 'equipo@x.pe');
  assert.match(alerta.html, /Reserva r1 quedó confirmada pero falló el aviso/);
});

test('pago de otra reserva o desconocida: no toca nada', async () => {
  const { db, deps } = await preparar({ pagos: { 9: aprobado({ id: 9, external_reference: 'otra' }) } });
  assert.deepEqual(await procesarPago(deps, env, '9'), { estado: 'desconocido' });
  assert.deepEqual(await procesarPago(deps, env, '9', { reservaId: 'r1' }), { estado: 'desconocido' });
  assert.equal((await repo.reservaPorId(db, 'r1')).estado, 'pagando');
});

test('pago duplicado de una reserva ya confirmada: alerta al equipo una sola vez', async () => {
  const { deps, correos } = await preparar({ pagos: { 555: aprobado(), 556: aprobado({ id: 556 }) } });
  assert.deepEqual(await procesarPago(deps, env, '555'), { estado: 'confirmada' });
  assert.deepEqual(await procesarPago(deps, env, '556'), { estado: 'confirmada' });
  const alertas = correos.filter((c) => c.subject?.includes('Pago duplicado'));
  assert.equal(alertas.length, 1);
  assert.equal(alertas[0].to, 'equipo@x.pe');
  assert.match(alertas[0].html, /pagos 555 y 556/);
  assert.match(alertas[0].html, /reserva r1/);
});

test('aprobado tarde con la hora tomada, procesado dos veces a la vez: un solo correo al paciente', async () => {
  const { db, deps, correos, mover } = await preparar({ pagos: { 555: aprobado() } });
  mover(40);
  await repo.crearRetencion(db, { id: 'otro', token: 'tok2', producto: 'basico', duracion_meses: 1, monto_centimos: 25000, peso_tope: 1,
    nutricionista_id: 'jussara', inicio_utc: '2026-10-06T17:00:00Z', fecha_lima: '2026-10-06', modalidad: 'presencial', tope: 300, topeNutri: 240, ahora: deps.ahora() });
  await Promise.all([procesarPago(deps, env, '555'), procesarPago(deps, env, '555')]);
  assert.equal(correos.filter((c) => c.to === 'ana@x.pe').length, 1);
});

test('el evento del calendario termina cuando termina la cita (fin_utc)', async () => {
  const { db, deps, creados } = await preparar({ pagos: { 555: aprobado() } });
  await db.prepare("UPDATE reservas SET duracion_min = 30, fin_utc = '2026-10-06T17:30:00Z' WHERE id = 'r1'").run();
  await procesarPago(deps, env, '555');
  assert.equal(creados[0].finUtc, '2026-10-06T17:30:00Z');
});

test('aprobado tarde: una cita de 30 min se valida como de 30, no de 60', async () => {
  const { db, deps, mover } = await preparar({ pagos: { 555: aprobado() } });
  await db.prepare("UPDATE reservas SET duracion_min = 30, fin_utc = '2026-10-06T17:30:00Z' WHERE id = 'r1'").run();
  mover(40);
  // Otra cita de 30 min pegada a la de r1: con 60 min se cruzaría, con 30 no.
  await repo.crearRetencion(db, { id: 'otro', token: 'tok2', producto: 'basico', duracion_meses: 1, monto_centimos: 25000, peso_tope: 1, duracion_min: 30,
    nutricionista_id: 'nico', inicio_utc: '2026-10-06T17:30:00Z', fecha_lima: '2026-10-06', modalidad: 'presencial', tope: 300, topeNutri: 240, ahora: deps.ahora() });
  assert.deepEqual(await procesarPago(deps, env, '555'), { estado: 'confirmada' });
  assert.equal((await repo.reservaPorId(db, 'r1')).estado, 'confirmada');
});

test('pago web confirmado: aviso «Nueva cita» a Romina, Irene y la nutri asignada', async () => {
  const { deps, correos } = await preparar({ pagos: { 555: aprobado() } });
  const conEquipo = { ...env, CORREOS_EQUIPO: JSON.stringify({ romina: 'romi@x.pe', irene: 'irene@x.pe', nico: 'nico@x.pe' }) };
  await procesarPago(deps, conEquipo, '555');
  const aviso = correos.find((c) => /^Nueva cita: /.test(c.subject));
  assert.deepEqual(aviso.to, ['romi@x.pe', 'irene@x.pe', 'nico@x.pe']);
});

// Devoluciones (Alejandro, 13-nov-2026): una devolución total de un pago único cancela la cita como el
// botón del panel (hora libre, evento borrado, aviso «Cita cancelada» al equipo) y no escribe al paciente.
// La devolución del pago duplicado no cancela: la cita sigue pagada con el otro.
const conEquipo = { ...env, CORREOS_EQUIPO: JSON.stringify({ romina: 'romi@x.pe', irene: 'irene@x.pe', alejandro: 'ale@x.pe', nico: 'nico@x.pe' }) };

test('devolución total de una cita confirmada: se cancela, se borra el evento y avisa al equipo', async () => {
  const pagos = { 555: aprobado() };
  const { db, deps, correos, eliminados } = await preparar({ pagos });
  await procesarPago(deps, conEquipo, '555');
  const antes = correos.length;
  pagos[555] = aprobado({ status: 'refunded', status_detail: 'refunded' });
  await procesarPago(deps, conEquipo, '555');
  const r = await repo.reservaPorId(db, 'r1');
  assert.equal(r.estado, 'cancelada');
  assert.ok(r.cancelada_en_panel);
  assert.equal(r.edicion_cambios, 'Cancelada por devolución');
  assert.equal(r.editada_por, 'Mercado Pago (devolución)');
  assert.deepEqual(eliminados, ['ev1']);
  const nuevos = correos.slice(antes);
  assert.equal(nuevos.length, 1);
  assert.match(nuevos[0].subject, /^Cita cancelada: Ana Pérez/);
  assert.match(nuevos[0].html, /devolución/);
  assert.match(nuevos[0].html, /555/);
  assert.ok(!nuevos.some((c) => [].concat(c.to).includes('ana@x.pe')));
});

test('aviso de devolución repetido: cancela y avisa una sola vez', async () => {
  const pagos = { 555: aprobado() };
  const { deps, correos, eliminados } = await preparar({ pagos });
  await procesarPago(deps, conEquipo, '555');
  pagos[555] = aprobado({ status: 'refunded' });
  await procesarPago(deps, conEquipo, '555');
  await procesarPago(deps, conEquipo, '555');
  assert.equal(eliminados.length, 1);
  assert.equal(correos.filter((c) => /^Cita cancelada/.test(c.subject)).length, 1);
});

test('devolución del pago duplicado: la cita sigue confirmada', async () => {
  const pagos = { 555: aprobado(), 556: aprobado({ id: 556 }) };
  const { db, deps, eliminados } = await preparar({ pagos });
  await procesarPago(deps, conEquipo, '555');
  await procesarPago(deps, conEquipo, '556');
  pagos[556] = aprobado({ id: 556, status: 'refunded' });
  await procesarPago(deps, conEquipo, '556');
  assert.equal((await repo.reservaPorId(db, 'r1')).estado, 'confirmada');
  assert.deepEqual(eliminados, []);
});

test('devolución de una cita que ya pasó: no se toca', async () => {
  const pagos = { 555: aprobado() };
  const { db, deps, eliminados, mover } = await preparar({ pagos });
  await procesarPago(deps, conEquipo, '555');
  mover(60 * 24 * 3);
  pagos[555] = aprobado({ status: 'refunded' });
  await procesarPago(deps, conEquipo, '555');
  assert.equal((await repo.reservaPorId(db, 'r1')).estado, 'confirmada');
  assert.deepEqual(eliminados, []);
});

test('devolución de un pago mensual: no cancela (las suscripciones se ven a mano)', async () => {
  const pagos = { 555: aprobado() };
  const { db, deps, eliminados } = await preparar({ pagos });
  await procesarPago(deps, conEquipo, '555');
  await db.prepare("UPDATE reservas SET forma_pago = 'mensual' WHERE id = 'r1'").run();
  pagos[555] = aprobado({ status: 'refunded' });
  await procesarPago(deps, conEquipo, '555');
  assert.equal((await repo.reservaPorId(db, 'r1')).estado, 'confirmada');
  assert.deepEqual(eliminados, []);
});

// ─── Sin configuración de disponibilidad (D1 vacía o a medias) ──────────────
// Un pago aprobado nunca se pierde ni se rechaza por esto: la hora apartada se
// confirma (la base no mira topes para ella) y la vencida queda «pagada sin
// hora», igual que cuando Google no responde al revisar si sigue libre.
const sinConfiguracion = (db) => db.prepare('DELETE FROM disp_ajustes').run();

test('sin configuración: un pago a tiempo confirma igual', async () => {
  const { db, deps } = await preparar({ pagos: { 555: aprobado() } });
  await sinConfiguracion(db);
  assert.deepEqual(await procesarPago(deps, env, '555'), { estado: 'confirmada' });
  assert.equal((await repo.reservaPorId(db, 'r1')).estado, 'confirmada');
});

test('aprobado tarde con Google caído: pagada_sin_hora y link para reubicar', async () => {
  const { db, deps, correos, mover } = await preparar({ pagos: { 555: aprobado() } });
  mover(40);
  await repo.expirar(db, deps.ahora().toISOString()).run();
  deps.google.listarEventos = async () => { throw new Error('google caído'); };
  assert.deepEqual(await procesarPago(deps, env, '555'), { estado: 'pagada_sin_hora' });
  assert.match(correos.find((c) => c.to === 'ana@x.pe').html, /\/reservar\/reubicar\/\?r=tok1/);
});

test('sin configuración: un pago tarde queda pagada_sin_hora, como con Google caído', async () => {
  const { db, deps, correos, mover } = await preparar({ pagos: { 555: aprobado() } });
  mover(40);
  await repo.expirar(db, deps.ahora().toISOString()).run();
  await sinConfiguracion(db);
  assert.deepEqual(await procesarPago(deps, env, '555'), { estado: 'pagada_sin_hora' });
  assert.equal((await repo.reservaPorId(db, 'r1')).estado, 'pagada_sin_hora');
  assert.match(correos.find((c) => c.to === 'ana@x.pe').html, /\/reservar\/reubicar\/\?r=tok1/);
  assert.ok(correos.some((c) => c.to === 'equipo@x.pe'));
});

test('sin configuración y la retención vencida sin marcar todavía: tampoco confirma por encima del tope', async () => {
  const { db, deps, mover } = await preparar({ pagos: { 555: aprobado() } });
  mover(40); // nadie la marcó expirada: confirmarReserva la vence en la misma transacción
  await sinConfiguracion(db);
  assert.deepEqual(await procesarPago(deps, env, '555'), { estado: 'pagada_sin_hora' });
});

test('aprobado tarde: el tope de ese día sale de D1', async () => {
  const { db, deps, mover } = await preparar({ pagos: { 555: aprobado() } });
  mover(40);
  await repo.expirar(db, deps.ahora().toISOString()).run();
  await db.prepare(`INSERT INTO disp_dia (id, fecha, alcance, tope_equipo_min, lote, creado_por, creado_en)
    VALUES ('t30', '2026-10-06', 'equipo', 30, 'l', 'a@x.pe', 'x')`).run();
  assert.deepEqual(await procesarPago(deps, env, '555'), { estado: 'pagada_sin_hora' });
});
