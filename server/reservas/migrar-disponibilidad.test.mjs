import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from './d1-prueba.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';
import * as repo from './repo.mjs';
import { cargarConfig, guardarCambios } from './repo-disponibilidad.mjs';
import { resolverDia } from './config-disponibilidad.mjs';
import { horasLibres } from './disponibilidad.mjs';
import { normalizarEvento, eventoParaMigrar, crearGoogle, _limpiarCachesGoogle } from './google.mjs';
import { inicioUtcMin, sumarDias, diasEntre } from './tiempo.mjs';
import { planMigracion, candidatosMigracion, huellaDe, MAX_BORRADOS_POR_CORRIDA } from './migrar-disponibilidad.mjs';
import { handleMigrar, handleDeshacer } from '../handlers/equipo-disponibilidad.mjs';
import { makeEquipoDeps } from '../equipo/deps.mjs';

// Lunes 30-nov-2026, 7:00 en Lima. La migración mira del 30-nov-2026 al 4-ene-2028.
const AHORA = new Date('2026-11-30T12:00:00Z');
const HOY = '2026-11-30';
const HASTA = sumarDias(HOY, 400);
const env = {};
const ADMIN = 'alejandro@ejemplo.pe';
const admin = async () => ({ ok: true, email: ADMIN, admin: true });
const URL_MIGRAR = 'https://x.test/api/equipo/disponibilidad/migrar';
const post = (cuerpo, url = URL_MIGRAR) => new Request(url, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo),
});
const leer = async (res) => ({ status: res.status, body: await res.json() });
const h = (hora, min = 0) => hora * 60 + min;

// ─── Eventos de Google falsos (la forma cruda de la API) ───

let seq = 0;
const dia = (titulo, desde, hasta = sumarDias(desde, 1), extra = {}) => ({
  id: `ev${++seq}`, summary: titulo, start: { date: desde }, end: { date: hasta }, updated: '2026-11-29T10:00:00.000Z', ...extra,
});
const conHora = (titulo, fecha, desdeMin, hastaMin, extra = {}) => ({
  id: `ev${++seq}`, summary: titulo, start: { dateTime: inicioUtcMin(fecha, desdeMin) },
  end: { dateTime: inicioUtcMin(fecha, hastaMin) }, updated: '2026-11-29T10:00:00.000Z', ...extra,
});
const limites = (ev) => [Date.parse(ev.start.date ? inicioUtcMin(ev.start.date, 0) : ev.start.dateTime),
  Date.parse(ev.end.date ? inicioUtcMin(ev.end.date, 0) : ev.end.dateTime)];

// Un calendario en memoria: lo que la web lee (listarEventos), lo que lee la
// migración (listarParaMigrar) y los borrados. Nunca toca Google.
function calendario(crudos, { falla = () => false, cambiado = () => false, despuesIncompleto = false } = {}) {
  const vivos = new Map(crudos.map((e) => [e.id, e]));
  const borrados = [];
  const enRango = (d, h2) => [...vivos.values()].filter((e) => {
    const [ini, fin] = limites(e);
    return ini < Date.parse(h2) && fin > Date.parse(d);
  });
  return {
    vivos, borrados,
    agregar: (e) => vivos.set(e.id, e),
    google: {
      listarEventos: async (d, h2) => enRango(d, h2).map(normalizarEvento),
      listarParaMigrar: async (d, h2) => enRango(d, h2).map(eventoParaMigrar),
      listarDespues: async (d) => ({ eventos: enRango(d, '9999-12-31T00:00:00Z').map(eventoParaMigrar), completo: !despuesIncompleto }),
      eliminarEvento: async (id, opciones) => {
        if (falla(id)) throw new Error('Google events.delete 500');
        if (cambiado(id)) return 'cambiado';
        borrados.push({ id, opciones });
        return vivos.delete(id) ? 'borrado' : 'ya-borrado';
      },
    },
  };
}

function deps(cal, o = {}) {
  return { db: d1DePrueba(), ahora: () => AHORA, nutricionistas, acceso: admin, google: cal.google, calendarioAvisos: true, ...o };
}

const migrar = async (d, cuerpo) => leer(await handleMigrar(post(cuerpo), env, d));
const lista = (d) => migrar(d, { aplicar: false });
async function aplicar(d) {
  const { body } = await lista(d);
  return migrar(d, { aplicar: true, huella: body.huella });
}

const conteo = async (db, tabla) => (await db.prepare(`SELECT COUNT(*) n FROM ${tabla}`).first()).n;

async function planDe(crudos, db = d1DePrueba()) {
  const config = await cargarConfig(db, { desde: HOY, hasta: HASTA });
  return planMigracion({ eventos: crudos.map(eventoParaMigrar), config, nutricionistas, desde: HOY, hasta: HASTA });
}
const itemDe = (plan, titulo) => plan.eventos.find((it) => it.titulo === titulo);

// ─── Lo que pide el brief ───

test('«Nico solo virtual» de día completo: Nico solo por video con sus horas de la semana', async () => {
  const plan = await planDe([dia('Nico solo virtual', '2026-12-03')]);
  const it = itemDe(plan, 'Nico solo virtual');
  assert.equal(it.accion, 'convertir');
  assert.equal(it.borrar, true);
  assert.equal(it.fecha, '2026-12-03');
  assert.deepEqual(it.cambios, [{ tipo: 'dia-nutri', fecha: '2026-12-03', nutricionistaId: 'nico', tramos: [[660, 1200]], modalidad: 'video' }]);
  assert.deepEqual(it.seVuelve, ['El jue 3 la web ofrecerá a Nico solo por video, de 11:00 a 20:00.']);
  assert.deepEqual(plan.cambios, it.cambios);
  assert.equal(plan.apagar, true);
  // La forma del brief.
  assert.deepEqual(candidatosMigracion({ eventos: [eventoParaMigrar(dia('Nico solo virtual', '2026-12-03'))],
    config: await cargarConfig(d1DePrueba(), { desde: HOY, hasta: HASTA }), nutricionistas, desde: HOY, hasta: HASTA })
    .map(({ fecha, cambios, accion }) => ({ fecha, cambios, accion })), [{ fecha: '2026-12-03', cambios: it.cambios, accion: 'convertir' }]);
});

