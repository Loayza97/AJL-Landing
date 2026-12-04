import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import * as agenda from '../agenda/repo.mjs';
import * as repo from '../reservas/repo.mjs';
import * as sus from './repo.mjs';
import * as citas from './citas.mjs';
import * as externas from './externas.mjs';

const t0 = new Date('2026-10-05T15:00:00Z');
const ana = { nombre: 'Ana Pérez', nombres: 'Ana', apellido_paterno: 'Pérez', whatsapp: '+51987654321', email: 'ana@x.pe', dni: '12345678', tipo_documento: 'dni', fecha_nacimiento: '1990-05-04' };
const luis = { ...ana, nombre: 'Luis Soto', nombres: 'Luis', apellido_paterno: 'Soto', dni: '87654321', email: 'luis@x.pe' };

// Suscripción de la web; con `conReserva`, su primera cita queda confirmada (como tras el primer cobro).
async function web(db, { id = 's1', cobros = 1, conReserva = true, producto = 'constancia', estado = 'activa', creada = t0, dni = '12345678' } = {}) {
  if (conReserva) {
    await repo.crearRetencion(db, { id: `r-${id}`, token: `tr-${id}`, producto, duracion_meses: 3, monto_centimos: 36000, peso_tope: 1,
      nutricionista_id: 'nico', inicio_utc: `2026-10-06T${15 + Number(id.slice(1))}:00:00Z`, fecha_lima: '2026-10-06', modalidad: 'presencial', tope: 600, topeNutri: 240, ahora: t0, forma_pago: 'mensual' });
    await db.prepare("UPDATE reservas SET estado = 'confirmada' WHERE id = ?1").bind(`r-${id}`).run();
  }
  await sus.crear(db, { id, token: `t-${id}`, reserva_id: conReserva ? `r-${id}` : null, producto, duracion_meses: 3, cuota_centimos: 36000, precio_mes_centimos: 44000,
    estado: 'pendiente', nombre: 'Ana Pérez', dni, whatsapp: '+51987654321', mp_preapproval_id: `pre-${id}`, creado_en: creada.toISOString() });
  for (let n = 1; n <= cobros; n++) {
    await sus.registrarCobro(db, { suscripcionId: id, mpPaymentId: `${id}-p${n}`, estado: 'approved', montoCentimos: 36000, ahora: new Date(t0.getTime() + n * 1000) });
  }
  if (estado !== 'activa') await db.prepare('UPDATE suscripciones SET estado = ?2 WHERE id = ?1').bind(id, estado).run();
}

async function externa(db, { pre = 'abc', cobros = 2, reason = '3 meses - 2 sesiones mes' } = {}) {
  await db.prepare(`INSERT INTO sus_externas (preapproval_id, pagador, reason, monto_centimos, estado_mp, creado_en, actualizado_en)
    VALUES (?1, 'pagador01', ?2, 36000, 'authorized', ?3, ?3)`).bind(pre, reason, t0.toISOString()).run();
  for (let n = 1; n <= cobros; n++) {
    await db.prepare('INSERT INTO sus_externa_cobros (mp_payment_id, preapproval_id, numero, monto_centimos, cobrado_en, creado_en) VALUES (?1, ?2, ?3, 36000, ?4, ?4)')
      .bind(`${pre}-p${n}`, pre, n, new Date(t0.getTime() + n * 1000).toISOString()).run();
  }
}

