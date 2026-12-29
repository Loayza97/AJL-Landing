import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { handleVideollamada } from './videollamada.mjs';
import { handleQuieroMiPlan } from './quiero-mi-plan.mjs';
import { handlePlanDosDias } from './plan-dos-dias.mjs';
import { resumenPasos } from '../recursos/llamada.mjs';
import { AVISO_CLASE, AVISO_CLASE_DIRECTO, AVISO_LLAMADA, GUIAS_CLASE } from '../../src/data/llamada.js';

const t0 = new Date('2026-12-25T15:00:00Z'); // viernes 10:00 en Lima
const post = (url, c) => new Request(url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(c) });
const VL = 'https://www.ajlnutricion.com/api/videollamada';
const QP = 'https://www.ajlnutricion.com/api/quiero-mi-plan';
function mundo() {
  const deps = { db: d1DePrueba(), ahora: () => t0, simulador: () => {}, sendEmail: async () => true };
  return { deps, env: {} };
}
const vl = async (m, c) => { const r = await handleVideollamada(post(VL, c), m.env, m.deps); return r.status === 204 ? { status: 204 } : r.json(); };
const vlGet = async (m, e) => (await handleVideollamada(new Request(`${VL}?e=${e}`), m.env, m.deps)).json();
const qp = async (m, c) => (await handleQuieroMiPlan(post(QP, c), m.env, m.deps)).json();
const qpGet = async (m, e) => (await handleQuieroMiPlan(new Request(`${QP}?e=${e}`), m.env, m.deps)).json();
const R = { intento: 'nutricionista', como_le_fue: 'recupere', urgencia: 'este_mes', presupuesto: 'mas600' };
const directo = (m, extra = {}) => vl(m, { accion: 'registrar', nombre: 'Rosa Elena', email: 'rosa@correo.com', whatsapp: '987111222', codigo: 'PE', edad: '41', r: R, visita: 'visita01', ...extra });
const uno = (m, sql, ...a) => m.deps.db.prepare(sql).bind(...a).first();

test('directo, camino «videollamada»: queda con su enlace, sus respuestas y va a la agenda; agenda y cancela', async () => {
  const m = mundo();
  const d = await directo(m);
  assert.equal(d.ok, true);
  assert.equal(d.camino, 'videollamada');
  assert.equal(d.nombre, 'Rosa');
  const p = await uno(m, `SELECT c.*, e.valor AS email, w.valor AS whatsapp, l.nombre AS ficha FROM capturas c JOIN leads l ON l.id = c.lead_id
    JOIN lead_identificadores e ON e.id = c.correo_id JOIN lead_identificadores w ON w.id = c.whatsapp_id WHERE c.enlace_gestion = ?1`, d.enlace);
  const per = await uno(m, 'SELECT tipo, texto, version_texto FROM lead_permisos WHERE captura_id = ?1', p.id);
  assert.deepEqual(per, { tipo: 'contacto_por_videollamada', texto: AVISO_LLAMADA, version_texto: 'llamada-2026-12-25' });
  assert.deepEqual([p.recurso_id, p.ficha, p.edad, p.menor, p.email, p.whatsapp], ['llamada', 'Rosa Elena', 41, 0, 'rosa@correo.com', '+51987111222']);
  const pc = await uno(m, 'SELECT * FROM recurso_precalificacion WHERE captura_id = ?1', p.id);
  assert.deepEqual([pc.intento, pc.como_le_fue, pc.urgencia, pc.presupuesto, pc.camino, pc.desde], ['nutricionista', 'recupere', 'este_mes', 'mas600', 'videollamada', 'llamada']);
  // No entra a la serie de correos del recurso: no pidió sus 2 días.
  assert.equal((await uno(m, 'SELECT COUNT(*) AS n FROM recurso_secuencias')).n, 0);
  // Con su enlace: la agenda.
  const c = await vlGet(m, d.enlace);
  assert.equal(c.nombre, 'Rosa');
  assert.ok(c.dias.length > 0);
  const inicio = c.dias[0].horas[0].inicio;
  assert.equal((await vl(m, { accion: 'agendar', e: d.enlace, inicio, camino: d.camino, visita: 'visita01' })).ok, true);
  assert.equal((await vl(m, { accion: 'cancelar', e: d.enlace, visita: 'visita01' })).ok, true);
  const pasos = await resumenPasos(m.deps.db, '2026-01-01', '2027-01-01');
  assert.deepEqual([pasos.formulario.directo, pasos.agendo.directo, pasos.cancelo.directo], [1, 1, 1]);
});

