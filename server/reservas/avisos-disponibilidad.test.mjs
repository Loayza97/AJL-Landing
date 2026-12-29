import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from './d1-prueba.mjs';
import { crearGoogle, normalizarEvento, cambioDeEvento, _limpiarCachesGoogle } from './google.mjs';
import { sincronizarCalendario } from './sincronizar.mjs';
import { guardarCambios, deshacerLote, cargarConfig } from './repo-disponibilidad.mjs';
import { baseDe, esCambioDeDia } from './cambios-disponibilidad.mjs';
import { resolverDia } from './config-disponibilidad.mjs';
import { ausenciasDelDia, horasLibres } from './disponibilidad.mjs';
import { sumarDias } from './tiempo.mjs';
import { nutricionistas } from '../../src/data/nutricionistas.js';
import {
  tituloAviso, sincronizarAvisos, programarAvisos, hayAvisosPendientes, MAX_GOOGLE_POR_CORRIDA, MAX_D1_POR_CORRIDA, RECLAMO_SEGURO_MS,
} from './avisos-disponibilidad.mjs';

const env = { GOOGLE_CLIENT_ID: 'c', GOOGLE_CLIENT_SECRET: 's', GOOGLE_REFRESH_TOKEN: 'r', GOOGLE_CALENDAR_ID: 'cal@group.calendar.google.com' };
const AHORA = new Date('2026-11-30T12:00:00Z');
const SAB = '2026-12-05';
const ROMI = 'romi@ejemplo.pe';
const ID_PANEL = /^panel[0-9a-f]{32}v\d{13}$/;
beforeEach(() => _limpiarCachesGoogle());

// Un calendario de Google falso detrás de fetch: guarda los eventos por id, un id
// repetido da 409 (también el de un evento borrado), borrar deja el evento en
// 'cancelled' y borrarlo otra vez da 410. `falla(metodo, url)` devuelve un status
// para forzar un error; `antes(metodo, url, cuerpo)` corre antes de atender (para
// simular lo que pasa mientras Google responde).
function calendarioFalso() {
  const eventos = new Map();
  const llamadas = [];
  const resp = (cuerpo, status = 200) => new Response(status === 204 ? null : JSON.stringify(cuerpo), { status });
  const cal = {
    eventos, llamadas, falla: null, antes: null, antesDelToken: null,
    vivos: () => [...eventos.values()].filter((e) => e.status !== 'cancelled'),
    deGoogle: () => llamadas.filter((l) => !l.url.includes('oauth2')),
    async fetch(url, init = {}) {
      const u = new URL(String(url));
      const metodo = init.method ?? 'GET';
      const cuerpo = init.body && typeof init.body === 'string' ? JSON.parse(init.body) : null;
      llamadas.push({ metodo, url: String(url), cuerpo });
      if (u.hostname === 'oauth2.googleapis.com') {
        await cal.antesDelToken?.();
        return resp({ access_token: 'AT', expires_in: 3600 });
      }
      const forzado = cal.falla?.(metodo, u, cuerpo);
      if (forzado) return resp({ error: { code: forzado } }, forzado);
      await cal.antes?.(metodo, u, cuerpo);
      const id = decodeURIComponent(u.pathname.match(/\/events\/([^/]+)$/)?.[1] ?? '');
      const ev = eventos.get(id);
      if (metodo === 'POST') {
        if (eventos.has(cuerpo.id)) return resp({ error: { code: 409 } }, 409);
        eventos.set(cuerpo.id, { ...cuerpo, status: 'confirmed' });
        return resp(eventos.get(cuerpo.id));
      }
      if (!ev) return resp({ error: { code: 404 } }, 404);
      if (metodo === 'GET') return resp(ev);
      if (metodo === 'PATCH') { Object.assign(ev, cuerpo); return resp(ev); }
      if (metodo === 'DELETE') {
        if (ev.status === 'cancelled') return resp({ error: { code: 410 } }, 410);
        ev.status = 'cancelled';
        return resp(null, 204);
      }
      throw new Error(`calendario falso: ${metodo} ${url}`);
    },
  };
  return cal;
}

function montar() {
  const db = d1DePrueba();
  const cal = calendarioFalso();
  let ahora = AHORA;
  const deps = { db, nutricionistas, calendarioAvisos: true, ahora: () => ahora,
    google: crearGoogle(env, (u, i) => cal.fetch(u, i), () => ahora.getTime()) };
  return { db, cal, deps, avanzar: (min) => { ahora = new Date(ahora.getTime() + min * 60000); } };
}