let n = 0;
// Crea un link ligado a la suscripción y lo usa el paciente: queda una cita confirmada.
async function agendar(db, { clave = null, cita = '2', plan = 'constancia:3', paciente = ana, cpc = null, ahora = t0, fecha = null }) {
  n += 1;
  const link = `L${n}`;
  await agenda.crearLink(db, { id: link, tokenHash: `h${n}`, tipo: 's60', creadoPor: 'romi@x.pe', ahora, plan, cita, susClave: clave, susCpc: cpc });
  const dia = String(7 + (n % 3)).padStart(2, '0');
  const r = await agenda.agendarConLink(db, { link, reservaId: `rl${n}`, token: `tk${n}`, tipoId: 's60', cliente: paciente, clienteId: `c${n}`,
    hora: { inicio: `2026-10-${dia}T${10 + (n % 12)}:00:00Z`, fin: `2026-10-${dia}T${11 + (n % 12)}:00:00Z`, nutricionista_id: 'nico', modalidad: 'video', fecha_lima: `2026-10-${dia}`, duracion_min: 60 },
    pacienteNuevo: true, condicionesVersion: 'v', tope: 360, topeNutri: 240, ahora });
  assert.equal(r.ok, true, JSON.stringify(r));
  if (fecha) await db.prepare('UPDATE reservas SET fecha_lima = ?2 WHERE id = ?1').bind(`rl${n}`, fecha).run();
  return { link, reserva: `rl${n}` };
}
const de = (db, clave) => citas.filaPorClave(db, clave, t0);
const despues = (horas) => new Date(t0.getTime() + horas * 3600000);
const desde = (db, iso = '2026-10-01T00:00:00.000Z') => db.prepare("UPDATE sync_estado SET valor = ?1 WHERE clave = 'citas_por_cobro_desde'").bind(iso).run();

test('web nueva: la cita elegida al comprar cuenta como usada y cada cobro suma las suyas', async () => {
  const db = d1DePrueba();
  await web(db, { cobros: 1 });
  let f = await de(db, 's:s1');
  assert.deepEqual([f.origen, f.nombre, f.plan, f.cobros, f.cobros_total, f.dadas, f.faltan, f.sin_asignar],
    ['web', 'Ana Pérez', 'constancia:3', 1, 3, 3, 2, false]);
  await sus.registrarCobro(db, { suscripcionId: 's1', mpPaymentId: 's1-p2', estado: 'approved', montoCentimos: 36000, ahora: t0 });
  f = await de(db, 's:s1');
  assert.equal(f.faltan, 4);
});

test('web: si la primera cita se canceló, vuelve a faltar', async () => {
  const db = d1DePrueba();
  await web(db);
  await db.prepare("UPDATE reservas SET estado = 'cancelada' WHERE id = 'r-s1'").run();
  assert.equal((await de(db, 's:s1')).faltan, 3);
});

test('web: cuentan las citas con link del mismo producto reservadas desde que se suscribió, sin pasar por la fila', async () => {
  const db = d1DePrueba();
  await web(db, { cobros: 2 });
  await agendar(db, { plan: 'constancia:3', ahora: despues(1) });
  await agendar(db, { plan: 'constancia:6', ahora: despues(2) });
  const f = await de(db, 's:s1');
  assert.deepEqual([f.dadas, f.usadas, f.faltan], [5, 3, 2]);
});

test('web: «Control Acompañamiento» cuenta como Acompañamiento; «Renovación Constancia» es pago aparte y no cuenta', async () => {
  const db = d1DePrueba();
  await web(db, { id: 's1', producto: 'acompanamiento', conReserva: false });
  await web(db, { id: 's2', producto: 'constancia', creada: despues(1) });
  await agendar(db, { plan: 'control_acompanamiento:3', ahora: despues(2) });
  await agendar(db, { plan: 'renovacion_constancia', ahora: despues(2) });
  assert.deepEqual([(await de(db, 's:s1')).faltan, (await de(db, 's:s2')).faltan], [0, 2]);
});

test('si nadie más tiene ese documento, cuenta aunque el nombre de la suscripción no se parezca a la ficha', async () => {
  const db = d1DePrueba();
  await web(db, { conReserva: false });
  await db.prepare("UPDATE suscripciones SET nombre = 'Anita' WHERE id = 's1'").run();
  await agendar(db, { ahora: despues(2) });
  assert.equal((await de(db, 's:s1')).faltan, 2);
});