test('«solo virtual» sin nombre: un cambio por cada nutri que viene ese día', async () => {
  const plan = await planDe([dia('solo virtual', '2026-12-10')]);
  // Jueves: Nico, Jussara y Paolo vienen; Paola no.
  assert.deepEqual(itemDe(plan, 'solo virtual').cambios, [
    { tipo: 'dia-nutri', fecha: '2026-12-10', nutricionistaId: 'nico', tramos: [[660, 1200]], modalidad: 'video' },
    { tipo: 'dia-nutri', fecha: '2026-12-10', nutricionistaId: 'jussara', tramos: [[600, 1020]], modalidad: 'video' },
    { tipo: 'dia-nutri', fecha: '2026-12-10', nutricionistaId: 'paolo', tramos: [[840, 1200]], modalidad: 'video' },
  ]);
});

test('«Paola no viene»: tramos vacíos', async () => {
  const plan = await planDe([dia('Paola no viene', '2026-12-07')]);
  assert.deepEqual(itemDe(plan, 'Paola no viene').cambios, [{ tipo: 'dia-nutri', fecha: '2026-12-07', nutricionistaId: 'paola', tramos: [] }]);
});

test('«feriado» y «cerrado»: día del equipo cerrado', async () => {
  const plan = await planDe([dia('Feriado Navidad', '2026-12-25'), dia('CERRADO', '2026-12-31')]);
  assert.deepEqual(itemDe(plan, 'Feriado Navidad').cambios, [{ tipo: 'dia-equipo', fecha: '2026-12-25', cerrado: true }]);
  assert.deepEqual(itemDe(plan, 'CERRADO').cambios, [{ tipo: 'dia-equipo', fecha: '2026-12-31', cerrado: true }]);
});

test('«bloqueo» sin nombre de 9:30 a 20:00 el 8-dic: día cerrado, porque tapa todo el consultorio', async () => {
  const plan = await planDe([conHora('bloqueo', '2026-12-08', h(9, 30), h(20)), conHora('BLOQUEO', '2026-12-09', h(8), h(20))]);
  const it = itemDe(plan, 'bloqueo');
  assert.equal(it.accion, 'convertir');
  assert.equal(it.borrar, true);
  assert.deepEqual(it.cambios, [{ tipo: 'dia-equipo', fecha: '2026-12-08', cerrado: true }]);
  assert.equal(it.horas, 'el mar 8-dic de 9:30 a 20:00');
  assert.deepEqual(itemDe(plan, 'BLOQUEO').cambios, [{ tipo: 'dia-equipo', fecha: '2026-12-09', cerrado: true }]);
});

test('con hora: «Pago Dev Coach» no se migra; un «bloqueo» corto, con nombre o libre sigue bloqueando', async () => {
  const plan = await planDe([
    conHora('Pago Dev Coach', '2026-12-03', h(10), h(11)),
    conHora('bloqueo', '2026-12-15', h(15), h(17)),
    conHora('bloqueo nico', '2026-12-16', h(8), h(21)),
    conHora('bloqueo libre', '2026-12-17', h(8), h(21), { transparency: 'transparent' }),
    conHora('bloqueo con invitados', '2026-12-18', h(8), h(21), { attendees: [{ email: 'alguien@ejemplo.pe' }] }),
  ]);
  assert.equal(itemDe(plan, 'Pago Dev Coach'), undefined);
  for (const titulo of ['bloqueo', 'bloqueo nico', 'bloqueo libre', 'bloqueo con invitados']) {
    const it = itemDe(plan, titulo);
    assert.equal(it.accion, 'sin-efecto', titulo);
    assert.equal(it.borrar, false, titulo);
    assert.match(it.motivo, /Sigue bloqueando como hoy/, titulo);
  }
  assert.match(itemDe(plan, 'bloqueo').motivo, /No tapa todo el horario del consultorio del mar 15-dic \(10:00 a 20:00\)/);
  assert.deepEqual(plan.cambios, []);
});

test('«Nico viene» no tiene efecto: se queda en Google, como hoy', async () => {
  const plan = await planDe([dia('Nico viene', '2026-12-12'), dia('Cumpleaños de la oficina', '2026-12-14')]);
  for (const titulo of ['Nico viene', 'Cumpleaños de la oficina']) {
    assert.equal(itemDe(plan, titulo).accion, 'sin-efecto');
    assert.equal(itemDe(plan, titulo).borrar, false);
  }
  assert.match(itemDe(plan, 'Nico viene').motivo, /«viene» no saca a nadie/);
});

test('«solo virtual» de una nutri que ese día solo atiende presencial: no viene', async () => {
  const db = d1DePrueba();
  await guardarCambios(db, { cambios: [{ tipo: 'dia-nutri', fecha: '2026-12-10', nutricionistaId: 'paola', tramos: [[600, 720]], modalidad: 'presencial' }],
    por: ADMIN, ahora: AHORA });
  const plan = await planDe([dia('Paola solo virtual', '2026-12-10')], db);
  assert.deepEqual(itemDe(plan, 'Paola solo virtual').cambios, [{ tipo: 'dia-nutri', fecha: '2026-12-10', nutricionistaId: 'paola', tramos: [] }]);
});

