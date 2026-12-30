import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { handleVideollamada } from './videollamada.mjs';
import { handlePlanDosDias } from './plan-dos-dias.mjs';
import { borrarLead } from '../recursos/borrado.mjs';
import { horariosLibres, semanaDe, AGENDA, cuandoLegible } from '../../src/data/videollamada.js';
import { procesarRecordatorios, armarCorreoVideollamada } from '../recursos/videollamada.mjs';
import { crearCalendarioSimulado, crearCalendarioGoogle, calendariosDeBloqueo, DESCRIPCION_EVENTO } from '../recursos/calendario-videollamada.mjs';

// 25-dic-2026, viernes, 10:00 en Lima. Semana de lunes 21 a domingo 27.
const t0 = new Date('2026-12-25T15:00:00Z');
const BASE = 'https://www.ajlnutricion.com/api/videollamada';
const post = (url, c) => new Request(url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(c) });

function mundo(env = {}, extra = {}) {
  let ahora = t0;
  const simulados = [];
  const enviados = [];
  const deps = { db: d1DePrueba(), ahora: () => ahora, simulador: (c) => simulados.push(c), sendEmail: async (c) => { enviados.push(c); return true; }, ...extra };
  return { deps, env, simulados, enviados, ir: (d) => { ahora = d; } };
}
const h = async (m, c) => (await handleVideollamada(post(BASE, c), m.env, m.deps)).json();
const g = async (m, e) => (await handleVideollamada(new Request(`${BASE}?e=${e}`), m.env, m.deps)).json();

async function conPlan(m, { nombre = 'Ana María', email = 'ana@correo.com', whatsapp = '987654321', nacimiento = '1991-05-10' } = {}) {
  const p2 = async (c) => (await handlePlanDosDias(post('https://www.ajlnutricion.com/api/plan-2-dias', c), {}, m.deps)).json();
  const base = { visita: `v${Math.random().toString(36).slice(2, 10)}`, o: 'ig-story-plan-261224' };
  const { clave } = await p2({ accion: 'paso', ...base, paso: 'email', nombre, consentimiento: true, valor: email });
  await p2({ accion: 'paso', ...base, clave, paso: 'whatsapp', valor: whatsapp, codigo: 'PE' });
  await p2({ accion: 'paso', ...base, clave, paso: 'reto', valor: 'calle' });
  const r = await p2({ accion: 'calcular', clave, sexo: 'mujer', peso: '75', talla: '160', nacimiento, actividad: 'sentado' });
  return r.enlace;
}

test('pasos: la política dice lo que se guarda, un seudónimo que también queda en el registro de la persona', async () => {
  const m = mundo();
  const visita = 'vpasos00001';
  await handleVideollamada(post(BASE, { accion: 'paso', paso: 'vio', visita, desde: 'directo' }), {}, m.deps);
  const r = await h(m, { accion: 'registrar', visita, nombre: 'Ana', email: 'ana@example.com', whatsapp: '987654321', codigo: 'PE', edad: '34',
    r: { intento: 'no', urgencia: 'esta_semana', presupuesto: 'mas600' } });
  assert.equal(r.ok, true, r.falta);
  const { db } = m.deps;
  const pasos = (await db.prepare('SELECT * FROM llamada_pasos ORDER BY id').all()).results;
  assert.deepEqual(pasos.map((x) => [x.paso, x.visita]), [['vio', visita], ['formulario', visita]]);
  assert.deepEqual(Object.keys(pasos[0]), ['id', 'creado_en', 'visita', 'paso', 'desde', 'prueba'], 'ni nombre, ni contacto, ni ficha');
  const c = await db.prepare('SELECT lead_id, visita FROM capturas').first();
  assert.equal(c.visita, visita, 'el mismo código está en su registro: no es anónimo');
  await borrarLead(db, c.lead_id, t0);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM capturas WHERE visita = ?1').bind(visita).first()).n, 0, 'borrados sus datos, sin vínculo');

  const politica = readFileSync(new URL('../../src/pages/privacidad.astro', import.meta.url), 'utf8');
  assert.doesNotMatch(politica, /contamos, sin datos personales, cuántas visitas|ese paso queda anotado junto a tus datos/);
  assert.match(politica, /Cada paso se anota con el mismo código al azar de tu pestaña/);
});

test('horarios: desde 2 h después y hasta 72 h, solo las horas configuradas, horas de Lima', () => {
  const { horarios, motivo } = horariosLibres({ ahora: t0 });
  assert.equal(motivo, null);
  assert.equal(horarios[0].inicio, '2026-12-25T17:00:00.000Z'); // viernes 12:00 en Lima (antes faltan menos de 2 h)
  assert.equal(horarios.at(-1).inicio, '2026-12-28T15:00:00.000Z'); // lunes 10:00, justo a las 72 h
  assert.equal(horarios.length, 16 + 16 + 18 + 1);
  for (const x of horarios) {
    const lima = new Date(new Date(x.inicio) - 5 * 3600000);
    assert.ok(AGENDA.horario[lima.getUTCDay()].includes(lima.toISOString().slice(11, 16)), x.inicio);
  }
  // Lunes a viernes, 10 a. m. a 8 p. m.; sábado hasta las 6; domingo hasta las 7. La última termina al cierre.
  assert.deepEqual([AGENDA.horario[6][0], AGENDA.horario[6].at(-1), AGENDA.horario[6].length], ['10:00', '17:30', 16]);
  assert.deepEqual([AGENDA.horario[0][0], AGENDA.horario[0].at(-1), AGENDA.horario[0].length], ['10:00', '18:30', 18]);
  for (const d of [1, 2, 3, 4, 5]) assert.deepEqual([AGENDA.horario[d][0], AGENDA.horario[d][1], AGENDA.horario[d].at(-1), AGENDA.horario[d].length], ['10:00', '10:30', '19:30', 20]);
  assert.equal(AGENDA.topePorDia, 2);
});