test('quien paga también es paciente: sus citas no se van a la suscripción que paga para otra persona', async () => {
  const db = d1DePrueba();
  await web(db, { id: 's1' });
  await db.prepare("INSERT INTO clientes (id, nombre, dni, creado_en) VALUES ('mama', 'Ana Pérez', '12345678', ?1)").bind(t0.toISOString()).run();
  await db.prepare("UPDATE reservas SET cliente_id = 'mama' WHERE id = 'r-s1'").run();
  await web(db, { id: 's2', conReserva: false, creada: despues(1) });
  await db.prepare("UPDATE suscripciones SET nombre = 'Lucía Pérez' WHERE id = 's2'").run();
  await agendar(db, { ahora: despues(2) });
  await agendar(db, { ahora: despues(3) });
  assert.deepEqual([(await de(db, 's:s1')).faltan, (await de(db, 's:s2')).faltan], [0, 3]);
});

test('web: no cuentan las de otro producto, las de otro paciente, las canceladas ni las reservadas antes', async () => {
  const db = d1DePrueba();
  await web(db);
  await agendar(db, { plan: 'transformacion:3', ahora: despues(1) });
  await agendar(db, { plan: 'evaluacion', ahora: despues(1) });
  await agendar(db, { paciente: luis, ahora: despues(1) });
  const c = await agendar(db, { ahora: despues(1) });
  await db.prepare("UPDATE reservas SET estado = 'cancelada' WHERE id = ?1").bind(c.reserva).run();
  await agendar(db, { ahora: despues(-48), fecha: '2026-10-20' });
  assert.equal((await de(db, 's:s1')).faltan, 2);
});

test('web: reconoce al paciente por la ficha de su primera cita aunque quien paga tenga otro documento', async () => {
  const db = d1DePrueba();
  await web(db, { dni: '99999999' });
  await db.prepare("INSERT INTO clientes (id, nombre, dni, creado_en) VALUES ('cp', 'Luis', '87654321', ?1)").bind(t0.toISOString()).run();
  await db.prepare("UPDATE reservas SET cliente_id = 'cp' WHERE id = 'r-s1'").run();
  await agendar(db, { paciente: luis, ahora: despues(1) });
  await agendar(db, { paciente: { ...ana, dni: '99999999' }, ahora: despues(1) });
  assert.equal((await de(db, 's:s1')).faltan, 1);
});

test('web sin primera cita («ya tiene cita»): cuenta sus links, y la reservada antes si es desde el día anterior', async () => {
  const db = d1DePrueba();
  await web(db, { conReserva: false });
  assert.equal((await de(db, 's:s1')).faltan, 3);
  await agendar(db, { ahora: despues(-24 * 30), fecha: '2026-10-04' });
  await agendar(db, { ahora: despues(-24 * 20), fecha: '2026-10-03' });
  await agendar(db, { ahora: despues(1), fecha: '2026-10-12' });
  assert.equal((await de(db, 's:s1')).faltan, 1);
});

test('una cita cuenta para una sola suscripción: la que empezó más tarde antes de reservarla', async () => {
  const db = d1DePrueba();
  await web(db, { id: 's1' });
  await web(db, { id: 's2', creada: despues(24) });
  await agendar(db, { ahora: despues(2) });
  await agendar(db, { ahora: despues(30) });
  assert.deepEqual([(await de(db, 's:s1')).faltan, (await de(db, 's:s2')).faltan], [1, 1]);
});

test('el link creado desde una fila manda sobre la regla y no se cuenta dos veces', async () => {
  const db = d1DePrueba();
  await web(db, { id: 's1' });
  await web(db, { id: 's2', creada: despues(1) });
  await agendar(db, { clave: 's:s1', ahora: despues(2) });
  assert.deepEqual([(await de(db, 's:s1')).faltan, (await de(db, 's:s2')).faltan], [1, 2]);
});

test('hecha a mano asignada: cuentan además las citas del paciente reservadas desde que se asignó', async () => {
  const db = d1DePrueba();
  await externa(db);
  await agendar(db, { ahora: despues(-5) });
  await agendar(db, { clave: 'x:abc', cita: '2', ahora: t0 });
  await agendar(db, { ahora: despues(5) });
  await agendar(db, { plan: 'acompanamiento:3', ahora: despues(5) });
  const f = await de(db, 'x:abc');
  assert.deepEqual([f.dadas, f.usadas, f.faltan], [5, 3, 2]);
});

