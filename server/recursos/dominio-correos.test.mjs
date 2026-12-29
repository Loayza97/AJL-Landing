// Dominio de los enlaces de los correos (26-dic-2026). En la vista previa recurso-prueba-2, «Ver mis 2 días»
// enlazaba a reservas-pago (PUBLIC_SITE_URL de todas las vistas previas) y daba 404. Regla: cada correo enlaza al
// dominio de la página que lo generó si es una vista previa, y al oficial en cualquier otro caso.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { handlePlanDosDias } from '../handlers/plan-dos-dias.mjs';
import { handleVideollamada } from '../handlers/videollamada.mjs';
import { handleRecursosTareas } from '../handlers/recursos-tareas.mjs';
import { sitioDeCorreo, SITIO } from './correos.mjs';

const post = (url, c, h = {}) => new Request(url, { method: 'POST', headers: { 'Content-Type': 'text/plain', ...h }, body: JSON.stringify(c) });
const NUESTROS = /(^|\.)ajlnutricion\.com$|\.pages\.dev$/;

// Todos los enlaces e imágenes de un correo que apuntan a un sitio nuestro, más su enlace de baja en la cabecera.
function enlacesPropios(c) {
  const urls = [...(c.html || '').matchAll(/(?:href|src)="(https?:\/\/[^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  const baja = c.headers?.['List-Unsubscribe']?.match(/<([^>]+)>/)?.[1];
  if (baja) urls.push(baja);
  return urls.filter((u) => NUESTROS.test(new URL(u).hostname));
}

export async function recorrer(origen, modo = 'simulado') {
  let ahora = new Date('2026-12-24T15:00:00Z');
  const correos = [];
  const env = { CORREOS_RECURSOS: modo, CORREOS_VIDEOLLAMADA: modo, AVISO_VIDEOLLAMADA_PARA: 'equipo@prueba.com',
    RESUMEN_TOKEN: 'tk', PUBLIC_SITE_URL: 'https://reservas-pago.ajl-landing.pages.dev' };
  const deps = { db: d1DePrueba(), ahora: () => ahora, simulador: (c) => correos.push(c), pausaMs: 0,
    sendEmail: async (c) => { correos.push({ tipo: 'equipo', ...c }); return true; } };
  const p2 = async (c) => (await handlePlanDosDias(post(`${origen}/api/plan-2-dias`, c), env, deps)).json();
  const vl = async (c) => (await handleVideollamada(post(`${origen}/api/videollamada`, c), env, deps)).json();
  const tarea = (t) => handleRecursosTareas(post(`${origen}/api/recursos/tareas`, { tarea: t }, { Authorization: 'Bearer tk' }), env, deps);

  const base = { visita: 'v1234567', o: 'ig-story-plan-261224' };
  const { clave } = await p2({ accion: 'paso', ...base, paso: 'email', nombre: 'Ana', consentimiento: true, valor: 'ana@correo.com' });
  await p2({ accion: 'paso', ...base, clave, paso: 'whatsapp', valor: '987654321', codigo: 'PE' });
  await p2({ accion: 'paso', ...base, clave, paso: 'reto', valor: 'calle' });
  const { enlace } = await p2({ accion: 'calcular', clave, sexo: 'mujer', peso: '75', talla: '160', nacimiento: '1991-05-10', actividad: 'sentado' });
  await p2({ accion: 'reenviar', email: 'ana@correo.com' });
  const horas = (await (await handleVideollamada(new Request(`${origen}/api/videollamada?e=${enlace}`), env, deps)).json()).dias;
  await vl({ accion: 'agendar', e: enlace, inicio: horas[0].horas[0].inicio });
  await vl({ accion: 'cambiar', e: enlace, inicio: horas[0].horas[1].inicio });
  ahora = new Date(new Date(horas[0].horas[1].inicio).getTime() - 60 * 60000);   // 1 h antes: toca el recordatorio
  await tarea('videollamadas');
  await vl({ accion: 'cancelar', e: enlace });
  for (let d = 1; d <= 8; d++) { ahora = new Date(Date.parse('2026-12-24T15:00:00Z') + d * 86400000); await tarea('correos'); }
  return correos;
}

for (const [nombre, origen, esperado] of [
  ['vista previa: cada enlace va a esa misma vista previa', 'https://recurso-prueba-2.ajl-landing.pages.dev', 'https://recurso-prueba-2.ajl-landing.pages.dev'],
  ['producción: cada enlace va al dominio oficial', 'https://www.ajlnutricion.com', 'https://www.ajlnutricion.com'],
]) {
  test(`dominio de los correos, ${nombre}`, async () => {
    const correos = await recorrer(origen);
    const tipos = new Set(correos.map((c) => c.tipo || `n${c.n}`));
    for (const t of ['confirmacion', 'cambio', 'recordatorio', 'cancelacion', 'equipo', 'reenvio']) assert.ok(tipos.has(t), `falta el correo ${t}: ${[...tipos]}`);
    assert.ok(correos.filter((c) => c.tipo === 'plan-2-dias' || Number.isInteger(c.n)).length >= 8, `correos del plan: ${[...tipos]}`);
    for (const c of correos) {
      const propios = enlacesPropios(c);
      assert.ok(propios.length > 0, `${c.tipo || c.n}: sin enlaces`);
      for (const u of propios) assert.equal(new URL(u).origin, esperado, `${c.tipo || c.n}: ${u}`);
    }
  });
}

// Las dos bases numeran desde 1 y comparten la cuenta de Resend: con la misma clave, Resend callaría el segundo correo.
test('claves de Resend: las de la vista previa y las de producción nunca coinciden', async () => {
  const claves = async (origen) => (await recorrer(origen, 'encendido')).map((c) => c.idempotencyKey).filter(Boolean);
  const prod = await claves('https://www.ajlnutricion.com');
  const previa = await claves('https://recurso-prueba-2.ajl-landing.pages.dev');
  assert.ok(prod.length >= 14, `con clave: ${prod.length}`); // 0 a 7, los 4 de la videollamada y los avisos internos
  assert.equal(previa.length, prod.length);
  assert.deepEqual(prod.filter((k) => previa.includes(k)), []);
  assert.ok([...prod, ...previa].every((k) => k.length <= 256), 'el máximo de Resend');
});

test('sitioDeCorreo: solo una vista previa de ajl-landing usa su propio dominio', () => {
  const r = (u) => sitioDeCorreo(new Request(u));
  assert.equal(r('https://recurso-prueba-2.ajl-landing.pages.dev/api/x'), 'https://recurso-prueba-2.ajl-landing.pages.dev');
  assert.equal(r('https://www.ajlnutricion.com/api/x'), SITIO);
  assert.equal(r('https://ajlnutricion.com/api/x'), SITIO);
  assert.equal(r('https://ajl-landing.pages.dev/api/x'), SITIO);
  assert.equal(r('https://otra.pages.dev/api/x'), SITIO);
  assert.equal(r('https://x.ajl-landing.pages.dev.ataque.com/api/x'), SITIO);
  assert.equal(r('http://127.0.0.1:8792/api/x'), SITIO);
  assert.equal(sitioDeCorreo(null), SITIO);
  assert.equal(SITIO, 'https://www.ajlnutricion.com');
});