test('directo: el camino «planes» también va a la agenda; los demás siguen a su camino en «Quiero mi plan»', async () => {
  const m = mundo();
  assert.equal((await directo(m, { r: { ...R, presupuesto: '350a600' } })).camino, 'planes');
  const clase = await directo(m, { email: 'otra@correo.com', whatsapp: '987333444', r: { intento: 'no', urgencia: 'mirando', presupuesto: 'menos250' } });
  assert.equal(clase.camino, 'clase');
  assert.equal(clase.r.como_le_fue, undefined);
  // «Quiero mi plan» la reconoce con su enlace y la anota con un toque.
  assert.equal((await qpGet(m, clase.enlace)).nombre, 'Rosa');
  assert.equal((await qp(m, { accion: 'anotar_clase', e: clase.enlace })).enListaClase, true);
});

test('directo: menor de 18, sin agenda y sin guardar sus datos; datos o respuestas que faltan, no pasa', async () => {
  const m = mundo();
  const d = await directo(m, { edad: '16' });
  assert.deepEqual([d.ok, d.menor, d.enlace], [true, true, undefined]);
  assert.equal((await uno(m, 'SELECT COUNT(*) AS n FROM capturas')).n, 0);
  assert.equal((await directo(m, { edad: 'treinta' })).ok, false);
  assert.equal((await directo(m, { email: 'rosa@' })).ok, false);
  assert.equal((await directo(m, { whatsapp: '123' })).ok, false);
  const sinComo = await directo(m, { r: { intento: 'medico', urgencia: 'este_mes', presupuesto: 'mas600' } });
  assert.deepEqual([sinComo.ok, sinComo.falta], [false, 'como_le_fue']);
  assert.equal((await directo(m, { r: { ...R, presupuesto: 'un_millon' } })).ok, false);
  assert.equal((await uno(m, 'SELECT COUNT(*) AS n FROM capturas')).n, 0);
});

test('pasos: vio y video una vez por visita; con visita inválida o paso raro no anota y responde 204', async () => {
  const m = mundo();
  for (let i = 0; i < 3; i++) assert.equal((await vl(m, { accion: 'paso', paso: 'vio', visita: 'visita02', desde: 'recurso' })).status, 204);
  await vl(m, { accion: 'paso', paso: 'video', visita: 'visita02', desde: 'recurso' });
  await vl(m, { accion: 'paso', paso: 'vio', visita: 'visita03', desde: 'directo' });
  assert.equal((await vl(m, { accion: 'paso', paso: 'agendo', visita: 'visita03' })).status, 204, 'agendó solo lo anota el servidor');
  await vl(m, { accion: 'paso', paso: 'vio', visita: 'x' });
  const r = await resumenPasos(m.deps.db, '2026-01-01', '2027-01-01');
  assert.deepEqual([r.vio.total, r.vio.recurso, r.vio.directo, r.video.total, r.agendo.total], [2, 1, 1, 1, 0]);
});