test('un evento que empezó antes de hoy pasa al panel desde hoy y no se borra', async () => {
  const plan = await planDe([dia('vacas paolo', '2026-11-27', '2026-12-03')]);
  const it = itemDe(plan, 'vacas paolo');
  assert.equal(it.accion, 'convertir');
  assert.equal(it.borrar, false);
  assert.deepEqual(it.fechas, ['2026-11-30', '2026-12-01', '2026-12-02']);
  // Lunes 30 viene; martes 1 le toca (cada dos semanas desde el 20-oct); los miércoles no viene.
  assert.deepEqual(it.cambios, [{ tipo: 'dia-nutri', fecha: '2026-11-30', nutricionistaId: 'paolo', tramos: [] },
    { tipo: 'dia-nutri', fecha: '2026-12-01', nutricionistaId: 'paolo', tramos: [] }]);
  assert.match(it.motivo, /no se borra de Google: empezó antes de hoy/);
});

test('un evento que sigue después de los 400 días frena la migración', async () => {
  const plan = await planDe([dia('Paola no viene', sumarDias(HASTA, -1), sumarDias(HASTA, 3))]);
  assert.equal(itemDe(plan, 'Paola no viene').accion, 'no-se-puede');
  assert.equal(plan.problemas.length, 1);
});

test('un bloqueo que cerraría horas que hoy se venden no se convierte', async () => {
  const db = d1DePrueba();
  // Paola abre antes ese día, de 8:00 a 10:00 por video: el bloqueo de 9:30 no la tapa a las 8.
  await guardarCambios(db, { cambios: [{ tipo: 'dia-nutri', fecha: '2026-12-08', nutricionistaId: 'paola', tramos: [[480, 600]], modalidad: 'video' }],
    por: ADMIN, ahora: AHORA });
  const plan = await planDe([conHora('bloqueo', '2026-12-08', h(9, 30), h(20))], db);
  const it = itemDe(plan, 'bloqueo');
  assert.equal(it.accion, 'sin-efecto');
  assert.equal(it.borrar, false);
  assert.match(it.motivo, /cambiaría las horas que se venden el mar 8-dic/);
  assert.deepEqual(plan.cambios, []);
});

test('la huella cambia si cambia la lista', async () => {
  const ev = dia('Nico solo virtual', '2026-12-03');
  const a = await huellaDe(await planDe([ev]));
  assert.equal(a, await huellaDe(await planDe([{ ...ev }])));
  // Editado en Google, otro evento, u otro estado del panel: otra huella.
  assert.notEqual(a, await huellaDe(await planDe([{ ...ev, updated: '2026-11-30T09:00:00.000Z' }])));
  assert.notEqual(a, await huellaDe(await planDe([ev, dia('Nico viene', '2026-12-12')])));
  const db = d1DePrueba();
  await guardarCambios(db, { cambios: [{ tipo: 'dia-nutri', fecha: '2026-12-03', nutricionistaId: 'nico', tramos: [[600, 720]], modalidad: 'ambas' }],
    por: ADMIN, ahora: AHORA });
  assert.notEqual(a, await huellaDe(await planDe([ev], db)));
});

// ─── La API ───

test('401 sin sesión, 403 sin admin, 405 si no es POST, 400 sin «aplicar» o sin huella', async () => {
  const cal = calendario([]);
  assert.equal((await handleMigrar(post({ aplicar: false }), env, deps(cal, { acceso: async () => ({ ok: false }) }))).status, 401);
  const noAdmin = deps(cal, { acceso: async () => ({ ok: true, email: 'romi@ejemplo.pe', admin: false }) });
  assert.deepEqual(await migrar(noAdmin, { aplicar: false }), { status: 403, body: { ok: false, error: 'La migración es solo para súper usuarios.' } });
  assert.equal((await handleMigrar(new Request(URL_MIGRAR), env, deps(cal))).status, 405);
  assert.equal((await migrar(deps(cal), {})).status, 400);
  assert.equal((await migrar(deps(cal), { aplicar: 'sí' })).status, 400);
  assert.equal((await migrar(deps(cal), { aplicar: true })).status, 400);
  assert.equal((await migrar(deps(cal), { aplicar: true, huella: 'x' })).status, 400);
});

test('503 si no se puede leer Google', async () => {
  const d = deps(calendario([]), { google: { listarParaMigrar: async () => { throw new Error('Google 500'); },
    listarDespues: async () => ({ eventos: [], completo: true }) } });
  assert.equal((await migrar(d, { aplicar: false })).status, 503);
});

test('con aplicar: false no escribe nada ni borra nada', async () => {
  const cal = calendario([dia('Nico solo virtual', '2026-12-03'), conHora('bloqueo', '2026-12-08', h(9, 30), h(20))]);
  const d = deps(cal);
  const antes = [await conteo(d.db, 'disp_dia'), await conteo(d.db, 'disp_ajustes'), await conteo(d.db, 'disp_lotes')];
  const { status, body } = await lista(d);
  assert.equal(status, 200);
  assert.equal(body.aplicado, false);
  assert.match(body.huella, /^[0-9a-f]{64}$/);
  assert.equal(body.desde, HOY);
  assert.equal(body.hasta, HASTA);
  assert.equal(body.aBorrar, 2);
  assert.equal(body.apagarPalabrasClave, true);
  assert.deepEqual(body.eventos.map((e) => [e.titulo, e.accion, e.borrar]), [['Nico solo virtual', 'convertir', true], ['bloqueo', 'convertir', true]]);
  assert.ok(body.frases.includes('Desde el lun 30-nov la web dejará de leer las palabras clave de los eventos de día completo.'));
  assert.deepEqual([await conteo(d.db, 'disp_dia'), await conteo(d.db, 'disp_ajustes'), await conteo(d.db, 'disp_lotes')], antes);
  assert.equal(cal.borrados.length, 0);
});