test('horarios: tope de 2 por día; ese día deja de ofrecer horas y los demás siguen', () => {
  const sabado = ['2026-12-26T16:00:00.000Z', '2026-12-26T17:00:00.000Z']; // sábado 11:00 y 12:00
  const r = horariosLibres({ ahora: t0, tomadas: sabado });
  assert.ok(!r.horarios.some((x) => x.inicio.startsWith('2026-12-26T1') || x.inicio.startsWith('2026-12-26T2')), 'sábado lleno');
  assert.ok(r.horarios.some((x) => x.inicio === '2026-12-25T23:00:00.000Z'), 'el viernes sigue');
  assert.ok(r.horarios.some((x) => x.inicio === '2026-12-27T16:00:00.000Z'), 'el domingo sigue');
  // Al cambiar su propia hora, la suya no cuenta para el tope.
  const cambio = horariosLibres({ ahora: t0, tomadas: sabado, exceptoInicio: sabado[0] });
  assert.ok(cambio.horarios.some((x) => x.inicio === '2026-12-26T22:00:00.000Z'));
});

test('horarios: tope de 10 por semana (lunes a domingo); la semana siguiente sigue abierta', () => {
  // Diez tomadas de lunes a viernes de esta semana (2 por día): no queda nada esta semana.
  const diez = ['21', '22', '23', '24', '25'].flatMap((d) => [`2026-12-${d}T16:00:00.000Z`, `2026-12-${d}T23:00:00.000Z`]);
  assert.deepEqual(horariosLibres({ ahora: new Date('2026-12-22T00:00:00Z'), tomadas: diez }).horarios.length, 0);
  // Viernes 8:00 de Lima: las 72 h no llegan a la semana siguiente.
  const r = horariosLibres({ ahora: new Date('2026-12-25T13:00:00Z'), tomadas: diez });
  assert.deepEqual(r, { horarios: [], motivo: 'tope' });
  // Domingo 27 a las 10:00 de Lima: la ventana llega hasta el miércoles 30, que es otra semana.
  const r2 = horariosLibres({ ahora: new Date('2026-12-27T15:00:00Z'), tomadas: diez });
  assert.ok(r2.horarios.length > 0);
  assert.ok(r2.horarios.every((x) => semanaDe(x.inicio) === '2026-12-28'));
});

test('horarios: sin horas configuradas en las próximas 72 h → motivo sin_horario', () => {
  const r = horariosLibres({ ahora: t0, config: { ...AGENDA, horario: {} } });
  assert.deepEqual(r, { horarios: [], motivo: 'sin_horario' });
});

test('agendar, ver, cambiar y cancelar con el enlace de sus 2 días', async () => {
  const m = mundo();
  const e = await conPlan(m);
  const c = await g(m, e);
  assert.equal(c.nombre, 'Ana');
  assert.equal(c.edad, 35);
  assert.equal(c.videollamada, null);
  const inicio = c.dias[0].horas[0].inicio;
  const a = await h(m, { accion: 'agendar', e, inicio, camino: 'videollamada' });
  assert.equal(a.ok, true);
  assert.equal(a.videollamada.cuando, cuandoLegible(inicio));
  // Una pendiente por persona.
  const otra = await h(m, { accion: 'agendar', e, inicio: c.dias[0].horas[1].inicio });
  assert.equal(otra.ok, false);
  assert.equal(otra.videollamada.inicio, inicio);
  // Al volver, la ve.
  assert.equal((await g(m, e)).videollamada.inicio, inicio);
  // Cambiar.
  const nuevo = c.dias[1].horas[0].inicio;
  const cb = await h(m, { accion: 'cambiar', e, inicio: nuevo });
  assert.equal(cb.videollamada.inicio, nuevo);
  const f = await m.deps.db.prepare('SELECT * FROM videollamadas').first();
  assert.equal(f.veces_cambiada, 1);
  assert.equal(f.camino, 'videollamada');
  // Cancelar libera el horario.
  const x = await h(m, { accion: 'cancelar', e });
  assert.equal(x.videollamada, null);
  assert.ok(x.dias.some((d) => d.horas.some((hh) => hh.inicio === nuevo)));
  assert.equal((await m.deps.db.prepare('SELECT estado FROM videollamadas').first()).estado, 'cancelada');
});

test('dos personas, el mismo horario: la segunda recibe «se acaba de ocupar» y otros horarios', async () => {
  const m = mundo();
  const e1 = await conPlan(m);
  const e2 = await conPlan(m, { nombre: 'Luis', email: 'luis@correo.com', whatsapp: '912345678' });
  const inicio = (await g(m, e1)).dias[0].horas[0].inicio;
  assert.equal((await h(m, { accion: 'agendar', e: e1, inicio })).ok, true);
  const r = await h(m, { accion: 'agendar', e: e2, inicio });
  assert.equal(r.ok, false);
  assert.equal(r.ocupado, true);
  assert.ok(r.dias.length > 0);
  assert.ok(!r.dias.some((d) => d.horas.some((x) => x.inicio === inicio)));
});

test('la base impide dos videollamadas agendadas a la misma hora aunque lleguen a la vez', async () => {
  const m = mundo();
  await conPlan(m);
  const ins = () => m.deps.db.prepare(
    "INSERT INTO videollamadas (lead_id, captura_id, inicio_utc, fin_utc, creado_en, actualizado_en) VALUES (1, 1, '2026-12-25T23:00:00.000Z', '2026-12-25T23:30:00.000Z', 'x', 'x')",
  ).run();
  await ins();
  await assert.rejects(ins(), /UNIQUE/);
});

test('un horario fuera de la ventana o inventado se rechaza', async () => {
  const m = mundo();
  const e = await conPlan(m);
  for (const inicio of ['2026-12-25T15:30:00.000Z', '2026-12-30T14:00:00.000Z', '2026-12-26T14:10:00.000Z', 'mañana']) {
    const r = await h(m, { accion: 'agendar', e, inicio });
    assert.equal(r.ok, false, inicio);
  }
});

test('menor de edad y enlace que no existe: no agendan', async () => {
  const m = mundo();
  const menor = await conPlan(m, { nombre: 'Lía', email: 'lia@correo.com', whatsapp: '911111111', nacimiento: '2012-03-01' });
  if (menor) {
    const c = await g(m, menor);
    assert.ok(c.menor || c.sinEnlace);
  }
  assert.equal((await g(m, 'no-existe-este-enlace')).sinEnlace, true);
  const r = await h(m, { accion: 'agendar', e: 'no-existe-este-enlace', inicio: '2026-12-25T23:00:00.000Z' });
  assert.equal(r.ok, false);
});

