import { soloViendo } from '../../src/data/precalificacion.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { handleQuieroMiPlan } from './quiero-mi-plan.mjs';
import { handlePlanDosDias } from './plan-dos-dias.mjs';
import { caminoDe, siguientePregunta, mensajeWhatsapp, PRECIO, PRECIO_3M, PREGUNTAS, MOTIVO_WHATSAPP, MARCA_WHATSAPP } from '../../src/data/precalificacion.js';

const t0 = new Date('2026-12-25T15:00:00Z');
const BASE = 'https://www.ajlnutricion.com/api/quiero-mi-plan';
const deps = () => ({ db: d1DePrueba(), ahora: () => t0 });
const post = (url, c) => new Request(url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(c) });
const h = async (d, c) => (await handleQuieroMiPlan(post(BASE, c), {}, d)).json();
const fila = (d) => d.db.prepare('SELECT * FROM recurso_precalificacion').first();

async function conPlan(d) {
  const p2 = async (c) => (await handlePlanDosDias(post('https://www.ajlnutricion.com/api/plan-2-dias', c), {}, d)).json();
  const base = { visita: 'v1234567', o: 'ig-story-plan-261224' };
  const { clave } = await p2({ accion: 'paso', ...base, paso: 'email', nombre: 'Ana María', consentimiento: true, valor: 'ana@correo.com' });
  await p2({ accion: 'paso', ...base, clave, paso: 'whatsapp', valor: '987654321', codigo: 'PE' });
  await p2({ accion: 'paso', ...base, clave, paso: 'reto', valor: 'calle' });
  const r = await p2({ accion: 'calcular', clave, sexo: 'mujer', peso: '75', talla: '160', nacimiento: '1991-05-10', actividad: 'sentado' });
  return r.enlace;
}

test('caminos: los cuatro tramos y los bordes propuestos (350 y 600 en el tramo de planes)', () => {
  assert.equal(caminoDe('menos250'), 'clase');
  assert.equal(caminoDe('250a349'), 'clinica');
  assert.equal(caminoDe('350a600'), 'planes');
  assert.equal(caminoDe('mas600'), 'videollamada');
  assert.equal(caminoDe('otro'), null);
  assert.deepEqual(PRECIO, { acompanamiento: 320, constancia: 440, transformacion: 600 });
});

test('orden: «cómo te fue» solo si ya lo intentó (cualquiera de los cuatro «sí»)', () => {
  assert.equal(siguientePregunta({}), 'intento');
  assert.equal(siguientePregunta({ intento: 'no' }), 'urgencia');
  for (const si of ['por_mi_cuenta', 'nutricionista', 'entrenador', 'medico']) assert.equal(siguientePregunta({ intento: si }), 'como_le_fue');
  assert.equal(siguientePregunta({ intento: 'nutricionista', como_le_fue: 'recupere', urgencia: 'este_mes' }), 'presupuesto');
  assert.equal(siguientePregunta({ intento: 'no', urgencia: 'este_mes', presupuesto: 'mas600' }), null);
});

test('recorrido con enlace: liga a la persona, guarda cada respuesta y llega al camino', async () => {
  const d = deps();
  const enlace = await conPlan(d);
  const g = await (await handleQuieroMiPlan(new Request(`${BASE}?e=${enlace}`), {}, d)).json();
  assert.equal(g.nombre, 'Ana');
  const { clave, siguiente } = await h(d, { accion: 'empezar', e: enlace, desde: 'mis-2-dias', o: 'ig-story-plan-261224' });
  assert.equal(siguiente, 'intento');
  assert.equal((await h(d, { accion: 'responder', clave, pregunta: 'intento', valor: 'por_mi_cuenta' })).siguiente, 'como_le_fue');
  await h(d, { accion: 'responder', clave, pregunta: 'como_le_fue', valor: 'recupere' });
  let f = await fila(d);
  assert.equal(f.ultima_pregunta, 'como_le_fue');
  assert.equal(f.camino, null);
  await h(d, { accion: 'responder', clave, pregunta: 'urgencia', valor: 'este_mes' });
  const r = await h(d, { accion: 'responder', clave, pregunta: 'presupuesto', valor: '350a600' });
  assert.equal(r.camino, 'planes');
  await h(d, { accion: 'salir', clave, por: 'camino' });
  f = await fila(d);
  assert.equal(f.captura_id, (await d.db.prepare('SELECT captura_id FROM recurso_plan_dos_dias WHERE enlace = ?1').bind(enlace).first()).captura_id);
  assert.equal(f.desde, 'mis-2-dias');
  assert.equal(f.origen, 'ig-story-plan-261224');
  assert.deepEqual([f.intento, f.como_le_fue, f.urgencia, f.presupuesto, f.camino, f.salio_por], ['por_mi_cuenta', 'recupere', 'este_mes', '350a600', 'planes', 'camino']);
  assert.ok(f.termino_en);
  // 28-dic-2026: en el calendario toca «Prefiero ver los planes y sus precios»: queda anotado aparte, sin cambiar su camino.
  await h(d, { accion: 'salir', clave, por: 'planes_calendario' });
  f = await fila(d);
  assert.deepEqual([f.camino, f.salio_por], ['planes', 'planes_calendario']);
});