// Guarda como el panel: con la base de las fechas que toca, leída de la base.
async function guardar(m, cambios) {
  const fechas = [...new Set(cambios.filter(esCambioDeDia).map((c) => c.fecha))].sort();
  const base = fechas.length ? baseDe((await cargarConfig(m.db, { desde: fechas[0], hasta: fechas.at(-1) })).dias, fechas) : {};
  const r = await guardarCambios(m.db, { cambios, base, por: ROMI, ahora: m.deps.ahora() });
  assert.equal(r.ok, true);
  return r.lote;
}
const deshacer = async (m, lote) => assert.deepEqual(await deshacerLote(m.db, { lote, por: ROMI, ahora: m.deps.ahora() }), { ok: true });
const filasDe = async (db, fecha) => (await db.prepare('SELECT * FROM disp_dia WHERE fecha = ?1 ORDER BY rowid').bind(fecha).all()).results;
const fila = (db, id) => db.prepare('SELECT * FROM disp_dia WHERE id = ?1').bind(id).first();
const pendientes = async (db) => (await db.prepare('SELECT id FROM disp_dia WHERE google_pendiente = 1').all()).results.length;

const paolaVideo = { tipo: 'dia-nutri', fecha: SAB, nutricionistaId: 'paola', tramos: [[600, 960]], modalidad: 'video' };
const nicoNoViene = (fecha = SAB) => ({ tipo: 'dia-nutri', fecha, nutricionistaId: 'nico', tramos: [] });
const volverPaola = { tipo: 'dia-nutri-quitar', fecha: SAB, nutricionistaId: 'paola' };

// ─── Títulos ───

test('títulos', () => {
  const nutri = (id, tramos, modalidad = 'ambas') => ({ alcance: 'nutri', nutricionista_id: id, tramos, modalidad });
  const equipo = (o) => ({ alcance: 'equipo', nutricionista_id: null, cerrado: false, consultorio: null, almuerzo_abierto: false,
    tope_equipo_min: null, sin_tope: false, ...o });
  assert.equal(tituloAviso(nutri('paola', [[600, 960]], 'video'), nutricionistas), 'Paola · solo video 10–16 (panel)');
  assert.equal(tituloAviso(nutri('nico', [], null), nutricionistas), 'Nico no viene (panel)');
  assert.equal(tituloAviso(nutri('jussara', [[540, 660], [840, 1020]]), nutricionistas), 'Jussara · 9–11 y 14–17 (panel)');
  assert.equal(tituloAviso(equipo({ cerrado: true }), nutricionistas), 'Cerrado (panel)');
  assert.equal(tituloAviso(equipo({ tope_equipo_min: 300 }), nutricionistas), null);
  // Más casos: medias horas, solo presencial, tres tramos, el consultorio, el almuerzo y el «sin tope».
  assert.equal(tituloAviso(nutri('paolo', [[570, 690]], 'presencial'), nutricionistas), 'Paolo · solo presencial 9:30–11:30 (panel)');
  assert.equal(tituloAviso(nutri('nico', [[540, 600], [660, 720], [780, 840]]), nutricionistas), 'Nico · 9–10, 11–12 y 13–14 (panel)');
  assert.equal(tituloAviso(equipo({ consultorio: [480, 1140] }), nutricionistas), 'Consultorio 8–19 (panel)');
  assert.equal(tituloAviso(equipo({ almuerzo_abierto: true }), nutricionistas), null);
  assert.equal(tituloAviso(equipo({ sin_tope: true, tope_equipo_min: 600, almuerzo_abierto: true }), nutricionistas), null);
});

// ─── Crear y borrar ───

test('crea, guarda el id y baja pendiente', async () => {
  const m = montar();
  await guardar(m, [paolaVideo]);
  const [antes] = await filasDe(m.db, SAB);
  assert.equal(antes.google_pendiente, 1);
  assert.equal(await hayAvisosPendientes(m.db, nutricionistas), true);

  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 1, actualizados: 0, borrados: 0, fallidos: 0 });
  const despues = await fila(m.db, antes.id);
  assert.match(despues.google_evento_id, ID_PANEL);
  assert.equal(despues.google_pendiente, 0);
  assert.equal(await hayAvisosPendientes(m.db, nutricionistas), false);

  const [ev] = m.cal.vivos();
  assert.equal(ev.id, despues.google_evento_id);
  assert.equal(ev.summary, 'Paola · solo video 10–16 (panel)');
  assert.deepEqual([ev.start, ev.end], [{ date: SAB }, { date: '2026-12-06' }]);
  assert.equal(ev.transparency, 'transparent');
  assert.equal(ev.attendees, undefined);
  assert.deepEqual(ev.extendedProperties.private, { origen: 'panel-disponibilidad', ajl_disp_id: antes.id });
  assert.match(m.cal.deGoogle()[0].url, /sendUpdates=none/);
  // Otra corrida no hace nada.
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 0, actualizados: 0, borrados: 0, fallidos: 0 });
  assert.equal(m.cal.deGoogle().length, 1);
});