test('lista de espera: con un toque guarda el aviso que leyó y cuándo; sin enlace, con sus datos y una sola vez', async () => {
  const m = mundo();
  // Con enlace del recurso.
  const p2 = async (c) => (await handlePlanDosDias(post('https://www.ajlnutricion.com/api/plan-2-dias', c), {}, m.deps)).json();
  const base = { visita: 'visita04', o: 'ig-story-plan-261224' };
  const { clave } = await p2({ accion: 'paso', ...base, paso: 'email', nombre: 'Ana', consentimiento: true, valor: 'ana@correo.com' });
  await p2({ accion: 'paso', ...base, clave, paso: 'whatsapp', valor: '987654321', codigo: 'PE' });
  await p2({ accion: 'paso', ...base, clave, paso: 'reto', valor: 'calle' });
  const { enlace } = await p2({ accion: 'calcular', clave, sexo: 'mujer', peso: '75', talla: '160', nacimiento: '1991-05-10', actividad: 'sentado' });
  await qp(m, { accion: 'anotar_clase', e: enlace });
  const a = await uno(m, "SELECT texto, otorgado_en FROM lead_permisos WHERE tipo = 'aviso_de_clase' AND captura_id = 1");
  assert.deepEqual([a.texto, a.otorgado_en], [AVISO_CLASE, t0.toISOString()]);
  // Sin enlace: con sus datos; una pasada de «Quiero mi plan» sin persona queda con la suya.
  const pasada = await qp(m, { accion: 'empezar' });
  const datos = { accion: 'anotar_clase', nombre: 'Luis', email: 'luis@correo.com', whatsapp: '912345678', codigo: 'PE', clave: pasada.clave, visita: 'visita05' };
  assert.equal((await qp(m, datos)).enListaClase, true);
  const l = await uno(m, `SELECT p.texto, p.version_texto, c.recurso_id, (SELECT COUNT(*) FROM recurso_precalificacion q WHERE q.captura_id = c.id) AS pasadas
    FROM lead_permisos p JOIN capturas c ON c.id = p.captura_id JOIN lead_identificadores i ON i.id = c.correo_id
    WHERE p.tipo = 'aviso_de_clase' AND i.valor = 'luis@correo.com'`);
  assert.deepEqual(l, { texto: AVISO_CLASE_DIRECTO, version_texto: 'clase-directo-2026-12-25', recurso_id: 'clase', pasadas: 1 });
  // Otra vez, con el mismo WhatsApp: misma respuesta y ninguna fila nueva.
  assert.deepEqual(await qp(m, { ...datos, email: 'LUIS2@correo.com', clave: undefined }), { ok: true, enListaClase: true });
  assert.equal((await uno(m, "SELECT COUNT(*) AS n FROM lead_permisos WHERE tipo = 'aviso_de_clase'")).n, 2);
  assert.equal((await uno(m, 'SELECT COUNT(*) AS n FROM capturas')).n, 2);
  // Datos incompletos.
  assert.equal((await qp(m, { ...datos, email: 'no' })).ok, false);
});

test('avisos: sin fecha, precio ni presupuesto; guías de la clase vacías hasta que el banco diga cuáles', () => {
  for (const t of [AVISO_CLASE, AVISO_CLASE_DIRECTO]) {
    assert.match(t, /correo o WhatsApp/);
    assert.doesNotMatch(t, /S\/|\d|presupuesto|fecha/i);
  }
  assert.deepEqual(GUIAS_CLASE, []);
});

test('una videollamada pendiente por persona también entre fichas, sin mostrar nada de la otra', async () => {
  const m = mundo();
  const a = await directo(m);
  const b = await directo(m, { email: 'ROSA@correo.com', whatsapp: '912000000' }); // mismo correo, otra ficha
  const c = await directo(m, { email: 'otra@correo.com', whatsapp: '987 111 222' }); // mismo WhatsApp
  const horas = (await vlGet(m, a.enlace)).dias.flatMap((d) => d.horas.map((x) => x.inicio));
  assert.equal((await vl(m, { accion: 'agendar', e: a.enlace, inicio: horas[0] })).ok, true);
  for (const x of [b, c]) {
    const r = await vl(m, { accion: 'agendar', e: x.enlace, inicio: horas[1] });
    assert.deepEqual([r.ok, r.yaAgendada, r.videollamada], [false, true, undefined]);
    assert.ok(!JSON.stringify(r).includes(horas[0]) && !JSON.stringify(r).includes(a.enlace), 'nada de la otra ficha');
  }
  // Si la primera se cancela, la otra ficha ya puede agendar.
  await vl(m, { accion: 'cancelar', e: a.enlace });
  assert.equal((await vl(m, { accion: 'agendar', e: b.enlace, inicio: horas[1] })).ok, true);
  // Otra persona de verdad (otro correo y otro WhatsApp) agenda sin problema.
  // horas[3] y no horas[2]: entre videollamadas va media hora de descanso (28-dic-2026), y horas[2] pega con horas[1].
  const d = await directo(m, { email: 'luis@correo.com', whatsapp: '933444555' });
  assert.equal((await vl(m, { accion: 'agendar', e: d.enlace, inicio: horas[3] })).ok, true);
});