test('con aplicar: true guarda, apaga las palabras clave, borra los convertidos y no se deshace', async () => {
  const cal = calendario([dia('Nico solo virtual', '2026-12-03', undefined, { etag: '"e1"' }), conHora('bloqueo', '2026-12-08', h(9, 30), h(20)),
    dia('Nico viene', '2026-12-12')]);
  const d = deps(cal);
  const { status, body } = await aplicar(d);
  assert.equal(status, 200);
  assert.match(body.lote, /^migracion-2026-11-30-[0-9a-f]{8}$/);
  assert.equal(body.quedan, 0);
  assert.deepEqual(body.fallidos, []);
  assert.equal(body.mensaje, 'Guardado. Ya está en la web.');
  assert.deepEqual(cal.borrados.map((b) => b.opciones), [{ avisar: false, etag: '"e1"' }, { avisar: false, etag: null }]);
  assert.deepEqual([...cal.vivos.values()].map((e) => e.summary), ['Nico viene']);
  const config = await cargarConfig(d.db, { desde: HOY, hasta: HASTA });
  assert.equal(resolverDia(config, HOY).palabrasClave, false);
  assert.equal(resolverDia(config, '2026-11-29').palabrasClave, true);
  assert.equal(resolverDia(config, '2026-12-08').cerrado, true);
  assert.deepEqual(resolverDia(config, '2026-12-03').nutris.nico, { tramos: [[660, 1200]], modalidad: 'video', cambio: true });
  // Sus avisos de Google quedan pendientes (avisos-disponibilidad.mjs).
  const { n } = await d.db.prepare('SELECT COUNT(*) n FROM disp_dia WHERE lote = ?1 AND google_pendiente = 1').bind(body.lote).first();
  assert.equal(n, 2);
  assert.deepEqual(await leer(await handleDeshacer(post({ lote: body.lote }, 'https://x.test/api/equipo/disponibilidad/deshacer'), env, d)), {
    status: 409,
    body: { ok: false, error: 'La migración de los eventos de Google no se puede deshacer: esos eventos ya se borraron de Google '
      + 'y, sin estos cambios, la web volvería a vender esos días. Cambia cada día desde el panel.' },
  });
});

test('409 si el calendario cambió desde la lista aprobada: no escribe ni borra', async () => {
  const cal = calendario([dia('Nico solo virtual', '2026-12-03')]);
  const d = deps(cal);
  const { body } = await lista(d);
  cal.agregar(dia('Paola no viene', '2026-12-07'));
  const r = await migrar(d, { aplicar: true, huella: body.huella });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /La lista cambió/);
  assert.equal(await conteo(d.db, 'disp_lotes'), 0);
  assert.equal(cal.borrados.length, 0);
});

test('409 si el panel cambió uno de esos días desde la lista aprobada', async () => {
  const cal = calendario([dia('Nico solo virtual', '2026-12-03')]);
  const d = deps(cal);
  const { body } = await lista(d);
  await guardarCambios(d.db, { cambios: [{ tipo: 'dia-nutri', fecha: '2026-12-03', nutricionistaId: 'nico', tramos: [[600, 720]], modalidad: 'ambas' }],
    por: 'romi@ejemplo.pe', ahora: AHORA });
  assert.equal((await migrar(d, { aplicar: true, huella: body.huella })).status, 409);
  assert.equal(cal.borrados.length, 0);
});

test('422 si algún evento no se puede pasar: nada se guarda ni se borra', async () => {
  const cal = calendario([dia('Nico solo virtual', '2026-12-03'), dia('vacas paola', sumarDias(HASTA, -2), sumarDias(HASTA, 5))]);
  const d = deps(cal);
  const r = await aplicar(d);
  assert.equal(r.status, 422);
  assert.equal(r.body.problemas.length, 1);
  assert.equal(await conteo(d.db, 'disp_lotes'), 0);
  assert.equal(cal.borrados.length, 0);
});

test('un borrado que falla se informa, la web no cambia y la segunda corrida lo termina', async () => {
  let caido = true;
  const crudos = [dia('Nico solo virtual', '2026-12-03'), dia('Paola no viene', '2026-12-07')];
  const cal = calendario(crudos, { falla: (id) => caido && id === crudos[0].id });
  const d = deps(cal);
  const r = await aplicar(d);
  assert.equal(r.status, 200);
  assert.equal(r.body.quedan, 1);
  assert.deepEqual(r.body.fallidos.map((f) => f.titulo), ['Nico solo virtual']);
  assert.match(r.body.mensaje, /Quedan 1 eventos por borrar/);
  // Segunda corrida: ya no hay nada que guardar; solo borra el que quedó.
  caido = false;
  const { body: segunda } = await lista(d);
  assert.deepEqual(segunda.eventos.map((e) => [e.titulo, e.accion, e.borrar, e.cambios.length]), [['Nico solo virtual', 'convertir', true, 0]]);
  assert.equal(segunda.apagarPalabrasClave, false);
  const r2 = await migrar(d, { aplicar: true, huella: segunda.huella });
  assert.equal(r2.body.lote, null);
  assert.equal(r2.body.quedan, 0);
  assert.equal(await conteo(d.db, 'disp_lotes'), 1);
  assert.equal(cal.vivos.size, 0);
  // Tercera: no queda nada que hacer.
  const r3 = await aplicar(d);
  assert.deepEqual([r3.status, r3.body.lote, r3.body.borrados, r3.body.quedan], [200, null, [], 0]);
});