test('anulada con evento → lo borra', async () => {
  const m = montar();
  await guardar(m, [paolaVideo]);
  await sincronizarAvisos(m.deps);
  const [creada] = await filasDe(m.db, SAB);
  assert.match(creada.google_evento_id, ID_PANEL);
  await guardar(m, [volverPaola]);
  const anulada = await fila(m.db, creada.id);
  assert.notEqual(anulada.anulado_en, null);
  assert.equal(anulada.google_pendiente, 1, 'la anulada que tenía evento queda pendiente');

  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 0, actualizados: 0, borrados: 1, fallidos: 0 });
  const borrar = m.cal.deGoogle().at(-1);
  assert.equal(borrar.metodo, 'DELETE');
  assert.match(borrar.url, /sendUpdates=none/);
  assert.ok(borrar.url.includes(`/events/${creada.google_evento_id}?`));
  assert.equal(m.cal.vivos().length, 0);
  const despues = await fila(m.db, creada.id);
  assert.deepEqual([despues.google_evento_id, despues.google_pendiente], [null, 0]);
});

test('reemplazar un cambio: borra el aviso viejo y crea el nuevo', async () => {
  const m = montar();
  await guardar(m, [paolaVideo]);
  await sincronizarAvisos(m.deps);
  await guardar(m, [{ ...paolaVideo, tramos: [[600, 720]], modalidad: 'ambas' }]);
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 1, actualizados: 0, borrados: 1, fallidos: 0 });
  assert.deepEqual(m.cal.vivos().map((e) => e.summary), ['Paola · 10–12 (panel)']);
});

test('Google falla → queda pendiente y cuenta en fallidos', async () => {
  const m = montar();
  await guardar(m, [paolaVideo]);
  m.cal.falla = (metodo) => (metodo === 'POST' ? 500 : null);
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 0, actualizados: 0, borrados: 0, fallidos: 1 });
  const [f] = await filasDe(m.db, SAB);
  assert.equal(f.google_pendiente, 1);
  assert.equal(await hayAvisosPendientes(m.db, nutricionistas), true);
  m.cal.falla = null;
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 1, actualizados: 0, borrados: 0, fallidos: 0 });
  assert.equal(m.cal.vivos().length, 1);
  assert.equal((await fila(m.db, f.id)).google_pendiente, 0);
});

test('si Google está caído, la corrida se corta al segundo fallo: lo demás espera a la siguiente', async () => {
  const m = montar();
  await guardar(m, [nicoNoViene('2026-12-07'), nicoNoViene('2026-12-08'), nicoNoViene('2026-12-09')]);
  m.cal.falla = () => 503;
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 0, actualizados: 0, borrados: 0, fallidos: 2 });
  assert.equal(m.cal.deGoogle().length, 2);
  assert.equal(await pendientes(m.db), 3);
});

test('una fila que falla no frena a las demás', async () => {
  const m = montar();
  await guardar(m, [nicoNoViene('2026-12-07'), nicoNoViene('2026-12-08'), nicoNoViene('2026-12-09')]);
  m.cal.falla = (metodo, u, cuerpo) => (cuerpo?.start?.date === '2026-12-07' ? 400 : null);
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 2, actualizados: 0, borrados: 0, fallidos: 1 });
  assert.equal(await pendientes(m.db), 1);
});

test('un id reservado hace rato no se vuelve a mandar: primero se busca en Google', async () => {
  const m = montar();
  await guardar(m, [paolaVideo]);
  const [p1] = await filasDe(m.db, SAB);
  m.cal.falla = (metodo) => (metodo === 'POST' ? 500 : null);
  await sincronizarAvisos(m.deps);
  m.cal.falla = null;
  const idViejo = (await fila(m.db, p1.id)).google_evento_id;
  // Pasó la ventana para mandarlo, pero todavía podría estar creándose: no se toca.
  m.avanzar(3);
  const antes = m.cal.deGoogle().length;
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 0, actualizados: 0, borrados: 0, fallidos: 0 });
  assert.deepEqual(m.cal.deGoogle().slice(antes).map((l) => l.metodo), ['GET']);
  assert.equal((await fila(m.db, p1.id)).google_evento_id, idViejo);
  // Ya no puede estar creándose: se cambia por uno nuevo y se crea.
  m.avanzar(3);
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 1, actualizados: 0, borrados: 0, fallidos: 0 });
  const f = await fila(m.db, p1.id);
  assert.notEqual(f.google_evento_id, idViejo);
  assert.equal(f.google_pendiente, 0);
  assert.deepEqual(m.cal.vivos().map((e) => e.id), [f.google_evento_id]);
});