test('hecha a mano: una cita suelta anterior a asignarla ya va en «qué cita es» y no se cuenta dos veces', async () => {
  const db = d1DePrueba();
  await externa(db);
  await agenda.crearLink(db, { id: 'SIN', tokenHash: 'h-sin', tipo: 's60', creadoPor: 'r@x.pe', ahora: t0, plan: 'constancia:3', cita: '1', susClave: 'x:abc' });
  await agendar(db, { ahora: despues(24) });
  await agendar(db, { clave: 'x:abc', cita: '2', ahora: despues(24 * 7) });
  const f = await de(db, 'x:abc');
  assert.deepEqual([f.dadas, f.usadas, f.faltan], [5, 2, 3]);
});

test('aviso de pago nuevo: se enciende con un cobro posterior al arranque y se apaga con «Visto» hasta el siguiente', async () => {
  const db = d1DePrueba();
  await web(db);
  await desde(db, '2026-11-01T00:00:00.000Z');
  assert.equal((await de(db, 's:s1')).nuevo, false);
  await desde(db);
  assert.equal((await de(db, 's:s1')).nuevo, true);
  await citas.marcarVisto(db, { clave: 's:s1', cobros: 1, por: 'romi@x.pe', ahora: t0 });
  assert.equal((await de(db, 's:s1')).nuevo, false);
  await sus.registrarCobro(db, { suscripcionId: 's1', mpPaymentId: 's1-p2', estado: 'approved', montoCentimos: 36000, ahora: despues(1) });
  assert.equal((await de(db, 's:s1')).nuevo, true);
});

test('aviso de pago nuevo: se apaga al quedar al día con una cita reservada después del cobro; adelantada, sigue', async () => {
  const db = d1DePrueba();
  await desde(db);
  await web(db, { producto: 'acompanamiento', conReserva: false });
  await agendar(db, { plan: 'acompanamiento:3', ahora: despues(1), fecha: '2026-10-07' });
  const f = await de(db, 's:s1');
  assert.deepEqual([f.faltan, f.nuevo], [0, false]);
  await web(db, { id: 's2', producto: 'acompanamiento', dni: '87654321' });
  const g = await de(db, 's:s2');
  assert.deepEqual([g.faltan, g.nuevo], [0, true]);
});

test('aviso de pago nuevo en una hecha a mano: manda la fecha del cobro, no cuándo se cargó', async () => {
  const db = d1DePrueba();
  await externa(db);
  await desde(db, '2026-11-01T00:00:00.000Z');
  assert.equal((await de(db, 'x:abc')).nuevo, false);
  await desde(db);
  assert.equal((await de(db, 'x:abc')).nuevo, true);
});

test('próximo cobro: el de Mercado Pago; en la web activa sin dato, un mes tras el último; sin vigencia, ninguno', async () => {
  const db = d1DePrueba();
  await web(db);
  await db.prepare("UPDATE suscripciones SET estado = 'activa', ultimo_cobro_en = '2026-10-05T15:00:00.000Z' WHERE id = 's1'").run();
  assert.equal((await de(db, 's:s1')).proximo, '2026-11-04T15:00:00.000Z');
  await citas.guardarProximo(db, { clave: 's:s1', fecha: '2026-11-05T19:00:00.000Z', ahora: t0 }).run();
  assert.equal((await de(db, 's:s1')).proximo, '2026-11-05T19:00:00.000Z');
  await db.prepare("UPDATE suscripciones SET estado = 'cancelada' WHERE id = 's1'").run();
  assert.equal((await de(db, 's:s1')).proximo, null);
  await externa(db);
  assert.equal((await de(db, 'x:abc')).proximo, null);
  await citas.guardarProximo(db, { clave: 'x:abc', fecha: '2026-11-06T19:00:00.000Z', ahora: t0 }).run();
  assert.equal((await de(db, 'x:abc')).proximo, '2026-11-06T19:00:00.000Z');
  await db.prepare("UPDATE sus_externas SET estado_mp = 'cancelled'").run();
  assert.equal((await de(db, 'x:abc')).proximo, null);
});