test('camino «videollamada»: el toque de «Prefiero ver los planes…» se anota sin cambiar su camino', async () => {
  const d = deps();
  const { clave } = await h(d, { accion: 'empezar', desde: 'directo' });
  await h(d, { accion: 'responder', clave, pregunta: 'intento', valor: 'no' });
  await h(d, { accion: 'responder', clave, pregunta: 'urgencia', valor: 'este_mes' });
  const r = await h(d, { accion: 'responder', clave, pregunta: 'presupuesto', valor: 'mas600' });
  assert.equal(r.camino, 'videollamada');
  await h(d, { accion: 'salir', clave, por: 'planes_calendario' });
  const f = await fila(d);
  assert.deepEqual([f.camino, f.salio_por], ['videollamada', 'planes_calendario']);
});

test('se va a WhatsApp en la urgencia: queda dónde se fue y el camino «whatsapp»', async () => {
  const d = deps();
  const { clave } = await h(d, { accion: 'empezar' });
  await h(d, { accion: 'responder', clave, pregunta: 'intento', valor: 'no' });
  const s = await h(d, { accion: 'salir', clave, por: 'whatsapp' });
  assert.equal(s.camino, 'whatsapp');
  const f = await fila(d);
  assert.deepEqual([f.captura_id, f.ultima_pregunta, f.camino, f.salio_por], [null, 'intento', 'whatsapp', 'whatsapp']);
});

test('cambiar «ya lo intenté» a «no» borra «cómo te fue»; opciones y claves inválidas se rechazan', async () => {
  const d = deps();
  const { clave } = await h(d, { accion: 'empezar', e: 'no-existe-este-enlace' });
  await h(d, { accion: 'responder', clave, pregunta: 'intento', valor: 'por_mi_cuenta' });
  await h(d, { accion: 'responder', clave, pregunta: 'como_le_fue', valor: 'mantengo' });
  await h(d, { accion: 'responder', clave, pregunta: 'intento', valor: 'no' });
  const f = await fila(d);
  assert.equal(f.como_le_fue, null);
  assert.equal(f.captura_id, null);
  assert.equal((await h(d, { accion: 'responder', clave, pregunta: 'presupuesto', valor: '9999' })).ok, false);
  assert.equal((await h(d, { accion: 'responder', clave, pregunta: 'email', valor: 'x' })).ok, false);
  assert.equal((await h(d, { accion: 'responder', clave: 'z'.repeat(32), pregunta: 'intento', valor: 'por_mi_cuenta' })).reiniciar, true);
});

test('mensaje de WhatsApp: primera persona, con edad, como en el ejemplo', () => {
  const m = mensajeWhatsapp({ intento: 'nutricionista', como_le_fue: 'recupere', urgencia: 'este_mes', presupuesto: '350a600' },
    { nombre: 'Ana', edad: 34, camino: 'videollamada' });
  assert.equal(m, 'Hola, soy Ana, tengo 34 años. Quiero bajar de peso. Vengo de mi plan de 2 días. '
    + 'Ya lo intenté con nutricionista: bajé, pero volví a subir. Quiero empezar este mes y puedo invertir de S/350 a S/600 al mes. '
    + 'Quiero agendar una videollamada.');
  assert.equal(mensajeWhatsapp({}, { camino: 'clase' }),
    'Hola. Quiero bajar de peso. Vengo de mi plan de 2 días. Quiero que me avisen cuando abran la clase.');
});

test('mensaje de WhatsApp: todas las combinaciones salen bien escritas', () => {
  const ops = (id) => [undefined, ...PREGUNTAS.find((p) => p.id === id).opciones.map((o) => o.id)];
  const quienes = [{ nombre: 'Ana', edad: 34 }, { nombre: 'Ana', edad: null }, { nombre: '', edad: null }];
  let n = 0;
  for (const intento of ops('intento')) for (const como of ops('como_le_fue')) for (const urgencia of ops('urgencia'))
    for (const presupuesto of ops('presupuesto')) for (const camino of [...Object.keys(MOTIVO_WHATSAPP), '']) for (const q of quienes) {
      const r = Object.fromEntries(Object.entries({ intento, como_le_fue: como, urgencia, presupuesto }).filter(([, v]) => v));
      const m = mensajeWhatsapp(r, { ...q, camino });
      n++;
      assert.doesNotMatch(m, /[¿?]|undefined|null|NaN|\s{2}|\s[.,:]|::|\.\.|,\./, m);
      assert.match(m, /^Hola[,.]/);
      assert.ok(m.includes(MARCA_WHATSAPP), m);
      assert.match(m, /\.$/);
      if (q.edad) assert.match(m, /tengo 34 años/);
      if (!q.nombre) assert.doesNotMatch(m, /soy/);
      if (camino === 'videollamada' || camino === 'planes' || camino === 'sin_horario') assert.match(m, /videollamada/);
      if (camino === 'clase') assert.match(m, /la clase/);
      if (r.intento === 'no') assert.doesNotMatch(m, /Ya lo intenté/);
    }
  assert.ok(n > 1000);
});

