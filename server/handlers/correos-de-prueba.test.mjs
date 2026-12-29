import { test } from 'node:test';
import assert from 'node:assert/strict';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { handleCorreosDePrueba, MEET_EJEMPLO } from './correos-de-prueba.mjs';
import { escribirContacto } from '../recursos/leads.mjs';
import { abrirSerie } from '../recursos/correos.mjs';

// Una persona ya registrada: su captura, su correo y su WhatsApp. Devuelve el número de su ficha.
async function registrada(db, nombre, correo) {
  const { id } = await db.prepare(`INSERT INTO capturas (recurso_id, clave, enlace_gestion, estado, paso, nombre, prueba, creado_en, actualizado_en)
    VALUES ('plan-2-dias', ?1, 'gestion-de-prueba-123', 'completa', 'listo', ?2, 1, '2026-12-26', '2026-12-26') RETURNING id`).bind(correo, nombre).first();
  const lead = await escribirContacto(db, id, 'correo', correo, '2026-12-26');
  await escribirContacto(db, id, 'whatsapp', '+51911111111', '2026-12-26');
  return { id, lead };
}

const PREVIA = 'https://recurso-prueba-2.ajl-landing.pages.dev/api/recursos/correos-de-prueba';
const post = (url, c) => new Request(url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(c) });

test('juego de correos de prueba: 15 correos, nada sale al prepararlo y al enviarlo va a una sola dirección', async () => {
  const enviados = [];
  const db = d1DePrueba();
  const deps = { db, ahora: () => new Date('2026-12-26T18:00:00Z'), sendEmail: async (c) => { enviados.push(c); return true; } };
  const env = { CORREOS_DE_PRUEBA_TOKEN: 'secreto', CORREOS_RECURSOS: 'encendido', CORREOS_VIDEOLLAMADA: 'encendido', AVISO_VIDEOLLAMADA_PARA: 'equipo@ajl.com' };
  // Sin token, o en producción: no existe.
  assert.equal((await handleCorreosDePrueba(post(PREVIA, { accion: 'preparar' }), env, deps)).status, 401);
  assert.equal((await handleCorreosDePrueba(post('https://www.ajlnutricion.com/api/recursos/correos-de-prueba', { token: 'secreto', accion: 'preparar' }), env, deps)).status, 404);
  assert.equal((await handleCorreosDePrueba(post(PREVIA, { token: 'secreto', accion: 'preparar' }), {}, deps)).status, 404);

  const otra = await registrada(db, 'Alejandro', 'ale@gmail.com');
  await abrirSerie(db, otra.id, '2026-12-20T00:00:00.000Z');   // con correos vencidos: preparar no debe tocarlos
  const yo = otra.lead;
  const r = await (await handleCorreosDePrueba(post(PREVIA, { token: 'secreto', accion: 'preparar' }), env, deps)).json();
  assert.equal(r.ok, true, r.error);
  assert.equal(enviados.length, 0, 'al prepararlo no sale nada');
  assert.deepEqual(r.correos.map((c) => c.tipo), ['n-1', 'n0', 'reenvio', 'confirmacion', 'equipo', 'cambio', 'recordatorio', 'cancelacion', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7']);
  for (const c of r.correos) {
    for (const m of c.html.matchAll(/(?:href|src)="(https?:\/\/[^"]+)"/g)) {
      const u = new URL(m[1].replace(/&amp;/g, '&'));
      if (/ajlnutricion\.com|pages\.dev/.test(u.hostname)) assert.equal(u.origin, 'https://recurso-prueba-2.ajl-landing.pages.dev', `${c.tipo}: ${u}`);
    }
  }
  assert.ok(r.correos.find((c) => c.tipo === 'confirmacion').html.includes(MEET_EJEMPLO));
  assert.match(r.email, /@example\.com$/);
  // La serie quedó detenida y el recordatorio marcado: nada sale solo después.
  assert.ok((await db.prepare('SELECT detenida_por FROM recurso_secuencias WHERE lead_id = ?1').bind(r.leadId).first()).detenida_por);
  assert.ok((await db.prepare('SELECT recordatorio_enviado_en FROM videollamadas WHERE id = ?1').bind(r.videollamadaId).first()).recordatorio_enviado_en);
  // El registro de otra persona no se tocó: ni se detuvo su serie ni se le armó un correo.
  assert.equal((await db.prepare('SELECT detenida_por FROM recurso_secuencias WHERE lead_id = ?1').bind(yo).first()).detenida_por, null);
  assert.equal((await db.prepare('SELECT count(*) n FROM recurso_correos WHERE lead_id = ?1').bind(yo).first()).n, 0);

  const e = await (await handleCorreosDePrueba(post(PREVIA, { token: 'secreto', accion: 'enviar', persona: yo, correos: r.correos, lote: 'a' }), env, deps)).json();
  assert.equal(e.ok, true);
  assert.equal(enviados.length, 15);
  assert.ok(enviados.every((c) => c.to === 'ale@gmail.com'));
  assert.deepEqual(enviados.slice(0, 2).map((c) => c.subject.slice(0, 17)), ['[Prueba 1 de 15] ', '[Prueba 2 de 15] ']);
  // Si uno falla, se corta ahí.
  let n = 0;
  const corta = await (await handleCorreosDePrueba(post(PREVIA, { token: 'secreto', accion: 'enviar', persona: yo, correos: r.correos, lote: 'b' }), env,
    { ...deps, sendEmail: async () => (++n < 4) })).json();
  assert.equal(corta.ok, false);
  assert.equal(corta.enviados.length, 4);
});

test('juego de prueba: mandar solo lo que faltó conserva la numeración', async () => {
  const db = d1DePrueba(); const enviados = [];
  const deps = { db, ahora: () => new Date('2026-12-26T18:00:00Z'), sendEmail: async (c) => { enviados.push(c); return true; } };
  const { lead } = await registrada(db, 'A', 'a@gmail.com');
  const correos = [11, 12, 13].map((n) => ({ asunto: `Día ${n}`, html: '<p>x</p>' }));
  const r = await (await handleCorreosDePrueba(post(PREVIA, { token: 's', accion: 'enviar', persona: lead, correos, desde: 11, total: 15, pausaMs: 1 }), { CORREOS_DE_PRUEBA_TOKEN: 's' }, deps)).json();
  assert.equal(r.ok, true);
  assert.deepEqual(enviados.map((c) => c.subject), ['[Prueba 11 de 15] Día 11', '[Prueba 12 de 15] Día 12', '[Prueba 13 de 15] Día 13']);
});