test('hecha a mano sin asignar: sale con lo que sabe Mercado Pago y el plan sugerido', async () => {
  const db = d1DePrueba();
  await externa(db);
  const f = await de(db, 'x:abc');
  assert.deepEqual([f.origen, f.sin_asignar, f.nombre, f.pagador, f.cobros, f.faltan, f.monto_centimos],
    ['mano', true, null, 'pagador01', 2, null, 36000]);
  assert.deepEqual(f.sugerido, { producto: 'constancia', duracion: '3', citasPorCobro: null });
  assert.equal(f.reason, '3 meses - 2 sesiones mes');
});

test('hecha a mano sin cobros: sale solo mientras siga vigente, sin nada por agendar', async () => {
  const db = d1DePrueba();
  await externa(db, { cobros: 0 });
  const f = await de(db, 'x:abc');
  assert.deepEqual([f.cobros, f.pendiente, f.nuevo], [0, false, false]);
  assert.deepEqual(await citas.filasPorAgendar(db, t0), []);
  await db.prepare("UPDATE sus_externas SET estado_mp = 'cancelled'").run();
  assert.equal(await de(db, 'x:abc'), null);
});

test('al usar el primer link se une el paciente con su plan; lo usado antes sale de «qué cita»', async () => {
  const db = d1DePrueba();
  await externa(db);
  await agendar(db, { clave: 'x:abc', cita: '2' });
  const f = await de(db, 'x:abc');
  assert.deepEqual([f.sin_asignar, f.nombre, f.plan, f.dadas, f.usadas, f.faltan], [false, 'Ana Pérez', 'constancia:3', 5, 2, 3]);
});

test('un segundo link no cambia quién es ni lo usado antes; cancelar su cita hace que vuelva a faltar', async () => {
  const db = d1DePrueba();
  await externa(db);
  await agendar(db, { clave: 'x:abc', cita: '2' });
  const b = await agendar(db, { clave: 'x:abc', cita: '5', paciente: luis });
  let f = await de(db, 'x:abc');
  assert.deepEqual([f.nombre, f.faltan], ['Ana Pérez', 2]);
  await db.prepare("UPDATE reservas SET estado = 'cancelada' WHERE id = ?1").bind(b.reserva).run();
  f = await de(db, 'x:abc');
  assert.equal(f.faltan, 3);
});

test('hecha a mano fuera de catálogo: cuenta las citas por cobro que puso el equipo', async () => {
  const db = d1DePrueba();
  await externa(db, { reason: '2 meses-4 sesiones mes' });
  await agendar(db, { clave: 'x:abc', cita: '1', plan: 'otro', cpc: 4 });
  const f = await de(db, 'x:abc');
  assert.deepEqual([f.plan, f.citas_por_cobro, f.dadas, f.faltan], ['otro', 4, 8, 7]);
});

test('un link sin usar no resta, pero la fila lo muestra', async () => {
  const db = d1DePrueba();
  await web(db);
  await agenda.crearLink(db, { id: 'P', tokenHash: 'hp', tipo: 's60', creadoPor: 'r@x.pe', ahora: t0, plan: 'constancia:3', cita: '2', susClave: 's:s1' });
  const f = await de(db, 's:s1');
  assert.deepEqual([f.faltan, f.links_sin_usar], [2, 1]);
});

test('ajuste manual: se suma a «Faltan»; la fila al día solo sale al pedir todas', async () => {
  const db = d1DePrueba();
  await web(db);
  await desde(db, '2026-11-01T00:00:00.000Z');
  await citas.ajustar(db, { clave: 's:s1', cantidad: -2, motivo: 'agendadas por fuera', por: 'romi@x.pe', ahora: t0 });
  assert.equal((await de(db, 's:s1')).faltan, 0);
  assert.deepEqual(await citas.filasPorAgendar(db, t0), []);
  assert.equal((await citas.filasPorAgendar(db, t0, { todas: true })).length, 1);
});

test('la fila sigue aunque la suscripción terminara; la de prueba interna no sale', async () => {
  const db = d1DePrueba();
  await web(db, { id: 's1', estado: 'terminada' });
  await web(db, { id: 's2', producto: 'prueba', conReserva: false });
  assert.deepEqual((await citas.filasPorAgendar(db, t0)).map((f) => f.clave), ['s:s1']);
});

