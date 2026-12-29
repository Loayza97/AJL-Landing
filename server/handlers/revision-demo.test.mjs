// Revisión del demo del funnel (28-dic-2026), comprobada en las fuentes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { monthlyPlans } from '../../src/data/plans.js';
import { preciosAlMes } from '../../src/data/duraciones.js';
import { FILAS, llave } from '../demo/vistas.mjs';

const leer = (r) => readFileSync(new URL(`../../${r}`, import.meta.url), 'utf8');
const sinComentarios = (s) => s.replace(/<!--[\s\S]*?-->/g, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '');

test('F31: precios en tarjeta propia, entre el video y los testimonios, con el precio al mes de 6 meses de la web', () => {
  const s = leer('src/pages/videollamada/index.astro');
  const agendada = s.slice(s.indexOf('data-estado="agendada"'), s.indexOf('data-estado="cancelada"'));
  const video = agendada.indexOf('data-video-como');
  const precios = agendada.indexOf('data-precios');
  const testi = agendada.indexOf('vl-testimonios');
  assert.ok(video > 0 && precios > video && testi > precios, 'video → precios → testimonios');
  assert.match(s, /preciosAlMes\(p\.id\)\[MESES_WEB\]/);
  assert.match(s, /const MESES_WEB = 6;/);
  assert.doesNotMatch(sinComentarios(agendada), /Una sola sesión|plans\)\.filter/);
  assert.match(agendada, /Mientras tanto mira cómo funcionan nuestros asesoramientos/);
  // Las cifras existen para los tres planes al mes.
  for (const p of monthlyPlans) assert.ok(Number(preciosAlMes(p.id)[6]) > 0, p.id);
  // La pregunta de cancelar va arriba de todo y lo demás se oculta mientras.
  assert.ok(agendada.indexOf('data-seguro') < agendada.indexOf('pd-listo'));
  assert.match(leer('src/styles/plan-dos-dias.css'), /\.vl-cancelando > :not\(\[data-seguro\]\)/);
});

test('F32, F27 y F14: cambiar tiene su título; «Toca un día» solo para lector; «← Volver» a las preguntas', () => {
  const s = leer('src/pages/videollamada/index.astro');
  assert.match(s, /Cambia tu videollamada/);
  assert.match(s, /<p class="sr-only">Toca un día para ver sus horas\.<\/p>/);
  assert.match(s, /data-volver-preguntas hidden>← Volver</);
  const js = leer('src/scripts/videollamada.js');
  assert.match(js, /volver\.hidden = cambio \|\| p\.enlace !== enlace \|\| !p\.r\?\.presupuesto/);
});

test('F36: después de responder siempre muestra una pregunta o un camino (nunca la pantalla en blanco)', () => {
  const js = leer('src/scripts/quiero-mi-plan.js');
  assert.doesNotMatch(js, /mostrarPregunta\(d\.siguiente \|\| siguientePregunta\(estado\.r\)\)/);
  assert.match(js, /const despues = lista\[lista\.indexOf\(pregunta\) \+ 1\]/);
});

test('F4, F16 y F80: sin el texto bajo el correo; tarjetas de pacientes; puente nuevo', () => {
  assert.doesNotMatch(sinComentarios(leer('src/pages/plan-2-dias/index.astro')), /AVISO_CORREOS/);
  const qp = leer('src/pages/quiero-mi-plan/index.astro');
  assert.match(qp, /Mira los planes que siguieron algunos de nuestros pacientes/);
  assert.match(qp, /const A_LA_VISTA = 3;/);
  assert.match(qp, /data-ver-mas>Ver más</);
});

test('checklist: las filas que cambiaron llevan su nota y las salidas a planes llegan a /reservar/', () => {
  const cambiadas = FILAS.filter((f) => f.cambio).map(llave);
  for (const k of ['F4', 'F7', 'F9', 'F16', 'F80', 'F81', 'F27', 'F14-volver-del-calendario', 'F29', 'F30', 'F31', 'F32', 'F32-correo', 'F33-correo', 'F36-volver-y-repetir', 'F73', 'F74', 'F78', 'F79', 'F82'])
    assert.ok(cambiadas.includes(k), k);
  assert.ok(!FILAS.some((f) => JSON.stringify(f).includes('section-packages')), 'ninguna fila parte ni llega a la portada');
  // Llaves únicas.
  assert.equal(new Set(FILAS.map(llave)).size, FILAS.length);
});

test('«Prefiero ver los planes…» en el calendario: botón con borde, en los dos caminos que llegan a él', async () => {
  const { PLANES_EN_CALENDARIO, PLANES_WEB } = await import('../../src/data/precalificacion.js');
  assert.deepEqual(PLANES_EN_CALENDARIO, ['planes', 'videollamada']);
  assert.equal(PLANES_WEB, '/reservar/');
  const s = leer('src/pages/videollamada/index.astro');
  assert.match(s, /class="vl-boton vl-boton--suave vl-ver-planes" href=\{PLANES_WEB\} data-ver-planes hidden>Prefiero ver los planes y sus precios</);
  assert.match(leer('src/scripts/videollamada.js'), /por: 'planes_calendario'/);
});