test('muchos eventos: se borran de a pocos y se dice cuántos quedan', async () => {
  const crudos = Array.from({ length: MAX_BORRADOS_POR_CORRIDA + 5 }, (_, i) => dia('Paola no viene', sumarDias('2026-12-07', 7 * i)));
  const cal = calendario(crudos);
  const d = deps(cal);
  const r = await aplicar(d);
  assert.equal(r.body.borrados.length, MAX_BORRADOS_POR_CORRIDA);
  assert.equal(r.body.quedan, 5);
  const r2 = await aplicar(d);
  assert.equal(r2.body.borrados.length, 5);
  assert.equal(r2.body.quedan, 0);
  assert.equal(cal.vivos.size, 0);
});

test('nunca borra avisos del panel, citas de la web ni eventos con invitados', async () => {
  const cal = calendario([
    dia('Paola no viene', '2026-12-07', undefined, { extendedProperties: { private: { origen: 'panel-disponibilidad' } } }),
    dia('Paola no viene · con Romi', '2026-12-14', undefined, { attendees: [{ email: 'romi@ejemplo.pe' }] }),
    conHora('Sesión · Paciente de ejemplo · bloqueo', '2026-12-08', h(8), h(21), { extendedProperties: { private: { ajl_reserva_id: 'r1' } } }),
  ]);
  const d = deps(cal);
  const { body } = await lista(d);
  // El aviso del panel ni aparece; el de invitados pasa al panel pero se queda.
  assert.deepEqual(body.eventos.map((e) => [e.titulo, e.accion, e.borrar]), [
    ['Sesión · Paciente de ejemplo · bloqueo', 'sin-efecto', false],
    ['Paola no viene · con Romi', 'convertir', false],
  ]);
  await migrar(d, { aplicar: true, huella: body.huella });
  assert.equal(cal.borrados.length, 0);
});

// ─── La garantía (R5): /horas idéntico antes y después, fecha por fecha ───

let nc = 0;
async function cita(db, nutri, fecha, desdeMin, { duracion = 60, modalidad = 'video' } = {}) {
  const id = `c${++nc}`;
  await repo.crearRetencion(db, {
    id, token: `t${id}`, producto: 'constancia', duracion_meses: 3, monto_centimos: 108000, peso_tope: 1,
    nutricionista_id: nutri, inicio_utc: inicioUtcMin(fecha, desdeMin), fecha_lima: fecha, modalidad,
    duracion_min: duracion, tope: 99999, topeNutri: 99999, ahora: AHORA,
  });
  await repo.guardarDatosYPagar(db, {
    reserva: await repo.reservaPorId(db, id),
    cliente: { nombre: 'Paciente de ejemplo', nombres: 'Paciente', apellido_paterno: 'De', apellido_materno: 'Ejemplo',
      fecha_nacimiento: '1990-01-01', tipo_documento: 'dni', dni: '00000000', whatsapp: '+51900000000', email: 'paciente@ejemplo.pe' },
    condicionesVersion: 'v', novedades: false, ahora: AHORA,
  });
  await db.prepare("UPDATE reservas SET estado = 'confirmada', retencion_hasta = NULL WHERE id = ?1").bind(id).run();
}

// Lo que vende el motor en todo el rango: cada fecha, modalidad, nutri (y sin filtro) y duración.
async function horasDeTodo(d) {
  const desde = HOY;
  const config = await cargarConfig(d.db, { desde, hasta: HASTA });
  const eventos = await d.google.listarEventos(inicioUtcMin(desde, 0), inicioUtcMin(sumarDias(HASTA, 1), 0));
  const reservas = await repo.reservasActivasEntre(d.db, desde, sumarDias(HASTA, 1), AHORA);
  const salida = new Map();
  for (let i = 0; i <= diasEntre(desde, HASTA); i += 1) {
    const fecha = sumarDias(desde, i);
    const diaR = resolverDia(config, fecha);
    const partes = [];
    for (const modalidad of ['presencial', 'video']) {
      for (const filtro of [null, ...nutricionistas.map((n) => n.id)]) {
        for (const [duracionMin, pasoMin] of [[30, 30], [60, 60]]) {
          partes.push(horasLibres({ fecha, modalidad, nutricionistas, eventos, reservas, ahora: AHORA, dia: diaR,
            filtroNutricionista: filtro, desdeDias: 0, hastaDias: 400, duracionMin, pasoMin, margenMin: 60 })
            .map((x) => `${x.hora}=${x.nutricionista_id}`).join(','));
        }
      }
    }
    salida.set(fecha, partes.join('|'));
  }
  return salida;
}

function mismasHoras(antes, despues) {
  const distintas = [...antes.keys()].filter((f) => antes.get(f) !== despues.get(f));
  assert.deepEqual(distintas, [], `cambian las horas de: ${distintas.join(', ')}`);
}