test('correos apagados por defecto: no sale nada; en ensayo se arma la confirmación con su enlace', async () => {
  const apagado = mundo();
  const e1 = await conPlan(apagado);
  await h(apagado, { accion: 'agendar', e: e1, inicio: (await g(apagado, e1)).dias[0].horas[0].inicio });
  assert.equal(apagado.simulados.length + apagado.enviados.length, 0);

  const m = mundo({ CORREOS_VIDEOLLAMADA: 'simulado' });
  const e = await conPlan(m);
  await h(m, { accion: 'agendar', e, inicio: (await g(m, e)).dias[0].horas[0].inicio });
  assert.equal(m.enviados.length, 0, 'en ensayo no llama a Resend');
  assert.equal(m.simulados.length, 1);
  assert.equal(m.simulados[0].tipo, 'confirmacion');
  assert.match(m.simulados[0].html, new RegExp(`/videollamada/\\?e=${e}`));
  assert.match(m.simulados[0].html, /testimonios/);
  assert.ok((await m.deps.db.prepare('SELECT confirmacion_enviada_en FROM videollamadas').first()).confirmacion_enviada_en);
});

test('recordatorio: 2 h antes, una sola vez, y otra vez si cambia de horario', async () => {
  const m = mundo({ CORREOS_VIDEOLLAMADA: 'simulado' });
  const e = await conPlan(m);
  const inicio = (await g(m, e)).dias[0].horas[0].inicio; // viernes 18:00 Lima
  await h(m, { accion: 'agendar', e, inicio });
  m.simulados.length = 0;
  m.ir(new Date(new Date(inicio).getTime() - 3 * 3600000));
  assert.equal((await procesarRecordatorios(m.deps.db, m.env, m.deps)).recordatorios, 0);
  m.ir(new Date(new Date(inicio).getTime() - 90 * 60000));
  assert.equal((await procesarRecordatorios(m.deps.db, m.env, m.deps)).recordatorios, 1);
  assert.equal((await procesarRecordatorios(m.deps.db, m.env, m.deps)).recordatorios, 0, 'nunca dos veces');
  assert.equal(m.simulados[0].tipo, 'recordatorio');
  assert.equal((await procesarRecordatorios(m.deps.db, {}, m.deps)).modo, 'apagado');
});