test('si el token tarda tanto que se pasa la ventana, no se manda a crear', async () => {
  const m = montar();
  await guardar(m, [paolaVideo]);
  m.cal.antesDelToken = async () => { m.cal.antesDelToken = null; m.avanzar(3); };
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 0, actualizados: 0, borrados: 0, fallidos: 1 });
  assert.equal(m.cal.deGoogle().filter((l) => l.metodo === 'POST').length, 0);
  assert.equal(await pendientes(m.db), 1);
  m.avanzar(3);
  assert.equal((await sincronizarAvisos(m.deps)).creados, 1);
  assert.equal(m.cal.eventos.size, 1);
});

test('un id reservado hace rato cuyo evento sí se creó (D1 cayó después) se confirma sin mandarlo otra vez', async () => {
  const m = montar();
  await guardar(m, [paolaVideo]);
  fallaUnaVez(m.db, 'UPDATE disp_dia SET google_pendiente = 0');
  await sincronizarAvisos(m.deps);
  m.avanzar(30);
  const antes = m.cal.deGoogle().length;
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 0, actualizados: 0, borrados: 0, fallidos: 0 });
  assert.deepEqual(m.cal.deGoogle().slice(antes).map((l) => l.metodo), ['GET']);
  assert.equal(m.cal.eventos.size, 1);
  assert.equal(await pendientes(m.db), 0);
});

test('un cambio del equipo que solo toca el tope o el almuerzo no crea evento ni queda pendiente', async () => {
  const m = montar();
  await guardar(m, [{ tipo: 'dia-equipo', fecha: SAB, topeEquipoMin: 300, almuerzoAbierto: true }]);
  assert.equal(await hayAvisosPendientes(m.db, nutricionistas), false);
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 0, actualizados: 0, borrados: 0, fallidos: 0 });
  assert.equal(m.cal.deGoogle().length, 0);
  assert.equal(await pendientes(m.db), 0);
});

test('cerrar el día: un aviso «Cerrado (panel)» y se borran los de las nutris que el cierre anula', async () => {
  const m = montar();
  await guardar(m, [paolaVideo]);
  await sincronizarAvisos(m.deps);
  await guardar(m, [{ tipo: 'dia-equipo', fecha: SAB, cerrado: true }]);
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 1, actualizados: 0, borrados: 1, fallidos: 0 });
  assert.deepEqual(m.cal.vivos().map((e) => e.summary), ['Cerrado (panel)']);
});

// ─── El motor y la sincronización del calendario ───

test('el motor ignora el aviso', async () => {
  const m = montar();
  await guardar(m, [{ tipo: 'dia-equipo', fecha: SAB, cerrado: true }, nicoNoViene('2026-12-07')]);
  await sincronizarAvisos(m.deps);
  const eventos = m.cal.vivos().map(normalizarEvento);
  assert.deepEqual(eventos.map((e) => e.titulo).sort(), ['Cerrado (panel)', 'Nico no viene (panel)']);
  assert.ok(eventos.every((e) => e.panel && e.todoElDia && !e.bloquea && !e.propio));
  // Con la lectura de palabras clave prendida, el título dice «cerrado» y «no viene», y aun así no saca a nadie.
  for (const fecha of [SAB, '2026-12-07']) {
    const { cerrada, ausentes, soloVirtual } = ausenciasDelDia(eventos, fecha, nutricionistas, { palabrasClave: true });
    assert.equal(cerrada, false);
    assert.equal(ausentes.size, 0);
    assert.equal(soloVirtual.size, 0);
  }
  // Las horas del lunes 7 (sin el cambio del panel) son las mismas con y sin los avisos.
  const sinCambios = await cargarConfig(d1DePrueba(), { desde: '2026-12-07', hasta: '2026-12-07' });
  const dia = resolverDia(sinCambios, '2026-12-07');
  const horas = (evs) => horasLibres({ fecha: '2026-12-07', dia, modalidad: 'video', nutricionistas, eventos: evs, reservas: [],
    ahora: AHORA, desdeDias: 0, sinTope: true }).map((x) => JSON.stringify(x));
  assert.ok(horas([]).length > 0);
  assert.deepEqual(horas(eventos), horas([]));
});