test('la clase se cuenta por personas: la anotada desde otra ficha con el mismo WhatsApp no entra dos veces, y no se le dice', async () => {
  const m = mundo();
  const a = await directo(m);
  const b = await directo(m, { email: 'otra@correo.com' }); // mismo WhatsApp
  const lista = () => uno(m, "SELECT COUNT(*) AS n FROM lead_permisos WHERE tipo = 'aviso_de_clase'");
  await qp(m, { accion: 'anotar_clase', e: a.enlace });
  assert.equal((await qpGet(m, b.enlace)).enListaClase, false, 'lo de la otra ficha no se muestra');
  assert.deepEqual(await qp(m, { accion: 'anotar_clase', e: b.enlace }), { ok: true, enListaClase: true });
  assert.equal((await lista()).n, 1);
  const datos = { accion: 'anotar_clase', nombre: 'Eva', email: 'eva@correo.com', whatsapp: '955666777', codigo: 'PE' };
  await Promise.all([qp(m, datos), qp(m, datos)]);
  assert.equal((await lista()).n, 2, 'dos toques a la vez, una sola vez en la lista');
});

test('dos horarios a la vez de la misma persona: entra uno solo, en la misma captura y entre dos', async () => {
  for (const mismo of [true, false]) {
    const m = mundo();
    const a = await directo(m);
    const b = mismo ? a : await directo(m, { email: 'otra@correo.com' }); // mismo WhatsApp, otro correo
    const horas = (await vlGet(m, a.enlace)).dias.flatMap((d) => d.horas.map((x) => x.inicio));
    const r = await Promise.all([vl(m, { accion: 'agendar', e: a.enlace, inicio: horas[0] }), vl(m, { accion: 'agendar', e: b.enlace, inicio: horas[4] })]);
    assert.equal(r.filter((x) => x.ok).length, 1);
    assert.equal((await uno(m, 'SELECT COUNT(*) AS n FROM videollamadas')).n, 1);
    const no = r.find((x) => !x.ok);
    assert.deepEqual([Boolean(no.videollamada), Boolean(no.yaAgendada), no.ocupado], [mismo, !mismo, undefined]);
  }
});

test('una videollamada que ya pasó no impide agendar otra', async () => {
  const m = mundo();
  const a = await directo(m);
  const inicio = (await vlGet(m, a.enlace)).dias[0].horas[0].inicio;
  await vl(m, { accion: 'agendar', e: a.enlace, inicio });
  m.deps.ahora = () => new Date(Date.parse(inicio) + 24 * 3600000);
  const otra = (await vlGet(m, a.enlace)).dias[0].horas[0].inicio;
  assert.equal((await vl(m, { accion: 'agendar', e: a.enlace, inicio: otra })).ok, true);
});

test('ninguna baja frena la confirmación ni el recordatorio de una videollamada', async () => {
  const { procesarRecordatorios } = await import('../recursos/videollamada.mjs');
  const m = mundo();
  const tipos = [];
  m.env.CORREOS_VIDEOLLAMADA = 'simulado';
  m.deps.simulador = (c) => tipos.push(c.tipo);
  const a = await directo(m);
  await m.deps.db.prepare('UPDATE leads SET baja_recursos_en = ?1, baja_novedades_en = ?1').bind(t0.toISOString()).run();
  const inicio = (await vlGet(m, a.enlace)).dias[0].horas[0].inicio;
  await vl(m, { accion: 'agendar', e: a.enlace, inicio });
  await procesarRecordatorios(m.deps.db, m.env, { ...m.deps, ahora: () => new Date(Date.parse(inicio) - 90 * 60000) });
  assert.deepEqual(tipos, ['confirmacion', 'recordatorio']);
});

test('página previa: dice «videollamada gratuita» y nada sobre pagos durante la llamada', async () => {
  const { CONTENIDO_LLAMADA } = await import('../../src/data/llamada.js');
  assert.match(CONTENIDO_LLAMADA.que, /videollamada gratuita/);
  assert.doesNotMatch(JSON.stringify(CONTENIDO_LLAMADA), /pago|pagar|cobr|sin costo/i);
});