test('textos de los correos: sin datos vacíos y con hora de Lima', () => {
  for (const tipo of ['confirmacion', 'cambio', 'recordatorio', 'cancelacion']) {
    const c = armarCorreoVideollamada(tipo, { nombre: 'Ana María', inicio: '2026-12-25T23:00:00.000Z', fin: '2026-12-25T23:30:00.000Z', enlace: 'abcdefghijklmnop' });
    assert.match(c.html, /viernes 25 de diciembre, 18:00/);
    assert.doesNotMatch(c.html, /undefined|null|\{\{/);
    assert.match(c.html, /videollamada\/\?e=abcdefghijklmnop/);
  }
});

// ─── Calendario simulado (25-dic-2026) ───
const VIERNES_18 = '2026-12-25T23:00:00.000Z'; // viernes 18:00 en Lima
const fila = (m) => m.deps.db.prepare('SELECT * FROM videollamadas ORDER BY id DESC').first();
const horas = (c) => c.dias.flatMap((d) => d.horas.map((x) => x.inicio));

test('calendario: no ofrece horas ocupadas; crea, mueve y borra el evento; el correo lleva su Meet', async () => {
  const cal = crearCalendarioSimulado({ ocupados: [{ desde: '2026-12-25T22:45:00.000Z', hasta: '2026-12-25T23:10:00.000Z' }, { desde: '2026-12-26T00:15:00.000Z', hasta: '2026-12-26T00:45:00.000Z' }] });
  const m = mundo({ CORREOS_VIDEOLLAMADA: 'simulado' }, { calendario: cal });
  const e = await conPlan(m);
  const c = await g(m, e);
  assert.ok(!horas(c).includes(VIERNES_18), 'viernes 18:00 está ocupado en su calendario');
  assert.ok(!horas(c).includes('2026-12-26T00:00:00.000Z'), 'viernes 19:00 también (el bloque se cruza con la llamada)');
  assert.equal((await h(m, { accion: 'agendar', e, inicio: VIERNES_18 })).ocupado, true, 'el servidor tampoco lo acepta');
  const inicio = horas(c)[0];
  assert.equal((await h(m, { accion: 'agendar', e, inicio })).ok, true);
  const f = await fila(m);
  assert.equal(cal.eventos.get(f.evento_id).inicio, inicio);
  assert.match(f.enlace_meet, /^https:\/\/meet\.google\.com\//);
  assert.match(m.simulados[0].html, /meet\.google\.com/);
  // Cambiar: su propio horario no cuenta como ocupado, y el evento se mueve.
  const c2 = await g(m, e);
  assert.ok(horas(c2).includes(inicio));
  const nuevo = horas(c2).find((x) => x !== inicio);
  assert.equal((await h(m, { accion: 'cambiar', e, inicio: nuevo })).ok, true);
  assert.equal(cal.eventos.get(f.evento_id).inicio, nuevo);
  assert.equal(cal.eventos.size, 1);
  // Cancelar borra el evento.
  await h(m, { accion: 'cancelar', e });
  assert.equal(cal.eventos.size, 0);
});

test('calendario que falla: al crear no queda la videollamada; al mover se queda como estaba; al cancelar, se cancela y queda marcada', async () => {
  const m1 = mundo({}, { calendario: crearCalendarioSimulado({ falla: 'crear' }) });
  const e1 = await conPlan(m1);
  const r1 = await h(m1, { accion: 'agendar', e: e1, inicio: horas(await g(m1, e1))[0] });
  assert.equal(r1.ok, false);
  assert.equal(await fila(m1), null);

  const cal = crearCalendarioSimulado();
  const m2 = mundo({}, { calendario: cal });
  const e2 = await conPlan(m2);
  const [a, b] = horas(await g(m2, e2));
  await h(m2, { accion: 'agendar', e: e2, inicio: a });
  cal.mover = async () => { throw new Error('caído'); };
  assert.equal((await h(m2, { accion: 'cambiar', e: e2, inicio: b })).ok, false);
  const f = await fila(m2);
  assert.equal(f.inicio_utc, a);
  assert.equal(f.veces_cambiada, 0);
  cal.borrar = async () => { throw new Error('caído'); };
  assert.equal((await h(m2, { accion: 'cancelar', e: e2 })).ok, true);
  const f2 = await fila(m2);
  assert.equal(f2.estado, 'cancelada');
  assert.equal(f2.calendario_pendiente, 1);
});

test('calendario que no responde: no se ofrece ninguna hora (motivo calendario)', async () => {
  const m = mundo({}, { calendario: crearCalendarioSimulado({ falla: 'ocupados' }) });
  const e = await conPlan(m);
  const c = await g(m, e);
  assert.deepEqual([c.dias, c.motivo], [[], 'calendario']);
});

test('adaptador de Google (respuestas simuladas): freeBusy, evento con Meet y sin invitados, mover y borrar', async () => {
  const llamadas = [];
  const fetchFalso = async (url, o = {}) => {
    llamadas.push({ url, metodo: o.method || 'GET', cuerpo: o.body && !(o.body instanceof URLSearchParams) ? JSON.parse(o.body) : null });
    const ok = (d, status = 200) => ({ ok: status < 400, status, json: async () => d, text: async () => '' });
    if (url.includes('oauth2')) return ok({ access_token: 't', expires_in: 3600 });
    if (url.endsWith('/freeBusy')) return ok({ calendars: { 'alejandro@ejemplo': { busy: [{ start: '2026-12-25T22:00:00Z', end: '2026-12-25T23:00:00Z' }] } } });
    if (o.method === 'POST') return ok({ id: 'ev1', hangoutLink: 'https://meet.google.com/abc' });
    if (o.method === 'DELETE') return ok(null, 404); // ya no existía: no es error
    return ok({});
  };
  const g2 = crearCalendarioGoogle({ VIDEOLLAMADA_CALENDAR_ID: 'alejandro@ejemplo' }, fetchFalso);
  assert.deepEqual(await g2.ocupados('2026-12-25T15:00:00Z', '2026-12-27T15:00:00Z'), [{ desde: '2026-12-25T22:00:00.000Z', hasta: '2026-12-25T23:00:00.000Z' }]);
  assert.deepEqual(await g2.crear({ id: 7, inicio: VIERNES_18, fin: '2026-12-25T23:30:00.000Z', nombre: 'Ana' }), { eventoId: 'ev1', meet: 'https://meet.google.com/abc', invitada: false });
  const ins = llamadas.find((l) => l.metodo === 'POST' && l.url.includes('/events'));
  assert.match(ins.url, /calendars\/alejandro%40ejemplo\/events\?conferenceDataVersion=1&sendUpdates=none/);
  assert.equal(ins.cuerpo.attendees, undefined, 'sin correo, no invita a nadie');
  assert.equal(ins.cuerpo.conferenceData.createRequest.conferenceSolutionKey.type, 'hangoutsMeet');
  await g2.mover('ev1', { inicio: VIERNES_18, fin: '2026-12-25T23:30:00.000Z' });
  assert.ok(llamadas.some((l) => l.metodo === 'PATCH' && l.url.includes('/events/ev1?sendUpdates=all')));
  await g2.borrar('ev1');
});

// ─── Tope de 2 por día en el servidor (25-dic-2026) ───
const SAB = ['2026-12-26T16:00:00.000Z', '2026-12-26T17:00:00.000Z', '2026-12-26T21:00:00.000Z', '2026-12-26T22:00:00.000Z'];
const persona = (m, i) => conPlan(m, { nombre: `Persona ${'ABCDEFG'[i]}`, email: `p${i}@correo.com`, whatsapp: `98700000${i}` });

test('servidor: el tercer pedido del mismo día se rechaza; cancelar libera el cupo', async () => {
  const m = mundo();
  const [a, b, c] = [await persona(m, 1), await persona(m, 2), await persona(m, 3)];
  assert.equal((await h(m, { accion: 'agendar', e: a, inicio: SAB[0] })).ok, true);
  assert.equal((await h(m, { accion: 'agendar', e: b, inicio: SAB[1] })).ok, true);
  const r = await h(m, { accion: 'agendar', e: c, inicio: SAB[2] });
  assert.deepEqual([r.ok, r.ocupado], [false, true]);
  assert.ok(!r.dias.some((d) => d.dia === '2026-12-26'), 'ya no ofrece el sábado');
  assert.ok(!(await g(m, c)).dias.some((d) => d.dia === '2026-12-26'));
  await h(m, { accion: 'cancelar', e: b });
  assert.equal((await h(m, { accion: 'agendar', e: c, inicio: SAB[2] })).ok, true);
});

test('servidor: dos pedidos a la vez por el último cupo del día: entra uno solo', async () => {
  const m = mundo();
  const [a, b, c] = [await persona(m, 1), await persona(m, 2), await persona(m, 3)];
  await h(m, { accion: 'agendar', e: a, inicio: SAB[0] });
  const [x, y] = await Promise.all([h(m, { accion: 'agendar', e: b, inicio: SAB[2] }), h(m, { accion: 'agendar', e: c, inicio: SAB[3] })]);
  assert.equal([x, y].filter((r) => r.ok).length, 1);
  const n = await m.deps.db.prepare("SELECT COUNT(*) AS n FROM videollamadas WHERE estado = 'agendada' AND inicio_utc >= '2026-12-26T05:00:00.000Z' AND inicio_utc < '2026-12-27T05:00:00.000Z'").first();
  assert.equal(n.n, 2);
});

test('servidor: cambiar de hora dentro de un día lleno no cuenta doble; a otro día lleno, no', async () => {
  const m = mundo();
  const [a, b, c] = [await persona(m, 1), await persona(m, 2), await persona(m, 3)];
  await h(m, { accion: 'agendar', e: a, inicio: SAB[0] });
  await h(m, { accion: 'agendar', e: b, inicio: SAB[1] });
  const r = await h(m, { accion: 'cambiar', e: a, inicio: SAB[2] });
  assert.equal(r.ok, true, 'mismo día, su cupo es el mismo');
  await h(m, { accion: 'agendar', e: c, inicio: '2026-12-25T23:00:00.000Z' }); // viernes 18:00
  const r2 = await h(m, { accion: 'cambiar', e: c, inicio: SAB[3] });
  assert.deepEqual([r2.ok, r2.ocupado], [false, true]);
  assert.equal((await m.deps.db.prepare('SELECT inicio_utc FROM videollamadas WHERE captura_id = (SELECT captura_id FROM recurso_plan_dos_dias WHERE enlace = ?1)').bind(c).first()).inicio_utc, '2026-12-25T23:00:00.000Z');
});

test('servidor: el tope de 10 por semana también se cumple en la sentencia que agenda', async () => {
  const m = mundo();
  // Diez ya agendadas de lunes a viernes (insertadas directo, como si fueran de días anteriores).
  await persona(m, 2);
  for (const t of ['21', '22', '23', '24', '25'].flatMap((d) => [`2026-12-${d}T16:00:00.000Z`, `2026-12-${d}T17:00:00.000Z`])) {
    await m.deps.db.prepare("INSERT INTO videollamadas (lead_id, captura_id, inicio_utc, fin_utc, creado_en, actualizado_en) VALUES (1, 1, ?1, ?1, 'x', 'x')").bind(t).run();
  }
  const e = await persona(m, 1);
  const r = await h(m, { accion: 'agendar', e, inicio: SAB[0] });
  assert.equal(r.ok, false);
});

// ─── El calendario propio y los calendarios que solo bloquean (25-dic-2026) ───
test('calendarios de bloqueo: sus horas no se ofrecen; si uno no responde, no se ofrece ninguna', async () => {
  const clinica = { ocupados: [{ desde: '2026-12-26T15:30:00.000Z', hasta: '2026-12-26T16:30:00.000Z' }] }; // consulta el sábado 10:30 a 11:30
  const cal = crearCalendarioSimulado({ bloqueos: [clinica] });
  const m = mundo({}, { calendario: cal });
  const e = await conPlan(m);
  const c = await g(m, e);
  assert.ok(!horas(c).includes('2026-12-26T16:00:00.000Z'), 'sábado 11:00 choca con la consulta de la clínica');
  assert.ok(horas(c).includes('2026-12-26T17:00:00.000Z'), 'sábado 12:00 sigue');
  await h(m, { accion: 'agendar', e, inicio: '2026-12-26T17:00:00.000Z' });
  assert.equal(cal.eventos.size, 1, 'la videollamada se crea en el principal, no en el de bloqueo');
  const m2 = mundo({}, { calendario: crearCalendarioSimulado({ bloqueos: [{ ocupados: [] }, { falla: true }] }) });
  const c2 = await g(m2, await conPlan(m2));
  assert.deepEqual([c2.dias, c2.motivo], [[], 'calendario']);
});

test('adaptador de Google: consulta el propio y los de bloqueo juntos; crea solo en el propio; uno sin acceso = error', async () => {
  const env = { VIDEOLLAMADA_CALENDAR_ID: 'ceo@ejemplo', VIDEOLLAMADA_CALENDARIOS_BLOQUEO: ' clinica@ejemplo , ceo@ejemplo,, otro@ejemplo' };
  assert.deepEqual(calendariosDeBloqueo(env), ['clinica@ejemplo', 'otro@ejemplo']);
  const llamadas = [];
  let respuesta = {
    'ceo@ejemplo': { busy: [{ start: '2026-12-25T22:00:00Z', end: '2026-12-25T23:00:00Z' }] },
    'clinica@ejemplo': { busy: [{ start: '2026-12-26T15:00:00Z', end: '2026-12-26T16:00:00Z' }] },
    'otro@ejemplo': { busy: [] },
  };
  const fetchFalso = async (url, o = {}) => {
    llamadas.push({ url, metodo: o.method || 'GET', cuerpo: o.body && !(o.body instanceof URLSearchParams) ? JSON.parse(o.body) : null });
    const ok = (d) => ({ ok: true, status: 200, json: async () => d });
    if (url.includes('oauth2')) return ok({ access_token: 't', expires_in: 3600 });
    if (url.endsWith('/freeBusy')) return ok({ calendars: respuesta });
    return ok({ id: 'ev1', hangoutLink: 'https://meet.google.com/abc' });
  };
  const gc = crearCalendarioGoogle(env, fetchFalso);
  const oc = await gc.ocupados('2026-12-25T15:00:00Z', '2026-12-28T15:00:00Z');
  assert.equal(oc.length, 2);
  assert.deepEqual(llamadas.find((l) => l.url.endsWith('/freeBusy')).cuerpo.items.map((x) => x.id), ['ceo@ejemplo', 'clinica@ejemplo', 'otro@ejemplo']);
  await gc.crear({ id: 1, inicio: VIERNES_18, fin: '2026-12-25T23:30:00.000Z', nombre: 'Ana' });
  assert.match(llamadas.at(-1).url, /calendars\/ceo%40ejemplo\/events/);
  respuesta = { ...respuesta, 'clinica@ejemplo': { errors: [{ reason: 'notFound' }] } };
  await assert.rejects(gc.ocupados('2026-12-25T15:00:00Z', '2026-12-28T15:00:00Z'), /de bloqueo/);
});

test('aviso al equipo: al agendar, cambiar y cancelar; sin peso ni talla; sin destinatario no sale', async () => {
  const m = mundo({ AVISO_VIDEOLLAMADA_PARA: 'quien@example.com' });
  const e = await conPlan(m);
  await h(m, { accion: 'agendar', e, inicio: SAB[0] });
  await h(m, { accion: 'cambiar', e, inicio: SAB[1] });
  await h(m, { accion: 'cancelar', e });
  assert.deepEqual(m.enviados.map((c) => c.subject.split(':')[0]), ['Videollamada agendada', 'Videollamada cambiada', 'Videollamada cancelada']);
  for (const c of m.enviados) {
    assert.equal(c.to, 'quien@example.com');
    assert.match(c.html, /Ana María/);
    assert.match(c.html, /wa\.me\/51987654321/);
    assert.match(c.html, /https:\/\/www\.ajlnutricion\.com\/panel\/leads\//);
    assert.doesNotMatch(c.html, /peso|talla|75|160 ?cm/i);
  }
  const sin = mundo();
  await h(sin, { accion: 'agendar', e: await conPlan(sin), inicio: SAB[0] });
  assert.equal(sin.enviados.length, 0);
});

test('adaptador de Google sin permiso de freeBusy: lee los eventos y los compara en UTC; marca las pruebas', async () => {
  const pedidos = [];
  const falso = async (url, o = {}) => {
    pedidos.push({ url: String(url), cuerpo: typeof o.body === 'string' ? o.body : '' });
    const ok = (d) => ({ ok: true, status: 200, json: async () => d });
    if (String(url).includes('oauth2')) return ok({ access_token: 'AT', expires_in: 3600 });
    if (String(url).endsWith('/freeBusy')) return { ok: false, status: 403, json: async () => ({}) };
    if (o.method === 'POST') return ok({ id: 'ev1', reminders: { overrides: [{ minutes: 60 }, { minutes: 30 }] } });
    return ok({ items: [
      { start: { dateTime: '2026-12-28T12:00:00-05:00' }, end: { dateTime: '2026-12-28T12:30:00-05:00' } },
      { start: { date: '2026-12-29' }, end: { date: '2026-12-30' } },
      { status: 'cancelled' },
      { transparency: 'transparent', start: { date: '2026-12-31' }, end: { date: '2027-01-01' } },
    ] });
  };
  const gc = crearCalendarioGoogle({ VIDEOLLAMADA_CALENDAR_ID: 'ceo@ejemplo' }, falso);
  assert.deepEqual(await gc.ocupados('2026-12-28T00:00:00Z', '2026-12-31T00:00:00Z'), [
    { desde: '2026-12-28T17:00:00.000Z', hasta: '2026-12-28T17:30:00.000Z' },
    { desde: '2026-12-29T05:00:00.000Z', hasta: '2026-12-30T05:00:00.000Z' },
  ]);
  await gc.crear({ id: 1, inicio: '2026-12-28T18:00:00.000Z', fin: '2026-12-28T18:30:00.000Z', nombre: 'Ana', prueba: true });
  assert.match(pedidos.at(-1).cuerpo, /"summary":"PRUEBA · Videollamada AJL · Ana"/);
});

// 26-dic-2026: lo que dice bajo «Confirmar mi llamada» queda guardado con su versión, una sola vez.
test('agendar guarda el aviso de WhatsApp con su versión, sin repetirlo al cambiar', async () => {
  const m = mundo();
  const e = await conPlan(m);
  const c = await g(m, e);
  assert.equal((await h(m, { accion: 'agendar', e, inicio: c.dias[0].horas[0].inicio })).ok, true);
  const avisos = async () => (await m.deps.db.prepare("SELECT texto, version_texto FROM lead_permisos WHERE tipo = 'contacto_por_videollamada'").all()).results;
  const t = [{ texto: 'Al confirmar, aceptas que te contactemos sobre tu videollamada.', version_texto: 'agenda-2026-12-28b' }];
  assert.deepEqual(await avisos(), t);
  await h(m, { accion: 'cancelar', e });
  const c2 = await g(m, e);
  await h(m, { accion: 'agendar', e, inicio: c2.dias[0].horas[1].inicio });
  assert.deepEqual(await avisos(), t, 'no se repite');
});

// 26-dic-2026: «Cambiar horario» y «Cancelar», dos botones del mismo tamaño; abrir un enlace del correo no cancela nada.
test('correos de videollamada: dos botones, cada uno a lo suyo, y abrir el enlace no cancela', async () => {
  for (const tipo of ['confirmacion', 'cambio', 'recordatorio']) {
    const c = armarCorreoVideollamada(tipo, { nombre: 'Ana', inicio: '2026-12-28T15:00:00Z', fin: '2026-12-28T15:30:00Z', enlace: 'abcDEF' });
    assert.doesNotMatch(c.html, /Cambiar o cancelar/);
    const a = [...c.html.matchAll(/<a href="([^"]+)"[^>]*>(Cambiar horario|Cancelar)<\/a>/g)].map((m) => [m[2], m[1].replace(/&amp;/g, '&')]);
    assert.deepEqual(a.map((x) => x[0]), ['Cambiar horario', 'Cancelar'], tipo);
    assert.match(a[0][1], /\/videollamada\/\?e=abcDEF&accion=cambiar&correo=vl-[a-z]+$/);
    assert.match(a[1][1], /\/videollamada\/\?e=abcDEF&accion=cancelar&correo=vl-[a-z]+$/);
    // Mismo alto y ancho: los dos con el mismo relleno, borde y tabla a todo el ancho.
    const celdas = [...c.html.matchAll(/<td align="center" bgcolor="(#[0-9A-F]+)" style="[^"]*border:2px solid[^"]*">/g)].map((m) => m[1]);
    assert.deepEqual(celdas, ['#FFCC4D', '#FFFFFF']);
  }
  // Una petición GET con esos enlaces (lo que hace un filtro de correo) no cambia nada en la base.
  const m = mundo();
  const e = await conPlan(m);
  await h(m, { accion: 'agendar', e, inicio: (await g(m, e)).dias[0].horas[0].inicio });
  for (const accion of ['cancelar', 'cambiar']) await handleVideollamada(new Request(`${BASE}?e=${e}&accion=${accion}`), m.env, m.deps);
  assert.equal((await m.deps.db.prepare('SELECT estado FROM videollamadas').first()).estado, 'agendada');
});

// 26-dic-2026: «Unirme a la videollamada» es un botón azul debajo de la fecha; sin enlace de Meet no sale.
test('correos de videollamada: botón «Unirme» arriba si hay Meet, y nada si no', () => {
  for (const tipo of ['confirmacion', 'cambio', 'recordatorio']) {
    const base = { nombre: 'Ana', inicio: '2026-12-28T15:00:00Z', fin: '2026-12-28T15:30:00Z', enlace: 'abcDEF' };
    const con = armarCorreoVideollamada(tipo, { ...base, enlaceMeet: 'https://meet.google.com/abc-defg-hij' }).html;
    const botones = [...con.matchAll(/<a href="[^"]+"[^>]*>(Unirme a la videollamada|Cambiar horario|Cancelar)<\/a>/g)].map((m) => m[1]);
    assert.deepEqual(botones, ['Unirme a la videollamada', 'Cambiar horario', 'Cancelar'], tipo);
    assert.equal((con.match(/meet\.google\.com\/abc-defg-hij"/g) || []).length, 1, 'el enlace de Meet no se duplica');
    assert.ok(con.indexOf('Unirme a la videollamada') < con.indexOf('Antes de conversar') || tipo === 'cambio');
    assert.match(con, /bgcolor="#20294D"[^>]*>\s*<a href="https:\/\/meet\.google\.com/);
    const sin = armarCorreoVideollamada(tipo, base).html;
    assert.doesNotMatch(sin, /Unirme a la videollamada/);
    assert.match(sin, /Te enviaremos el enlace para entrar/);
  }
});

// ─── Descanso de media hora entre videollamadas (28-dic-2026) ───
test('descanso: con una de 10:00 a 10:30, la siguiente libre es 11:00 y la anterior termina a las 9:30', () => {
  assert.equal(AGENDA.descansoMin, 30);
  // Domingo 27 con horas desde las 9:00 (solo para el ejemplo) y una videollamada a las 10:00 de Lima.
  const config = { ...AGENDA, horario: { 0: ['09:00', '09:30', '10:00', '10:30', '11:00', '11:30'] } };
  const diez = '2026-12-27T15:00:00.000Z';
  const libres = horariosLibres({ ahora: t0, tomadas: [diez], config }).horarios.map((x) => x.inicio);
  assert.deepEqual(libres, ['2026-12-27T14:00:00.000Z', '2026-12-27T16:00:00.000Z', '2026-12-27T16:30:00.000Z']); // 9:00, 11:00 y 11:30
  // Sin descanso, 9:30 y 10:30 vuelven.
  const sin = horariosLibres({ ahora: t0, tomadas: [diez], config: { ...config, descansoMin: 0 } }).horarios.map((x) => x.inicio);
  assert.ok(sin.includes('2026-12-27T14:30:00.000Z') && sin.includes('2026-12-27T15:30:00.000Z'));
  // Al cambiar de horario, su propia videollamada no le bloquea las vecinas.
  const propia = horariosLibres({ ahora: t0, tomadas: [diez], config, exceptoInicio: diez }).horarios.map((x) => x.inicio);
  assert.equal(propia.length, 6);
});

test('descanso en el servidor: inicio a 0 o 15 minutos de otra videollamada = «ocupado», también mandado a mano', async () => {
  const m = mundo();
  const [a, b] = [await persona(m, 1), await persona(m, 2)];
  assert.equal((await h(m, { accion: 'agendar', e: a, inicio: SAB[0] })).ok, true); // sábado 11:00–11:30
  // 10:30 (termina justo cuando empieza la otra), 11:30 (empieza justo cuando termina), 11:45 (a 15 minutos).
  for (const inicio of ['2026-12-26T15:30:00.000Z', '2026-12-26T16:30:00.000Z', '2026-12-26T16:45:00.000Z']) {
    const r = await h(m, { accion: 'agendar', e: b, inicio });
    assert.deepEqual([r.ok, r.ocupado], [false, true], inicio);
    assert.ok(!r.dias.flatMap((d) => d.horas).some((x) => ['2026-12-26T15:30:00.000Z', '2026-12-26T16:30:00.000Z'].includes(x.inicio)), 'no las vuelve a ofrecer');
  }
  // A media hora o más, sí.
  assert.equal((await h(m, { accion: 'agendar', e: b, inicio: SAB[1] })).ok, true); // 12:00
});

test('descanso al cambiar: su propia cita no le bloquea las vecinas; la de otra persona, sí', async () => {
  const m = mundo();
  const [a, b] = [await persona(m, 1), await persona(m, 2)];
  await h(m, { accion: 'agendar', e: a, inicio: SAB[0] }); // 11:00
  assert.equal((await h(m, { accion: 'cambiar', e: a, inicio: '2026-12-26T15:30:00.000Z' })).ok, true, '10:30, junto a la suya');
  assert.equal((await h(m, { accion: 'agendar', e: b, inicio: SAB[0] })).ok, false, '11:00 queda pegada a la de 10:30');
  assert.equal((await h(m, { accion: 'agendar', e: b, inicio: '2026-12-26T16:30:00.000Z' })).ok, true, '11:30');
  const r = await h(m, { accion: 'cambiar', e: a, inicio: SAB[0] }); // 11:00 pegada a la de 11:30 de otra persona
  assert.deepEqual([r.ok, r.ocupado], [false, true]);
  assert.equal((await g(m, a)).videollamada.inicio, '2026-12-26T15:30:00.000Z', 'se queda como estaba');
});

test('descanso en la misma sentencia que agenda: dos pedidos a la vez en horas vecinas, entra uno solo', async () => {
  const m = mundo();
  const [a, b] = [await persona(m, 1), await persona(m, 2)];
  const [x, y] = await Promise.all([h(m, { accion: 'agendar', e: a, inicio: SAB[0] }), h(m, { accion: 'agendar', e: b, inicio: '2026-12-26T16:30:00.000Z' })]);
  assert.equal([x, y].filter((r) => r.ok).length, 1);
});

test('F73: la confirmación lleva un enlace de texto a los planes, después de la fecha; los otros correos no', () => {
  const datos = { nombre: 'Ana María', inicio: SAB[0], fin: '2026-12-26T16:30:00.000Z', enlace: 'enlace-de-prueba-0001' };
  const { html } = armarCorreoVideollamada('confirmacion', datos);
  const i = html.indexOf('href="https://www.ajlnutricion.com/reservar/?correo=vl-confirmacion"');
  assert.ok(i > 0, 'enlace a /reservar/');
  assert.match(html, />Si quieres, mira nuestros planes y sus precios<\/a>/);
  assert.ok(i > html.indexOf(cuandoLegible(SAB[0])), 'va después de la fecha');
  assert.ok(i < html.indexOf('Antes de conversar'), 'y antes de la tarea');
  assert.ok(!/<td[^>]*><a href="https:\/\/www\.ajlnutricion\.com\/reservar\//.test(html), 'no es un botón');
  for (const tipo of ['cambio', 'recordatorio', 'cancelacion']) assert.doesNotMatch(armarCorreoVideollamada(tipo, datos).html, /\/reservar\//, tipo);
});

test('F74: el aviso interno va a una sola dirección; con dos o más no sale nada y no se registran las direcciones', async () => {
  const una = mundo({ AVISO_VIDEOLLAMADA_PARA: '  quien@example.com ' });
  await h(una, { accion: 'agendar', e: await conPlan(una), inicio: SAB[0] });
  assert.equal(una.enviados.length, 1);
  assert.equal(una.enviados[0].to, 'quien@example.com');

  const avisos = [];
  const warn = console.warn;
  console.warn = (...a) => avisos.push(a.join(' '));
  try {
    for (const para of ['uno@example.com,dos@example.com', 'uno@example.com; dos@example.com', 'uno@example.com dos@example.com', 'no-es-correo']) {
      const m = mundo({ AVISO_VIDEOLLAMADA_PARA: para });
      const r = await h(m, { accion: 'agendar', e: await conPlan(m), inicio: SAB[0] });
      assert.equal(r.ok, true, 'la videollamada se agenda igual');
      assert.equal(m.enviados.length, 0, para);
    }
  } finally { console.warn = warn; }
  assert.equal(avisos.length, 4);
  for (const a of avisos) {
    assert.match(a, /AVISO_VIDEOLLAMADA_PARA/);
    assert.doesNotMatch(a, /@|no-es-correo/, 'sin las direcciones');
  }
});

// ─── Google invita a la persona (28-dic-2026) ───
test('invitación de Google: al agendar, cambiar y cancelar; el evento no lleva WhatsApp, respuestas ni enlaces', async () => {
  const cal = crearCalendarioSimulado();
  const m = mundo({ CORREOS_VIDEOLLAMADA: 'simulado' }, { calendario: cal });
  const e = await conPlan(m);
  await h(m, { accion: 'agendar', e, inicio: SAB[0] });
  const f = await fila(m);
  const ev = cal.eventos.get(f.evento_id);
  assert.equal(ev.invitada, 'ana@correo.com');
  assert.deepEqual([ev.guestsCanInviteOthers, ev.guestsCanSeeOtherGuests, ev.guestsCanModify], [false, false, false]);
  assert.equal(ev.descripcion, DESCRIPCION_EVENTO);
  const visible = `${ev.titulo} ${ev.descripcion}`;
  assert.doesNotMatch(visible, /987|wa\.me|http|panel|mis-2-dias|videollamada\/\?e=|María/);
  await h(m, { accion: 'cambiar', e, inicio: SAB[1] });
  await h(m, { accion: 'cancelar', e });
  assert.deepEqual(cal.invitaciones.map((x) => x.tipo), ['invitacion', 'cambio', 'cancelacion']);
  assert.equal(m.simulados.length, 3, 'nuestros correos salen igual');
});

test('invitación de Google rechazada: la cita queda, sin invitada, y nuestro correo sale', async () => {
  const cal = crearCalendarioSimulado({ falla: 'invitar' });
  const m = mundo({ CORREOS_VIDEOLLAMADA: 'simulado' }, { calendario: cal });
  const e = await conPlan(m);
  assert.equal((await h(m, { accion: 'agendar', e, inicio: SAB[0] })).ok, true);
  const f = await fila(m);
  assert.equal(f.estado, 'agendada');
  assert.equal(cal.eventos.get(f.evento_id).invitada, null);
  assert.equal(cal.invitaciones.length, 0);
  assert.equal(m.simulados.length, 1);
});

test('adaptador de Google: invita con sendUpdates=all, sin permisos para la invitada; si Google la rechaza, crea sin ella', async () => {
  const pedidos = [];
  let rechazar = false;
  const falso = async (url, o = {}) => {
    const cuerpo = typeof o.body === 'string' ? JSON.parse(o.body) : null;
    pedidos.push({ url: String(url), metodo: o.method || 'GET', cuerpo });
    const ok = (d) => ({ ok: true, status: 200, json: async () => d });
    if (String(url).includes('oauth2')) return ok({ access_token: 'AT', expires_in: 3600 });
    if (o.method === 'POST' && rechazar && cuerpo?.attendees) return { ok: false, status: 400, json: async () => ({}) };
    return ok({ id: 'ev1', hangoutLink: 'https://meet.google.com/abc' });
  };
  const gc = crearCalendarioGoogle({ VIDEOLLAMADA_CALENDAR_ID: 'ceo@ejemplo' }, falso);
  const r = await gc.crear({ id: 7, inicio: SAB[0], fin: SAB[1], nombre: 'Ana', email: 'ana@example.com' });
  const p1 = pedidos.at(-1);
  assert.equal(r.invitada, true);
  assert.match(p1.url, /sendUpdates=all/);
  assert.deepEqual(p1.cuerpo.attendees, [{ email: 'ana@example.com' }]);
  assert.deepEqual([p1.cuerpo.guestsCanInviteOthers, p1.cuerpo.guestsCanSeeOtherGuests, p1.cuerpo.guestsCanModify], [false, false, false]);
  assert.equal(p1.cuerpo.description, DESCRIPCION_EVENTO);
  assert.doesNotMatch(JSON.stringify({ s: p1.cuerpo.summary, d: p1.cuerpo.description }), /http|wa\.me|987/);
  await gc.mover('ev1', { inicio: SAB[1], fin: SAB[2] });
  assert.match(pedidos.at(-1).url, /sendUpdates=all/);
  await gc.borrar('ev1');
  assert.match(pedidos.at(-1).url, /sendUpdates=all/);
  rechazar = true;
  const n = pedidos.length;
  const r2 = await gc.crear({ id: 8, inicio: SAB[0], fin: SAB[1], nombre: 'Ana', email: 'ana@example.com' });
  assert.equal(r2.invitada, false);
  const reintento = pedidos.slice(n).filter((x) => x.metodo === 'POST');
  assert.equal(reintento.length, 2);
  assert.equal(reintento[1].cuerpo.attendees, undefined);
  assert.match(reintento[1].url, /sendUpdates=none/);
  // Sin correo válido no se invita a nadie.
  const r3 = await gc.crear({ id: 9, inicio: SAB[0], fin: SAB[1], nombre: 'Ana', email: 'no es correo' });
  assert.equal(r3.invitada, false);
});

test('aviso al equipo: lleva el enlace de Meet al agendar y al cambiar, no al cancelar', async () => {
  const cal = crearCalendarioSimulado();
  const m = mundo({ AVISO_VIDEOLLAMADA_PARA: 'quien@example.com' }, { calendario: cal });
  const e = await conPlan(m);
  await h(m, { accion: 'agendar', e, inicio: SAB[0] });
  await h(m, { accion: 'cambiar', e, inicio: SAB[1] });
  await h(m, { accion: 'cancelar', e });
  const [ag, ca, cn] = m.enviados;
  assert.match(ag.html, /Videollamada: <a href="https:\/\/meet\.google\.com\/sim-1"/);
  assert.match(ca.html, /meet\.google\.com\/sim-1/);
  assert.doesNotMatch(cn.html, /meet\.google\.com/);
});