test('la sincronización del calendario ignora los avisos, vivos y borrados', async () => {
  const m = montar();
  await guardar(m, [{ tipo: 'dia-equipo', fecha: SAB, cerrado: true }, paolaVideo, nicoNoViene('2026-12-07')]);
  await sincronizarAvisos(m.deps);
  await guardar(m, [nicoNoViene('2026-12-07'), { tipo: 'dia-nutri-quitar', fecha: '2026-12-07', nutricionistaId: 'nico' }]);
  await sincronizarAvisos(m.deps); // borra el aviso de Nico
  assert.equal(m.cal.eventos.size, 3);
  assert.equal(m.cal.vivos().length, 2);
  let escrituras = 0;
  const real = m.db.prepare.bind(m.db);
  m.db.prepare = (sql) => { if (/^\s*(INSERT|UPDATE|DELETE)/.test(sql) && !/sync_estado/.test(sql)) escrituras++; return real(sql); };
  const r = await sincronizarCalendario({ ...m.deps, google: { listarCambios: async () => [...m.cal.eventos.values()].map(cambioDeEvento) } });
  assert.deepEqual(r, { aplicados: 0, revisar: 0, fallidos: [] });
  assert.equal(escrituras, 0);
});

// ─── Guardar y deshacer marcan pendiente ───

test('guardar y deshacer marcan pendientes las filas que crean, anulan con evento o reviven', async () => {
  const m = montar();
  const l1 = await guardar(m, [paolaVideo]);
  const [p1] = await filasDe(m.db, SAB);
  assert.equal(p1.google_pendiente, 1);
  await sincronizarAvisos(m.deps);
  const l2 = await guardar(m, [{ ...paolaVideo, tramos: [[600, 720]] }]);
  const [viejo, nuevo] = await filasDe(m.db, SAB);
  assert.equal(viejo.id, p1.id);
  assert.deepEqual([viejo.google_pendiente, nuevo.google_pendiente], [1, 1]);
  await deshacer(m, l2);
  const [revivida, anulada] = await filasDe(m.db, SAB);
  assert.equal(revivida.anulado_en, null);
  assert.equal(revivida.google_pendiente, 1, 'la revivida queda pendiente');
  assert.notEqual(anulada.anulado_en, null);
  assert.equal(anulada.google_pendiente, 1, 'la que se anula al deshacer sigue pendiente');
  await sincronizarAvisos(m.deps);
  await deshacer(m, l1);
  assert.equal((await fila(m.db, p1.id)).google_pendiente, 1);
});

test('revivida cuyo evento sigue vivo: no se duplica', async () => {
  const m = montar();
  await guardar(m, [paolaVideo]);
  await sincronizarAvisos(m.deps);
  const [p1] = await filasDe(m.db, SAB);
  const l2 = await guardar(m, [volverPaola]);
  await deshacer(m, l2); // antes de que se borre el evento
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 0, actualizados: 0, borrados: 0, fallidos: 0 });
  assert.equal(m.cal.eventos.size, 1);
  assert.equal(m.cal.vivos().length, 1);
  const f = await fila(m.db, p1.id);
  assert.deepEqual([f.google_evento_id, f.google_pendiente], [m.cal.vivos()[0].id, 0]);
});

test('revivida cuyo evento se borró: le crea otro, con otro id', async () => {
  const m = montar();
  await guardar(m, [paolaVideo]);
  await sincronizarAvisos(m.deps);
  const [p1] = await filasDe(m.db, SAB);
  const idViejo = (await fila(m.db, p1.id)).google_evento_id;
  const l2 = await guardar(m, [volverPaola]);
  await sincronizarAvisos(m.deps); // borra el aviso
  m.avanzar(1);
  await deshacer(m, l2);
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 1, actualizados: 0, borrados: 0, fallidos: 0 });
  const [vivo] = m.cal.vivos();
  assert.notEqual(vivo.id, idViejo);
  assert.equal(vivo.extendedProperties.private.ajl_disp_id, p1.id);
  assert.equal((await fila(m.db, p1.id)).google_evento_id, vivo.id);
});

test('revivida cuyo evento se borró a mano en Google: le crea otro en la misma corrida', async () => {
  const m = montar();
  await guardar(m, [paolaVideo]);
  await sincronizarAvisos(m.deps);
  const [p1] = await filasDe(m.db, SAB);
  m.cal.eventos.get((await fila(m.db, p1.id)).google_evento_id).status = 'cancelled'; // alguien lo borró en Google
  const l2 = await guardar(m, [volverPaola]);
  await deshacer(m, l2);
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 1, actualizados: 0, borrados: 0, fallidos: 0 });
  assert.equal(m.cal.vivos().length, 1);
  assert.equal((await fila(m.db, p1.id)).google_pendiente, 0);
});