test('sin video de la llamada (VIDEO_LLAMADA) y sin promesas de pago ni de un plan superior en las páginas de la llamada', async () => {
  const { readFileSync } = await import('node:fs');
  const { VIDEO_LLAMADA } = await import('../../src/data/llamada.js');
  assert.equal(VIDEO_LLAMADA, null);
  for (const f of ['src/pages/videollamada/index.astro', 'src/pages/quiero-mi-plan/index.astro']) {
    const visible = readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8').replace(/<!--[\s\S]*?-->|\{\/\*[\s\S]*?\*\/\}|^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(visible, /sin costo|ningún pago|no te pedimos|no se paga|sin pagar|aquí irá el video|se graba el lunes/i, f);
    if (f.includes('videollamada')) assert.match(visible, /videollamada gratuita/i, f); // quiero-mi-plan ya no la anuncia: lleva directo al calendario (27-dic-2026)
    assert.doesNotMatch(visible, /superior|premium|exclusiv|a tu medida|más completo/i, f);
  }
});

// Rutas tras las preguntas: clase, puente a la web o calendario.
test('rutas: clase, puente a la web o calendario, según las respuestas', async () => {
  const { vistaDe } = await import('../../src/data/precalificacion.js');
  const casos = [
    [{ presupuesto: 'menos250', urgencia: 'mirando' }, 'clase'],
    [{ presupuesto: '250a349', urgencia: 'esta_semana' }, 'web'],
    [{ presupuesto: '350a600', urgencia: 'mirando' }, 'web'],
    [{ presupuesto: 'mas600', urgencia: 'mirando' }, 'web'],
    [{ presupuesto: '350a600', urgencia: 'este_mes' }, 'calendario'],
    [{ presupuesto: 'mas600', urgencia: 'mas_adelante' }, 'calendario'],
  ];
  for (const [r, vista] of casos) assert.equal(vistaDe(r), vista, JSON.stringify(r));
  // Pasadas viejas guardadas con camino «whatsapp»: sin presupuesto, vuelve a las preguntas; con él, a su destino.
  assert.equal(vistaDe({ urgencia: 'esta_semana' }, 'whatsapp'), null);
  assert.equal(vistaDe({ presupuesto: '250a349' }, 'whatsapp'), 'web');
  assert.equal(vistaDe({}, 'camino-que-no-existe'), null);
});

test('quiero-mi-plan: sin WhatsApp a media pregunta ni pantallas retiradas; el puente lleva a los planes de la web', async () => {
  const { readFileSync } = await import('node:fs');
  const s = readFileSync(new URL('../../src/pages/quiero-mi-plan/index.astro', import.meta.url), 'utf8');
  assert.doesNotMatch(s, /Prefiero conversarlo por WhatsApp|data-camino="(clinica|planes|mirando|videollamada|whatsapp)"/);
  const i = s.indexOf('data-camino="web"');
  const puente = s.slice(i, s.indexOf('</section>', i));
  // 28-dic-2026: título nuevo, sin «diagnóstico» ni «centro de salud».
  assert.match(puente, /Podemos ayudarte con uno de nuestros planes/);
  assert.doesNotMatch(puente.replace(/<!--[\s\S]*?-->/g, ''), /Listo, ya tenemos|diagn[oó]stic|centro de salud/i);
  assert.match(puente, /href=\{PLANES_WEB\} data-salir="planes">Ver los planes</);
  const { PLANES_WEB } = await import('../../src/data/precalificacion.js');
  // 28-dic-2026: a la página de los planes, la misma que abre «Mira nuestros planes» de la portada (Hero.astro).
  assert.equal(PLANES_WEB, '/reservar/');
  const hero = readFileSync(new URL('../../src/components/Hero.astro', import.meta.url), 'utf8');
  assert.match(hero, /href="\/reservar\/"/);
});

test('GET sin enlace válido: conEnlace falso (la página lleva a la portada)', async () => {
  const m = mundo();
  assert.equal((await qpGet(m, '')).conEnlace, false);
  assert.equal((await qpGet(m, 'enlace-que-no-existe-123')).conEnlace, false);
});

test('salir por «planes» (puente) queda anotado en la pasada', async () => {
  const m = mundo();
  const { clave } = await qp(m, { accion: 'empezar' });
  await qp(m, { accion: 'responder', clave, pregunta: 'presupuesto', valor: '250a349' });
  assert.equal((await qp(m, { accion: 'salir', clave, por: 'planes' })).ok, true);
  const f = await uno(m, 'SELECT salio_por, camino FROM recurso_precalificacion');
  assert.deepEqual([f.salio_por, f.camino], ['planes', 'clinica']);
});