test('R5: las horas son idénticas antes y después en todo el rango, con eventos reales y citas', async () => {
  const crudos = [
    dia('Nico solo virtual', '2026-12-03'),
    dia('Nico solo virtual', '2026-12-17'),
    dia('solo virtual', '2026-12-10'),
    dia('Paola no viene', '2026-12-07'),
    // De varios días, y uno que empezó antes de hoy.
    dia('vacas yuyu', '2026-12-14', '2026-12-19'),
    dia('vacas paolo', '2026-11-27', '2026-12-03'),
    // Varios el mismo día.
    dia('Nico no viene', '2026-12-11'), dia('Paola solo virtual', '2026-12-11'), dia('Jussara viene', '2026-12-11'),
    // Cierres combinados con eventos de una nutri.
    dia('Feriado', '2026-12-25'), dia('Nico no viene', '2026-12-25'),
    dia('cerrado', '2026-12-31'), dia('Paola solo virtual', '2026-12-31'),
    // Bloqueos de día entero con hora, y uno en domingo.
    conHora('bloqueo', '2026-12-08', h(9, 30), h(20)),
    conHora('BLOQUEO', '2026-12-09', h(8), h(20)),
    conHora('bloqueo', '2026-12-13', h(9), h(18)),
    dia('Nico no viene', '2026-12-06'),
    // Lo que se queda: con hora, con nombre, corto, «viene», y un aviso del panel.
    conHora('Pago Dev Coach', '2026-12-03', h(10), h(11)),
    conHora('bloqueo', '2026-12-15', h(15), h(17)),
    conHora('bloqueo nico', '2026-12-16', h(8), h(21)),
    conHora('Nico solo virtual', '2026-12-21', h(15), h(18)),
    // Un bloqueo que tapa el consultorio, pero ese día Paola abre antes por el panel: no se toca.
    conHora('bloqueo tarde', '2026-12-22', h(9, 30), h(20)),
    dia('Nico viene', '2026-12-12'),
    dia('Paola no viene', '2026-12-21', undefined, { extendedProperties: { private: { origen: 'panel-disponibilidad' } } }),
    // Lejos: dentro de los 400 días.
    dia('Feriado', '2027-07-28', '2027-07-30'),
    dia('Paola solo virtual', '2027-12-29'),
  ];
  const cal = calendario(crudos);
  const d = deps(cal);
  // Cambios del panel que ya había esos días, que se conservan o se mezclan.
  await guardarCambios(d.db, { cambios: [
    { tipo: 'dia-nutri', fecha: '2026-12-10', nutricionistaId: 'paola', tramos: [[600, 720]], modalidad: 'ambas' },
    { tipo: 'dia-equipo', fecha: '2026-12-07', almuerzoAbierto: true },
    { tipo: 'dia-equipo', fecha: '2026-12-25', topeEquipoMin: 300 },
    { tipo: 'dia-nutri', fecha: '2026-12-25', nutricionistaId: 'jussara', tramos: [[600, 720]], modalidad: 'video' },
    { tipo: 'dia-equipo', fecha: '2026-12-31', cerrado: true },
    { tipo: 'dia-nutri', fecha: '2026-12-31', nutricionistaId: 'paola', tramos: [[600, 720]], modalidad: 'ambas' },
    { tipo: 'dia-nutri', fecha: '2026-12-11', nutricionistaId: 'jussara', tramos: [[540, 660]], modalidad: 'presencial' },
    { tipo: 'dia-nutri', fecha: '2026-12-22', nutricionistaId: 'paola', tramos: [[480, 600]], modalidad: 'video' },
  ], por: 'romi@ejemplo.pe', ahora: AHORA });
  // Citas que ya estaban (algunas en días que la migración toca).
  await cita(d.db, 'nico', '2026-12-03', h(15));
  await cita(d.db, 'paola', '2026-12-10', h(10), { modalidad: 'presencial' });
  await cita(d.db, 'jussara', '2026-12-10', h(11));
  await cita(d.db, 'paola', '2026-12-11', h(15));
  await cita(d.db, 'nico', '2026-12-08', h(11));
  await cita(d.db, 'jussara', '2026-12-16', h(10), { duracion: 30 });

  const antes = await horasDeTodo(d);
  const { body } = await lista(d);
  assert.deepEqual(body.problemas, []);
  const r = await migrar(d, { aplicar: true, huella: body.huella });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.quedan, 0);
  mismasHoras(antes, await horasDeTodo(d));

  // Se borró solo lo convertido; lo demás sigue en Google.
  const quedan = [...cal.vivos.values()].map((e) => e.summary).sort();
  // «Nico solo virtual» con hora (21-dic), el «bloqueo» corto (15-dic) y el del domingo 13 (sin consultorio),
  // el aviso del panel y el que empezó antes de hoy.
  assert.deepEqual(quedan, ['Jussara viene', 'Nico solo virtual', 'Nico viene', 'Paola no viene', 'Pago Dev Coach',
    'bloqueo', 'bloqueo', 'bloqueo nico', 'bloqueo tarde', 'vacas paolo'].sort());
  const config = await cargarConfig(d.db, { desde: HOY, hasta: HASTA });
  // Lo que ya había en el panel se conserva o se mezcla.
  assert.equal(resolverDia(config, '2026-12-07').almuerzo, null);
  assert.equal(resolverDia(config, '2026-12-25').topeEquipoMin, 300);
  assert.deepEqual(resolverDia(config, '2026-12-25').nutris, {});
  assert.deepEqual(resolverDia(config, '2026-12-10').nutris.paola, { tramos: [[600, 720]], modalidad: 'video', cambio: true });
  assert.deepEqual(resolverDia(config, '2026-12-31').nutris, {});
  // Y una segunda corrida no hace nada dañino.
  const r2 = await aplicar(d);
  assert.equal(r2.status, 200);
  assert.equal(r2.body.lote, null);
  mismasHoras(antes, await horasDeTodo(d));
});

// ─── Ronda de revisión 1 ───