test('un aviso vivo con otro título se actualiza sin crear otro', async () => {
  const m = montar();
  await guardar(m, [paolaVideo]);
  await sincronizarAvisos(m.deps);
  const [p1] = await filasDe(m.db, SAB);
  m.cal.vivos()[0].summary = 'otro título';
  await m.db.prepare('UPDATE disp_dia SET google_pendiente = 1 WHERE id = ?1').bind(p1.id).run();
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 0, actualizados: 1, borrados: 0, fallidos: 0 });
  assert.deepEqual(m.cal.vivos().map((e) => e.summary), ['Paola · solo video 10–16 (panel)']);
  assert.match(m.cal.deGoogle().at(-1).url, /sendUpdates=none/);
});

// ─── Fallas a medias y corridas a la vez ───

// La sentencia de D1 que empieza así falla una vez.
function fallaUnaVez(db, prefijo) {
  const real = db.prepare.bind(db);
  let pendiente = true;
  db.prepare = (sql) => {
    if (pendiente && sql.trim().startsWith(prefijo)) {
      pendiente = false;
      return { bind: () => ({ run: async () => { throw new Error('D1 caído'); } }) };
    }
    return real(sql);
  };
}

test('si D1 falla después de crear el evento, la corrida siguiente no lo duplica', async () => {
  const m = montar();
  await guardar(m, [paolaVideo]);
  fallaUnaVez(m.db, 'UPDATE disp_dia SET google_pendiente = 0');
  assert.equal((await sincronizarAvisos(m.deps)).fallidos, 1);
  assert.equal(m.cal.vivos().length, 1);
  assert.equal(await pendientes(m.db), 1);
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 0, actualizados: 0, borrados: 0, fallidos: 0 });
  assert.equal(m.cal.eventos.size, 1);
  assert.equal(await pendientes(m.db), 0);
});

test('si D1 falla después de borrar el evento, la corrida siguiente termina sin dejar nada', async () => {
  const m = montar();
  await guardar(m, [paolaVideo]);
  await sincronizarAvisos(m.deps);
  await guardar(m, [volverPaola]);
  fallaUnaVez(m.db, 'UPDATE disp_dia SET google_evento_id = NULL');
  assert.equal((await sincronizarAvisos(m.deps)).fallidos, 1);
  assert.equal(m.cal.vivos().length, 0);
  assert.equal(await pendientes(m.db), 1);
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 0, actualizados: 0, borrados: 0, fallidos: 0 });
  assert.equal(await pendientes(m.db), 0);
});

test('una fila que cambia mientras se escribe su evento sigue pendiente, y la corrida siguiente lo borra', async () => {
  const m = montar();
  const lote = await guardar(m, [paolaVideo]);
  const [p1] = await filasDe(m.db, SAB);
  // Mientras Google crea el evento, alguien deshace el cambio.
  m.cal.antes = async (metodo) => {
    if (metodo !== 'POST') return;
    m.cal.antes = null;
    await deshacer(m, lote);
  };
  await sincronizarAvisos(m.deps);
  const f = await fila(m.db, p1.id);
  assert.notEqual(f.anulado_en, null);
  assert.match(f.google_evento_id, ID_PANEL, 'el evento creado queda anotado');
  assert.equal(f.google_pendiente, 1);
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 0, actualizados: 0, borrados: 1, fallidos: 0 });
  assert.equal(m.cal.vivos().length, 0);
  assert.equal(await pendientes(m.db), 0);
});

test('dos corridas a la vez crean un solo evento por fila', async () => {
  const m = montar();
  await guardar(m, [paolaVideo, nicoNoViene()]);
  // Un reloj que avanza en cada lectura: las dos corridas arman ids distintos y solo
  // la reserva en D1 (la que gana) evita el segundo evento.
  let tic = AHORA.getTime();
  m.deps.ahora = () => new Date(tic++);
  let soltar;
  const espera = new Promise((r) => { soltar = r; });
  m.cal.antes = async () => { await espera; };
  const a = sincronizarAvisos(m.deps);
  const b = sincronizarAvisos(m.deps);
  await new Promise((r) => setTimeout(r, 10));
  soltar();
  const [ra, rb] = await Promise.all([a, b]);
  assert.equal(ra.creados + rb.creados, 2);
  assert.equal(m.cal.eventos.size, 2);
  assert.equal(await pendientes(m.db), 0);
});