test('orden: pago nuevo, sin asignar y después el resto; dentro, el cobro más reciente primero', async () => {
  const db = d1DePrueba();
  await web(db, { id: 's1', cobros: 1, dni: '11111111' });
  await externa(db, { pre: 'abc', cobros: 1 });
  await web(db, { id: 's3', cobros: 3, dni: '33333333' });
  await web(db, { id: 's4', cobros: 2, dni: '44444444' });
  await desde(db, '2026-11-01T00:00:00.000Z');
  assert.deepEqual((await citas.filasPorAgendar(db, t0)).map((f) => f.clave), ['x:abc', 's:s3', 's:s4', 's:s1']);
  await db.prepare("INSERT INTO suscripcion_cobros (id, suscripcion_id, mp_payment_id, numero, estado, monto_centimos, creado_en) VALUES ('z', 's1', 'z', 2, 'approved', 36000, '2026-11-02T00:00:00.000Z')").run();
  assert.equal((await citas.filasPorAgendar(db, t0))[0].clave, 's:s1');
});

test('quitar paciente: la hecha a mano vuelve a «sin asignar», conserva sus cobros y suelta las citas de ese link', async () => {
  const db = d1DePrueba();
  await externa(db);
  await agendar(db, { clave: 'x:abc', cita: '2' });
  await citas.ajustar(db, { clave: 'x:abc', cantidad: -3, motivo: 'del paciente equivocado', por: 'r@x.pe', ahora: t0 });
  assert.equal(await citas.quitarPaciente(db, { clave: 'x:abc', ahora: t0 }), true);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM citas_ajustes').first()).n, 0);
  const f = await de(db, 'x:abc');
  assert.deepEqual([f.sin_asignar, f.nombre, f.cobros, f.faltan], [true, null, 2, null]);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM links_agenda WHERE sus_clave IS NOT NULL').first()).n, 0);
  assert.equal(await citas.quitarPaciente(db, { clave: 's:s1', ahora: t0 }), false);
});

test('hecha a mano: la fila trae lo que el último cobro leído dice de quien paga; sin leer, nada', async () => {
  const db = d1DePrueba();
  await externa(db);
  assert.equal((await de(db, 'x:abc')).quien_paga, null);
  // Datos inventados. El cobro 2 es el más reciente pero aún no se leyó: vale el 1.
  await db.prepare(`UPDATE sus_externa_cobros SET pagador_documento = '00000001', pagador_correo = 'pagador01@correo.pe', titular_nombre = 'ANA EJEMPLO',
    pagador_en = ?1 WHERE mp_payment_id = 'abc-p1'`).bind(t0.toISOString()).run();
  assert.deepEqual((await de(db, 'x:abc')).quien_paga, { documento: '00000001', correo: 'pagador01@correo.pe', titular: 'ANA EJEMPLO', titular_documento: null });
});

test('hecha a mano: un RUC de empresa como documento de quien paga no se muestra; queda el del titular', async () => {
  const db = d1DePrueba();
  await externa(db);
  await db.prepare(`UPDATE sus_externa_cobros SET pagador_documento = '20000000001', titular_nombre = 'ANA EJEMPLO', titular_documento = '00000002',
    pagador_en = ?1 WHERE mp_payment_id = 'abc-p1'`).bind(t0.toISOString()).run();
  assert.deepEqual((await de(db, 'x:abc')).quien_paga, { documento: null, correo: null, titular: 'ANA EJEMPLO', titular_documento: '00000002' });
  assert.equal(citas.documentoDePersona('10000000019'), '10000000019'); // RUC de persona natural: se queda
});