test('lista de la clase: un toque la anota una sola vez; sin enlace no', async () => {
  const d = deps();
  const e = await conPlan(d);
  const { clave } = await h(d, { accion: 'empezar', e });
  assert.equal((await h(d, { accion: 'anotar_clase', e, clave })).ok, true);
  assert.equal((await h(d, { accion: 'anotar_clase', e, clave })).ok, true);
  const filas = (await d.db.prepare("SELECT * FROM lead_permisos WHERE tipo = 'aviso_de_clase'").all()).results;
  assert.equal(filas.length, 1);
  assert.deepEqual([filas[0].captura_id, filas[0].recurso_id, filas[0].version_texto], [1, 'clase', 'clase-2026-12-25']);
  const g = await (await handleQuieroMiPlan(new Request(`${BASE}?e=${e}`), {}, d)).json();
  assert.equal(g.enListaClase, true);
  assert.equal(g.edad, 35);
  assert.equal((await h(d, { accion: 'anotar_clase', e: 'no-existe-este-enlace' })).ok, false);
});

test('camino «planes»: cuota de 3 meses leída de plans.js', () => {
  assert.deepEqual(PRECIO_3M, { acompanamiento: { cuota: 270, total: 'S/810' }, constancia: { cuota: 360, total: 'S/1.080' }, transformacion: { cuota: 510, total: 'S/1.530' } });
});

test('ninguna pregunta ni opción promete fechas de resultados', async () => {
  const { PREGUNTAS } = await import('../../src/data/precalificacion.js');
  const textos = PREGUNTAS.flatMap((p) => [p.texto, p.ayuda || '', ...p.opciones.map((o) => o.texto)]).join(' | ');
  assert.doesNotMatch(textos, /ver resultados|fecha|boda|viaje|\d+ meses/i);
});

test('solo está viendo: sin botón de videollamada en los dos caminos que la tendrían; lo demás no cambia', () => {
  for (const camino of ['planes', 'videollamada']) {
    assert.equal(soloViendo({ urgencia: 'mirando' }, camino), true);
    for (const urgencia of ['esta_semana', 'este_mes', 'mas_adelante']) assert.equal(soloViendo({ urgencia }, camino), false);
  }
  for (const camino of ['clase', 'clinica', 'whatsapp']) assert.equal(soloViendo({ urgencia: 'mirando' }, camino), false);
});

// 26-dic-2026: siempre una bolita por pregunta; si una respuesta salta preguntas, el avance salta y las saltadas quedan
// recorridas como «no aplica». Depende de la lista de preguntas, no del caso.
test('bolitas de «Quiero mi plan»: siempre cuatro; lo saltado queda recorrido como «no aplica»', async () => {
  const { avanceDe, PREGUNTAS, preguntasPara } = await import('../../src/data/precalificacion.js');
  assert.deepEqual(PREGUNTAS.map((p) => p.id), ['intento', 'como_le_fue', 'urgencia', 'presupuesto']);
  // Hoy solo «¿Cómo te fue?» se puede saltar, y solo con «No, esta es la primera vez».
  for (const p of PREGUNTAS[0].opciones) {
    const saltadas = PREGUNTAS.filter((q) => !preguntasPara({ intento: p.id }).includes(q)).map((q) => q.id);
    assert.deepEqual(saltadas, p.id === 'no' ? ['como_le_fue'] : [], p.id);
  }
  const ver = (r, visible, camino) => avanceDe(r, visible, camino).pasos.map((x) => `${x.numero}${x.on ? '+' : '-'}${x.estado ? `(${x.estado})` : ''}`).join(' ');
  assert.equal(ver({}, 'intento'), '1+ 2- 3- 4-');
  assert.equal(ver({ intento: 'no' }, 'intento'), '1+ 2- 3- 4-', 'marcar «No» no quita ni renumera');
  assert.equal(ver({ intento: 'no' }, 'urgencia'), '1+(respondida) 2+(no aplica) 3+ 4-');
  assert.equal(avanceDe({ intento: 'no' }, 'urgencia').hecho, 2 / 3);
  assert.equal(ver({ intento: 'por_mi_cuenta' }, 'como_le_fue'), '1+(respondida) 2+ 3- 4-');
  assert.equal(ver({ intento: 'no', urgencia: 'este_mes' }, 'presupuesto'), '1+(respondida) 2+(no aplica) 3+(respondida) 4+');
  assert.equal(ver({ intento: 'no', urgencia: 'mirando', presupuesto: 'menos250' }, null, true), '1+(respondida) 2+(no aplica) 3+(respondida) 4+(respondida)');
  assert.equal(avanceDe({}, 'intento').n, 4);
});