test('muchos bloqueos que no se pueden convertir: las fechas de después igual se pasan (sin tope de vueltas)', async () => {
  // 52 martes con un bloqueo de 9:30 que no tapa a Paola (abre a las 8 por el panel), y al final un feriado.
  const martes = Array.from({ length: 52 }, (_, i) => sumarDias('2026-12-01', 7 * i));
  const crudos = [...martes.map((f) => conHora('bloqueo', f, h(9, 30), h(20))), dia('Feriado', '2027-12-25'), dia('Paola no viene', '2027-12-24')];
  const cal = calendario(crudos);
  const d = deps(cal);
  for (let i = 0; i < martes.length; i += 40) {
    await guardarCambios(d.db, { cambios: martes.slice(i, i + 40).map((f) => ({ tipo: 'dia-nutri', fecha: f, nutricionistaId: 'paola',
      tramos: [[480, 600]], modalidad: 'video' })), por: 'romi@ejemplo.pe', ahora: AHORA });
  }
  const antes = await horasDeTodo(d);
  const { body } = await lista(d);
  assert.deepEqual(body.problemas, []);
  const feriado = body.eventos.find((e) => e.titulo === 'Feriado');
  assert.deepEqual(feriado.cambios, [{ tipo: 'dia-equipo', fecha: '2027-12-25', cerrado: true }]);
  assert.equal(body.eventos.filter((e) => e.titulo === 'bloqueo' && e.accion === 'convertir').length, 0);
  let r = await migrar(d, { aplicar: true, huella: body.huella });
  while (r.body.quedan) r = await aplicar(d);
  mismasHoras(antes, await horasDeTodo(d));
});

test('un «bloqueo» con hora en un día sin consultorio (domingo, o cerrado en el panel) no se convierte', async () => {
  const db = d1DePrueba();
  await guardarCambios(db, { cambios: [{ tipo: 'dia-equipo', fecha: '2026-12-25', cerrado: true }], por: ADMIN, ahora: AHORA });
  const plan = await planDe([conHora('bloqueo', '2026-12-06', h(10), h(11)), conHora('bloqueo', '2026-12-13', h(0), h(23, 30)),
    conHora('bloqueo navidad', '2026-12-25', h(15), h(16))], db);
  for (const it of plan.eventos) {
    assert.equal(it.accion, 'sin-efecto', it.horas);
    assert.equal(it.borrar, false);
    assert.match(it.motivo, /el consultorio no abre: no se toca/);
  }
  assert.deepEqual(plan.cambios, []);
});

test('«bloqueo» va como palabra entera', async () => {
  const plan = await planDe([conHora('bloqueos de agenda', '2026-12-08', h(8), h(21)), conHora('Bloqueo: reunión', '2026-12-09', h(8), h(21))]);
  assert.equal(itemDe(plan, 'bloqueos de agenda'), undefined);
  assert.equal(itemDe(plan, 'Bloqueo: reunión').accion, 'convertir');
});

test('un evento con palabras clave que se repite en Google frena la migración', async () => {
  const semanal = Array.from({ length: 10 }, (_, i) => dia('Paola no viene', sumarDias('2026-12-07', 7 * i), undefined,
    { id: `serie_${i}`, recurringEventId: 'serie' }));
  const cal = calendario([...semanal, dia('Nico viene', '2026-12-12', undefined, { recurringEventId: 'otra' })]);
  const d = deps(cal);
  const { body } = await lista(d);
  assert.equal(body.eventos.filter((e) => e.accion === 'no-se-puede').length, 10);
  assert.match(body.problemas[0], /Se repite en Google/);
  // «Nico viene» que se repite no importa: no tiene efecto.
  assert.equal(body.eventos.find((e) => e.titulo === 'Nico viene').accion, 'sin-efecto');
  const r = await migrar(d, { aplicar: true, huella: body.huella });
  assert.equal(r.status, 422);
  assert.equal(await conteo(d.db, 'disp_lotes'), 0);
});

test('un evento con palabras clave después de los 400 días frena la migración; sin palabras clave, no', async () => {
  const lejos = sumarDias(HASTA, 30);
  const cal = calendario([dia('Feriado', lejos), dia('Cumpleaños de la oficina', lejos), conHora('Pago Dev Coach', lejos, h(10), h(11))]);
  const d = deps(cal);
  const { body } = await lista(d);
  assert.equal(body.problemas.length, 1);
  assert.match(body.problemas[0], /«Feriado».*Está después del/);
  assert.equal((await migrar(d, { aplicar: true, huella: body.huella })).status, 422);
});

test('una serie que sigue después de los 400 días frena aunque su única fecha en el rango no tenga efecto', async () => {
  // La fecha del rango se cambió a mano a «Paola viene» (sin efecto); la serie, «Paola no viene», sigue después.
  const cerca = sumarDias(HASTA, -2);
  const instancia = dia('Paola viene', cerca, undefined, { id: 'serieP_1', recurringEventId: 'serieP' });
  const serie = dia('Paola no viene', cerca, undefined, { id: 'serieP', recurrence: ['RRULE:FREQ=WEEKLY'] });
  const cal = calendario([instancia]);
  const d = deps(cal, { google: { ...cal.google, listarDespues: async () => ({ eventos: [eventoParaMigrar(serie)], completo: true }) } });
  const { body } = await lista(d);
  assert.equal(body.eventos.find((e) => e.titulo === 'Paola viene').accion, 'sin-efecto');
  assert.equal(body.problemas.length, 1);
  assert.match(body.problemas[0], /«Paola no viene».*Se repite después del/);
  // Una serie que ya salió como «no se puede» en el rango no se repite en la lista.
  const conEfecto = dia('Paola no viene', cerca, undefined, { id: 'serieQ_1', recurringEventId: 'serieQ' });
  const cal2 = calendario([conEfecto]);
  const d2 = deps(cal2, { google: { ...cal2.google, listarDespues: async () => ({
    eventos: [eventoParaMigrar(dia('Paola no viene', cerca, undefined, { id: 'serieQ', recurrence: ['RRULE:FREQ=WEEKLY'] }))], completo: true }) } });
  const b2 = (await lista(d2)).body;
  assert.equal(b2.eventos.filter((e) => e.accion === 'no-se-puede').length, 1);
  assert.equal(b2.problemas.length, 1);
});