test('anulada mientras otra corrida crea su evento: no queda huérfano', async () => {
  const m = montar();
  const lote = await guardar(m, [paolaVideo]);
  const [p1] = await filasDe(m.db, SAB);
  // La corrida A reserva el id y se queda esperando a Google.
  let soltar, llego;
  const espera = new Promise((r) => { soltar = r; });
  const enGoogle = new Promise((r) => { llego = r; });
  m.cal.antes = async (metodo) => { if (metodo === 'POST') { llego(); await espera; } };
  const a = sincronizarAvisos(m.deps);
  // Se espera a que A llegue de verdad a Google (antes, 10 ms de reloj: con la máquina cargada no
  // alcanzaban y la prueba fallaba a veces).
  await enGoogle;
  // Se deshace y corre B: Google todavía no tiene el evento (404). Como el id se
  // reservó hace poco, B no lo suelta: puede estar creándose.
  await deshacer(m, lote);
  m.cal.antes = null;
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 0, actualizados: 0, borrados: 0, fallidos: 0 });
  assert.match((await fila(m.db, p1.id)).google_evento_id, ID_PANEL);
  // Llega el evento de A: la fila ya no está activa, así que sigue pendiente.
  soltar();
  await a;
  assert.equal(m.cal.vivos().length, 1);
  assert.equal((await fila(m.db, p1.id)).google_pendiente, 1);
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 0, actualizados: 0, borrados: 1, fallidos: 0 });
  assert.equal(m.cal.vivos().length, 0);
  assert.equal(await pendientes(m.db), 0);
});

test('un id reservado que nunca llegó a Google se suelta cuando ya no puede estar creándose', async () => {
  const m = montar();
  const lote = await guardar(m, [paolaVideo]);
  const [p1] = await filasDe(m.db, SAB);
  // Reservó el id y Google no respondió (500).
  m.cal.falla = (metodo) => (metodo === 'POST' ? 500 : null);
  await sincronizarAvisos(m.deps);
  m.cal.falla = null;
  await deshacer(m, lote);
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 0, actualizados: 0, borrados: 0, fallidos: 0 });
  assert.equal(await pendientes(m.db), 1);
  m.avanzar(RECLAMO_SEGURO_MS / 60000 + 1);
  assert.deepEqual(await sincronizarAvisos(m.deps), { creados: 0, actualizados: 0, borrados: 0, fallidos: 0 });
  const f = await fila(m.db, p1.id);
  assert.deepEqual([f.google_evento_id, f.google_pendiente], [null, 0]);
  assert.equal(m.cal.eventos.size, 0);
});

test('nunca borra un evento que no creó el panel', async () => {
  const m = montar();
  await guardar(m, [paolaVideo]);
  const [p1] = await filasDe(m.db, SAB);
  // Un id que no tiene la forma de los del panel (de una cita, por ejemplo).
  await m.db.prepare("UPDATE disp_dia SET google_evento_id = 'ev-de-una-cita', google_pendiente = 0 WHERE id = ?1").bind(p1.id).run();
  m.cal.eventos.set('ev-de-una-cita', { id: 'ev-de-una-cita', status: 'confirmed', summary: 'Cita' });
  await guardar(m, [volverPaola]);
  await sincronizarAvisos(m.deps);
  assert.equal(m.cal.deGoogle().filter((l) => l.metodo === 'DELETE').length, 0);
  assert.equal(m.cal.eventos.get('ev-de-una-cita').status, 'confirmed');
  assert.equal(await pendientes(m.db), 0);
});

test('un id ocupado por un evento ajeno no se toca: se usa otro', async () => {
  const m = montar();
  await guardar(m, [paolaVideo]);
  const [p1] = await filasDe(m.db, SAB);
  // Alguien ya tiene ese id (no debería pasar): el panel no lo adopta ni lo borra.
  m.cal.antes = async (metodo, u, cuerpo) => {
    if (metodo === 'POST' && !m.cal.eventos.size) m.cal.eventos.set(cuerpo.id, { id: cuerpo.id, status: 'confirmed', summary: 'ajeno' });
  };
  assert.equal((await sincronizarAvisos(m.deps)).creados, 1);
  assert.deepEqual(m.cal.vivos().map((e) => e.summary).sort(), ['Paola · solo video 10–16 (panel)', 'ajeno']);
  assert.equal((await fila(m.db, p1.id)).google_pendiente, 0);
});

// ─── Trabajo acotado por corrida ───