// ─── Recorrido (25-dic-2026) ───
test('«ya hay una videollamada»: el enlace para cambiarla o cancelarla va solo al correo de la otra ficha', async () => {
  const enviados = [];
  const m = mundo();
  m.env = { CORREOS_VIDEOLLAMADA: 'simulado' };
  m.deps.simulador = (c) => enviados.push(c);
  const a = await directo(m);
  const b = await directo(m, { email: 'otra@correo.com', whatsapp: '987 111 222' }); // mismo WhatsApp, otro correo
  const horas = (await vlGet(m, a.enlace)).dias.flatMap((d) => d.horas.map((x) => x.inicio));
  await vl(m, { accion: 'agendar', e: a.enlace, inicio: horas[0] });
  enviados.length = 0;
  const no = await vl(m, { accion: 'agendar', e: b.enlace, inicio: horas[1] });
  assert.match(no.error, /cambiarla o cancelarla/);
  const r = await vl(m, { accion: 'reenviar_llamada', e: b.enlace });
  assert.equal(r.ok, true);
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].para, 'rosa@correo.com', 'al correo de la ficha que tiene la videollamada, no al de quien pide');
  assert.ok(enviados[0].html.includes(a.enlace), 'con el enlace que la gestiona');
  assert.ok(!JSON.stringify(r).includes(a.enlace) && !JSON.stringify(r).includes(horas[0]), 'la respuesta no muestra nada de la otra ficha');
  // Sin videollamada en otra ficha: la misma respuesta y ningún correo.
  enviados.length = 0;
  const c = await directo(m, { email: 'luis@correo.com', whatsapp: '933444555' });
  assert.deepEqual(await vl(m, { accion: 'reenviar_llamada', e: c.enlace }), r);
  assert.equal(enviados.length, 0);
});

test('resultado del plan: macros, peso corregido y textos que pidió quitar', async () => {
  const { readFileSync } = await import('node:fs');
  const { gramos, pesoCorregido, calcular } = await import('../../src/data/plan-dos-dias.js');
  assert.equal(gramos(76.2), '76 g');
  // Las calorías de cada día son la suma de sus platos (los macros por plato no viajan a la web).
  const { default: banco } = await import('../../src/data/menus-dos-dias.js');
  for (const d of banco.dias) assert.equal(d.comidas.reduce((s, c) => s + c.k, 0), d.kcal, d.id);
  assert.equal(Math.round(pesoCorregido(75, 163) * 10) / 10, 66.4);
  assert.equal(calcular({ sexo: 'mujer', peso: 75, talla: 163, nacimiento: '1991-05-12', actividad: 'sentado' }, new Date('2026-12-25')).pesoAjustado, 66.4);
  const mis = readFileSync(new URL('../../src/pages/mis-2-dias/index.astro', import.meta.url), 'utf8');
  assert.match(mis, /data-macros="casa"/);
  assert.match(mis, /data-macros="calle"/);
  assert.doesNotMatch(mis, /data-proteina|Es general|ejemplo general/);
  // La aclaración va en la calculadora y en el correo del plan; al final del plan ya no.
  assert.doesNotMatch(mis.replace(/<!--[\s\S]*?-->/g, ''), /embarazada/);
  assert.match(readFileSync(new URL('../../src/pages/mis-2-dias/index.astro', import.meta.url), 'utf8'), /data-macros/);
  const calc = readFileSync(new URL('../../src/pages/plan-2-dias/index.astro', import.meta.url), 'utf8');
  assert.match(calc, /embarazada/);
  const js = readFileSync(new URL('../../src/scripts/mis-dos-dias.js', import.meta.url), 'utf8');
  assert.match(js, /'Para preparar en casa'/);
  assert.match(js, /'Para cuando comes fuera'/);
  assert.doesNotMatch(js, /lo de tu mercado/);
  assert.doesNotMatch(calc, /ejemplo general/);
  assert.match(calc.replace(/<[^>]+>/g, ''), /Dos días de comida, hechos a tu medida/); // 26-dic-2026: «dos» en letras
  assert.match(calc, /7 ejemplos de planes/);
});