test('si no se pudo revisar todo después de los 400 días, frena', async () => {
  const d = deps(calendario([dia('Nico solo virtual', '2026-12-03')], { despuesIncompleto: true }));
  const { body } = await lista(d);
  assert.match(body.problemas[0], /No se pudo revisar todo el calendario después del/);
});

test('otra corrida: un evento con palabras clave puesto después de la migración ya no cuenta y no se convierte', async () => {
  const cal = calendario([dia('Nico solo virtual', '2026-12-03')]);
  const d = deps(cal);
  assert.equal((await aplicar(d)).status, 200);
  cal.agregar(dia('Paola no viene', '2026-12-07'));
  const antes = await horasDeTodo(d);
  const { body } = await lista(d);
  const it = body.eventos.find((e) => e.titulo === 'Paola no viene');
  assert.deepEqual([it.accion, it.borrar, it.cambios], ['sin-efecto', false, []]);
  assert.match(it.motivo, /La web ya no lee las palabras clave desde el lun 30-nov/);
  const r = await migrar(d, { aplicar: true, huella: body.huella });
  assert.deepEqual([r.status, r.body.lote, r.body.borrados], [200, null, []]);
  mismasHoras(antes, await horasDeTodo(d));
});

test('solo se listan los cambios que escriben algo: un feriado en un día ya cerrado no cambia nada', async () => {
  const db = d1DePrueba();
  await guardarCambios(db, { cambios: [{ tipo: 'dia-equipo', fecha: '2026-12-25', cerrado: true }], por: ADMIN, ahora: AHORA });
  const plan = await planDe([dia('Feriado', '2026-12-25')], db);
  const it = itemDe(plan, 'Feriado');
  assert.deepEqual([it.accion, it.borrar, it.cambios], ['convertir', true, []]);
  assert.match(it.motivo, /El panel ya dice lo mismo/);
  assert.deepEqual(plan.cambios, []);
});

test('un evento que cambió en Google después de la lista no se borra (If-Match)', async () => {
  const crudos = [dia('Nico solo virtual', '2026-12-03', undefined, { etag: '"e1"' })];
  const cal = calendario(crudos, { cambiado: () => true });
  const r = await aplicar(deps(cal));
  assert.equal(r.status, 200);
  assert.equal(r.body.quedan, 1);
  assert.match(r.body.fallidos[0].error, /Alguien lo cambió en Google/);
  assert.equal(cal.vivos.size, 1);
});

// ─── Sin permiso para escribir en el calendario (R34: versión de prueba) ───

for (const [nombre, valor] of [['apagado', false], ['sin definir', undefined], ['con otro valor', '1']]) {
  test(`calendarioAvisos ${nombre}: la lista se puede pedir; aplicar se rechaza sin escribir ni borrar nada`, async () => {
    const cal = calendario([dia('Nico solo virtual', '2026-12-03'), dia('feriado', '2026-12-25')]);
    const d = deps(cal, { calendarioAvisos: valor });
    const l = await lista(d);
    assert.equal(l.status, 200);
    assert.equal(l.body.aBorrar, 2);
    const r = await migrar(d, { aplicar: true, huella: l.body.huella });
    assert.equal(r.status, 403);
    assert.deepStrictEqual(r.body, { ok: false, error: 'Aquí no se puede aplicar la migración: esta versión no escribe en el calendario '
      + '(es la de prueba o una copia local, no se abrió desde www.ajlnutricion.com, o falta DISPONIBILIDAD_CALENDARIO en producción). '
      + 'Solo se puede pedir la lista, con «aplicar: false». '
      + 'No se guardó ni se borró nada.' });
    assert.equal(await conteo(d.db, 'disp_lotes'), 0);
    assert.equal((await cargarConfig(d.db, { desde: HOY, hasta: HASTA })).ajustes.filter((a) => a.clave === 'palabras_clave').at(-1).valor, true);
    assert.equal(cal.borrados.length, 0);
    assert.equal(cal.vivos.size, 2);
  });
}

// ─── R37: con la variable prendida (como en `wrangler pages dev`), solo el dominio de producción aplica ───

for (const [url, puede] of [['https://www.ajlnutricion.com/api/equipo/disponibilidad/migrar', true],
  ['https://ajlnutricion.com/api/equipo/disponibilidad/migrar', true],
  ['http://localhost:8788/api/equipo/disponibilidad/migrar', false], ['http://127.0.0.1:8788/api/equipo/disponibilidad/migrar', false],
  ['https://reservas-pago.ajl-landing.pages.dev/api/equipo/disponibilidad/migrar', false], [null, false]]) {
  test(`migración con DISPONIBILIDAD_CALENDARIO = "1" pedida en ${url ?? 'ningún pedido'}: ${puede ? 'aplica' : 'se rechaza sin tocar nada'}`, async () => {
    const cal = calendario([dia('feriado', '2026-12-25')]);
    const real = makeEquipoDeps({ DB: null, DISPONIBILIDAD_CALENDARIO: '1' }, url ? { request: new Request(url) } : undefined);
    const d = deps(cal, { calendarioAvisos: real.calendarioAvisos });
    const l = await lista(d);
    assert.equal(l.status, 200);
    const r = await migrar(d, { aplicar: true, huella: l.body.huella });
    assert.equal(r.status, puede ? 200 : 403);
    assert.equal(cal.borrados.length, puede ? 1 : 0);
    assert.equal(await conteo(d.db, 'disp_lotes'), puede ? 1 : 0);
  });
}