test('trabajo acotado: cada corrida gasta a lo sumo su cupo de Google y de D1 y deja el resto pendiente', async () => {
  const m = montar();
  const dias = Array.from({ length: 30 }, (_, i) => sumarDias('2026-12-07', i));
  await guardar(m, dias.map((f) => nicoNoViene(f)));
  let consultas = 0;
  const real = m.db.prepare.bind(m.db);
  m.db.prepare = (sql) => { consultas++; return real(sql); };
  const r1 = await sincronizarAvisos(m.deps);
  assert.ok(r1.creados >= 5, `creó ${r1.creados}`);
  assert.ok(m.cal.deGoogle().length <= MAX_GOOGLE_POR_CORRIDA);
  assert.ok(consultas <= MAX_D1_POR_CORRIDA, `${consultas} consultas`);
  assert.equal(await pendientes(m.db), 30 - r1.creados);
  // Las primeras fechas van primero.
  assert.deepEqual(m.cal.vivos().map((e) => e.start.date).sort(), dias.slice(0, r1.creados));
  let vueltas = 1;
  while (await pendientes(m.db)) {
    consultas = 0;
    const antes = m.cal.deGoogle().length;
    await sincronizarAvisos(m.deps);
    assert.ok(consultas <= MAX_D1_POR_CORRIDA);
    assert.ok(m.cal.deGoogle().length - antes <= MAX_GOOGLE_POR_CORRIDA);
    assert.ok(++vueltas < 10);
  }
  assert.equal(m.cal.vivos().length, 30);
  assert.equal(m.cal.eventos.size, 30);
});

test('dos filas que Google rechaza siempre no frenan a las demás', async () => {
  const m = montar();
  const dias = Array.from({ length: 12 }, (_, i) => sumarDias('2026-12-07', i));
  await guardar(m, dias.map((f) => nicoNoViene(f)));
  m.cal.falla = (metodo, u, cuerpo) => (['2026-12-07', '2026-12-08'].includes(cuerpo?.start?.date) ? 400 : null);
  for (let i = 0; i < 4; i++) {
    await sincronizarAvisos(m.deps);
    m.avanzar(15);
  }
  assert.deepEqual(m.cal.vivos().map((e) => e.start.date).sort(), dias.slice(2));
  assert.equal(await pendientes(m.db), 2);
  // Se siguen reintentando, por turnos, y entran cuando Google deja de rechazarlas.
  m.cal.falla = null;
  await sincronizarAvisos(m.deps);
  assert.equal(await pendientes(m.db), 0);
  assert.equal(m.cal.vivos().length, 12);
});

test('las de hoy en adelante van antes que las pasadas', async () => {
  const m = montar();
  await guardar(m, [nicoNoViene('2026-11-20'), nicoNoViene('2026-11-25'), nicoNoViene('2026-12-09'), nicoNoViene('2026-11-30')]);
  await sincronizarAvisos(m.deps);
  assert.deepEqual(m.cal.deGoogle().filter((l) => l.metodo === 'POST').map((l) => l.cuerpo.start.date),
    ['2026-11-30', '2026-12-09', '2026-11-20', '2026-11-25']);
});

test('las filas sin trabajo en Google no gastan el cupo de la corrida', async () => {
  const m = montar();
  const dias = Array.from({ length: 40 }, (_, i) => sumarDias('2026-12-07', i));
  await guardar(m, dias.map((f) => ({ tipo: 'dia-equipo', fecha: f, topeEquipoMin: 300 })));
  await guardar(m, [{ ...paolaVideo, fecha: '2027-01-31' }]);
  assert.equal((await sincronizarAvisos(m.deps)).creados, 1);
  assert.equal(await pendientes(m.db), 0);
});

// ─── Sin permiso para escribir en el calendario (R34: versión de prueba) ───

for (const [nombre, valor] of [['apagado', false], ['sin definir', undefined], ['con otro valor', '1']]) {
  test(`calendarioAvisos ${nombre}: no crea, no corrige ni borra nada en Google; las filas quedan pendientes`, async () => {
    const m = montar();
    // Un aviso ya escrito (por producción) y dos cambios después: uno nuevo y un deshacer.
    const lote = await guardar(m, [paolaVideo]);
    await sincronizarAvisos(m.deps);
    await deshacer(m, lote);
    await guardar(m, [nicoNoViene('2026-12-12')]);
    const llamadas = m.cal.llamadas.length;
    const antes = await pendientes(m.db);
    assert.ok(antes > 0);

    const sinPermiso = { ...m.deps, calendarioAvisos: valor };
    assert.deepEqual(await sincronizarAvisos(sinPermiso), { creados: 0, actualizados: 0, borrados: 0, fallidos: 0 });
    const tareas = [];
    programarAvisos({ ...sinPermiso, enSegundoPlano: (p) => tareas.push(p) });
    assert.equal(tareas.length, 0);
    assert.equal(m.cal.llamadas.length, llamadas); // ni siquiera pide el token
    assert.equal(m.cal.vivos().length, 1); // el que ya estaba sigue ahí
    assert.equal(await pendientes(m.db), antes);
  });
}