// Plan Parejas (tarea 10). Datos inventados: Ana (orden 1, reserva rA) y Beto (orden 2, reserva rB); madre 'm1'.
// `salio`: 1 o 2, la persona que salió (su hija lleva los cobros congelados).
async function pareja(db, { cobros = 1, producto = 'pareja_constancia', salio = null, cobrosHija = cobros, confirmadas = true } = {}) {
  const cli = (id, nombre, wsp) => db.prepare('INSERT INTO clientes (id, nombre, whatsapp, dni, creado_en) VALUES (?1, ?2, ?3, ?4, ?5)')
    .bind(id, nombre, wsp, `4000000${id.slice(-1)}`, t0.toISOString()).run();
  await cli('pc1', 'Ana Prueba', '+51999000001');
  await cli('pc2', 'Beto Prueba', '+51999000002');
  const reserva = (id, orden, cliente) => db.prepare(
    `INSERT INTO reservas (id, token, producto, duracion_meses, monto_centimos, peso_tope, nutricionista_id, inicio_utc, fecha_lima, modalidad,
       estado, creado_en, actualizado_en, cliente_id, pareja_id, pareja_orden, forma_pago)
     VALUES (?1, ?2, ?3, 3, 0, 1, 'nico', ?7, '2026-10-06', 'presencial', ?8, ?4, ?4, ?5, 'rA', ?6, 'mensual')`,
  ).bind(id, `t${id}`, producto, t0.toISOString(), cliente, orden, `2026-10-06T1${4 + orden}:00:00Z`, confirmadas ? 'confirmada' : 'apartada').run();
  await reserva('rA', 1, 'pc1');
  await reserva('rB', 2, 'pc2');
  await sus.crear(db, { id: 'm1', token: 'tm', reserva_id: 'rA', nombre: 'Ana Prueba', email: 'ana@x.pe', dni: '40000001', whatsapp: '+51999000001',
    producto, duracion_meses: 3, cuota_centimos: 65000, precio_mes_centimos: 42000, estado: 'activa', cobros_aprobados: 0,
    mp_preapproval_id: 'pre-m1', personas: salio ? 1 : 2, creado_en: t0.toISOString() });
  for (let k = 1; k <= cobros; k++) {
    await sus.registrarCobro(db, { suscripcionId: 'm1', mpPaymentId: `m1-p${k}`, estado: 'approved', montoCentimos: 65000, ahora: new Date(t0.getTime() + k * 1000) });
  }
  if (salio) {
    await sus.crear(db, { id: 'h1', token: 'th', reserva_id: salio === 1 ? 'rA' : 'rB', nombre: 'Ana Prueba', dni: '40000001', whatsapp: '+51999000001',
      producto, duracion_meses: 3, cuota_centimos: 32500, precio_mes_centimos: 42000, estado: 'cancelada', cobros_aprobados: cobrosHija,
      personas: 1, creado_en: t0.toISOString() });
    await db.prepare("UPDATE suscripciones SET pareja_de = 'm1' WHERE id = 'h1'").run();
  }
}

test('pareja con 1 cobro: dos filas de 3 citas cada una', async () => {
  const db = d1DePrueba();
  await pareja(db);
  assert.equal(await de(db, 's:m1'), null);
  const [a, b] = [await de(db, 's:m1:1'), await de(db, 's:m1:2')];
  assert.deepEqual([a.nombre, a.plan, a.pareja, a.dadas, a.usadas, a.faltan, a.cobros, a.cobros_total],
    ['Ana Prueba', 'pareja_constancia:3', { con: 'Beto Prueba' }, 3, 1, 2, 1, 3]);
  assert.deepEqual([b.nombre, b.whatsapp, b.pareja, b.dadas, b.faltan], ['Beto Prueba', '+51999000002', { con: 'Ana Prueba' }, 3, 2]);
  const claves = (await citas.filasPorAgendar(db, t0, { todas: true })).map((f) => f.clave).sort();
  assert.deepEqual(claves, ['s:m1:1', 's:m1:2']);
});

test('un link usado con s:<id>:2 descuenta solo a la persona 2', async () => {
  const db = d1DePrueba();
  await pareja(db);
  await agendar(db, { clave: 's:m1:2', plan: 'pareja_constancia:3', paciente: { ...luis, nombre: 'Beto Prueba' }, ahora: despues(1) });
  assert.equal((await de(db, 's:m1:1')).faltan, 2);
  assert.equal((await de(db, 's:m1:2')).faltan, 1);
});