test('recorrido: «Continuar» en cada pregunta y la agenda con «Confirmar mi llamada»', async () => {
  const { readFileSync } = await import('node:fs');
  const qpPag = readFileSync(new URL('../../src/pages/quiero-mi-plan/index.astro', import.meta.url), 'utf8');
  assert.match(qpPag, /type="submit">Continuar<\/button>/);
  const vlPag = readFileSync(new URL('../../src/pages/videollamada/index.astro', import.meta.url), 'utf8');
  assert.match(vlPag, /Confirmar mi llamada/);
  assert.match(vlPag, /Agenda tu llamada de diagnóstico<\/h1>\s*<p class="vl-quien-t">30 minutos con Alejandro, gratis/);
});

test('lo de revisión no se ve en producción: pastilla «Prueba» y marcas (IA) solo en modo prueba', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../../src/styles/plan-dos-dias.css', import.meta.url), 'utf8');
  // «display: table» de la pastilla pisaba el atributo hidden (25-dic-2026).
  assert.match(css, /\.pd-prueba\[hidden\] \{ display: none; \}/);
  assert.match(css, /html:not\(\.ver-revision\) :is\(\.pd-ia, \.pd-ia-chip\) \{ display: none !important; \}/);
  for (const f of ['plan-dos-dias.js', 'quiero-mi-plan.js', 'videollamada.js']) {
    const js = readFileSync(new URL(`../../src/scripts/${f}`, import.meta.url), 'utf8');
    assert.match(js, /\.prueba && !document\.documentElement\.classList\.contains\('como-lead'\)\) document\.documentElement\.classList\.add\('ver-revision'\)/, f);
  }
  // ?como=lead (26-dic-2026): fuera de ajlnutricion.com oculta las marcas, como las vería un lead; en producción no hace nada.
  const layout = readFileSync(new URL('../../src/layouts/Layout.astro', import.meta.url), 'utf8');
  assert.match(layout, /if\(!\/\(\^\|\\\.\)ajlnutricion\\\.com\$\/\.test\(h\)\)/);
  assert.match(layout, /html\.como-lead :is\(\.pd-prueba, \.gu-prueba, \.pd-ia, \.pd-ia-chip, \.priv \.ia\)/);
  const vl = readFileSync(new URL('../../src/pages/videollamada/index.astro', import.meta.url), 'utf8');
  assert.match(vl, /\/equipo\/alejandro-gosu\.jpg/);
});

test('cuadre (26-dic-2026): cada día muestra sus kcal reales junto a sus macros, y macros × 4/4/9 dan esas kcal', async () => {
  const { readFileSync } = await import('node:fs');
  const { default: menus } = await import('../../src/data/menus-dos-dias.js');
  for (const d of menus.dias) {
    assert.ok(Math.abs(4 * d.cho + 4 * d.pro + 9 * d.gra - d.kcal) <= 3, `${d.id}: ${4 * d.cho + 4 * d.pro + 9 * d.gra} contra ${d.kcal}`);
    assert.equal(d.comidas.reduce((s, c) => s + c.k, 0), d.kcal, d.id);
  }
  const pag = readFileSync(new URL('../../src/pages/mis-2-dias/index.astro', import.meta.url), 'utf8');
  assert.match(pag, /data-kcal-dia="casa"/);
  assert.match(pag, /data-kcal-dia="calle"/);
  assert.doesNotMatch(pag, /Alrededor de/);
});

// 27-dic-2026: quien agendó por el camino directo (enlace propio, sin plan) también recibe el recordatorio, con su enlace
// para cambiar o cancelar. Antes la consulta solo buscaba el enlace del plan y a esa persona no le salía.
test('recordatorio también para quien agendó con su propio enlace, con botones a su enlace', async () => {
  const { procesarRecordatorios } = await import('../recursos/videollamada.mjs');
  const m = mundo();
  m.env.CORREOS_VIDEOLLAMADA = 'simulado';
  const simulados = [];
  m.deps.simulador = (c) => simulados.push(c);
  const d = await directo(m);
  const inicio = (await vlGet(m, d.enlace)).dias[0].horas[0].inicio;
  assert.equal((await vl(m, { accion: 'agendar', e: d.enlace, inicio })).ok, true);
  simulados.length = 0;
  const antes = { ...m.deps, ahora: () => new Date(Date.parse(inicio) - 90 * 60000) };
  assert.equal((await procesarRecordatorios(m.deps.db, m.env, antes)).recordatorios, 1);
  assert.equal(simulados[0].tipo, 'recordatorio');
  assert.match(simulados[0].html, new RegExp(`/videollamada/\\?e=${d.enlace}`));
});