test('quien salió queda con los cobros de su hija y sin pendiente; la que sigue tiene los de la madre', async () => {
  const db = d1DePrueba();
  // Sale Beto tras el cobro 1; la madre sigue y cobra el 2.
  await pareja(db, { cobros: 2, salio: 2, cobrosHija: 1 });
  const [a, b] = [await de(db, 's:m1:1'), await de(db, 's:m1:2')];
  assert.deepEqual([a.cobros, a.dadas, a.faltan, a.salio ?? false], [2, 5, 4, false]);
  assert.equal(a.junta, undefined); // tras la salida ya no va junta
  assert.equal(b.junta, undefined);
  assert.deepEqual([b.cobros, b.dadas, b.faltan, b.salio, b.nuevo, b.proximo], [1, 3, 2, true, false, null]);
  // Con el cobro 3 de la madre, la persona que salió no se mueve.
  await sus.registrarCobro(db, { suscripcionId: 'm1', mpPaymentId: 'm1-p3', estado: 'approved', montoCentimos: 32500, ahora: despues(1) });
  assert.equal((await de(db, 's:m1:2')).cobros, 1);
  assert.equal((await de(db, 's:m1:1')).cobros, 3);
  // La hija no sale como fila propia.
  const claves = (await citas.filasPorAgendar(db, t0, { todas: true })).map((f) => f.clave);
  assert.equal(claves.some((c) => c === 's:h1'), false);
  // Si ya agendó todo lo que tenía, no queda pendiente.
  await citas.ajustar(db, { clave: 's:m1:2', cantidad: -2, motivo: 'agendó', por: 'x', ahora: t0 });
  assert.equal((await de(db, 's:m1:2')).pendiente, false);
});

test('las individuales siguen con s:<id> y sin cambios', async () => {
  const db = d1DePrueba();
  await web(db, { cobros: 1 });
  const f = await de(db, 's:s1');
  assert.equal(f.clave, 's:s1');
  assert.equal(f.pareja, undefined);
  assert.equal(f.salio, undefined);
  assert.equal(f.junta, undefined);
  assert.equal(await de(db, 's:s1:1'), null);
  assert.deepEqual([f.nombre, f.plan, f.dadas, f.faltan], ['Ana Pérez', 'constancia:3', 3, 2]);
});

test('marcar visto y ajustar funcionan con la clave de cada persona', async () => {
  const db = d1DePrueba();
  await pareja(db);
  await desde(db);
  assert.equal((await de(db, 's:m1:2')).nuevo, true);
  await citas.marcarVisto(db, { clave: 's:m1:2', cobros: 1, por: 'x', ahora: t0 });
  assert.equal((await de(db, 's:m1:2')).nuevo, false);
  assert.equal((await de(db, 's:m1:1')).nuevo, true);
  await citas.ajustar(db, { clave: 's:m1:1', cantidad: -1, motivo: 'ya', por: 'x', ahora: t0 });
  assert.equal((await de(db, 's:m1:1')).faltan, 1);
  assert.equal((await de(db, 's:m1:2')).faltan, 2);
});

test('aviso de cobro de pareja: un correo con las dos personas', async () => {
  const db = d1DePrueba();
  await pareja(db, { cobros: 2 });
  const correos = [];
  const env = { CORREOS_EQUIPO: JSON.stringify({ romina: 'r@x.pe', irene: 'i@x.pe', alejandro: 'a@x.pe' }) };
  const deps = { db, ahora: () => t0, sendEmail: async (c) => { correos.push(c); return true; } };
  await agendar(db, { clave: 's:m1:1', plan: 'pareja_constancia:3', ahora: despues(1) });
  await externas.avisarCobro(deps, env, 's:m1', { monto: 65000, nombre: 'Ana Prueba', titulo: 'Pareja Constancia', numero: 2, cobros: 3 });
  const paraRomina = correos.filter((c) => c.to.includes('r@x.pe'));
  assert.equal(paraRomina.length, 1);
  const html = paraRomina[0].html;
  assert.match(html, /Ana Prueba/);
  assert.match(html, /Beto Prueba/);
  assert.match(html, /Faltan agendar/);
  assert.match(html, /<strong>3<\/strong>/);
  assert.match(html, /<strong>4<\/strong>/);
});
