// Registro de botones y de correos del funnel «plan de 2 días» (29-dic-2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { d1DePrueba } from '../reservas/d1-prueba.mjs';
import { handleRastreo } from '../handlers/rastreo.mjs';
import { handleLeads, resumen } from '../handlers/equipo-leads.mjs';
import { handlePlanDosDias } from '../handlers/plan-dos-dias.mjs';
import { armarCorreo, armarReenvio } from '../recursos/correos.mjs';
import { armarCorreoVideollamada } from '../recursos/videollamada.mjs';
import { resolverSalto } from './saltos.mjs';
import { resultadosPorOrigen, enlacesVistos } from './resultados.mjs';
import { TOPE_EVENTOS, TOPE_MEDICION } from './topes.mjs';
import { CORREOS, ORDEN_CORREOS, paginaDelFunnel } from '../../src/data/medicion-funnel.js';

const t0 = new Date('2026-12-30T15:00:00Z');
const PROD = 'https://www.ajlnutricion.com';
const mundo = () => ({ db: d1DePrueba(), ahora: () => t0, acceso: async () => ({ ok: true, email: 'equipo@x.pe' }) });
const mandar = async (d, cuerpo, { sitio = PROD, ua = 'Mozilla/5.0' } = {}) => (await handleRastreo(new Request(`${sitio}/api/rastreo`, {
  method: 'POST', headers: { 'User-Agent': ua }, body: JSON.stringify({ visita: 'visita0001', ...cuerpo }),
}), {}, d)).status;
const filas = async (d) => (await d.db.prepare('SELECT evento, origen, guia_id, pagina, detalle, prueba FROM rastreo_eventos ORDER BY id').all()).results;
const enlaces = (html) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1].replaceAll('&amp;', '&'));

test('rastreo: correo, botón y WhatsApp de /dia/ se anotan sin origen', async () => {
  const d = mundo();
  await mandar(d, { evento: 'correo', correo: '3', pagina: '/dia/lucia/' });
  await mandar(d, { evento: 'boton', boton: 'empezar' });
  await mandar(d, { evento: 'whatsapp', pagina: '/dia/lucia/', detalle: 'lo que sea' });
  assert.deepEqual(await filas(d), [
    { evento: 'visita', origen: null, guia_id: null, pagina: '/dia/lucia/', detalle: 'correo:3', prueba: 0 },
    { evento: 'visita', origen: null, guia_id: null, pagina: '/plan-2-dias/', detalle: 'boton:empezar', prueba: 0 },
    { evento: 'whatsapp', origen: null, guia_id: null, pagina: '/dia/lucia/', detalle: 'dia-lucia', prueba: 0 },
  ]);
});

test('rastreo: nada fuera de la lista, ni de robots, ni un enlace personal', async () => {
  const d = mundo();
  for (const c of [{ evento: 'correo', correo: 'ana@x.pe', pagina: '/dia/lucia/' }, { evento: 'correo', correo: '3', pagina: '/otra/' },
    { evento: 'correo', correo: 'toString', pagina: '/dia/lucia/' }, { evento: 'boton', boton: 'cualquiera' }, { evento: 'whatsapp', pagina: '/reservar/' },
    { evento: 'visita', pagina: '/' }]) assert.equal(await mandar(d, c), 204);
  await mandar(d, { evento: 'boton', boton: 'empezar' }, { ua: 'Googlebot' });
  assert.deepEqual(await filas(d), []);
  await mandar(d, { evento: 'correo', correo: '0', pagina: '/mis-2-dias/EnlacePersonal0001' });
  assert.equal((await filas(d))[0].pagina, '/mis-2-dias/');
  assert.equal(paginaDelFunnel('/dia/Lucia%20P/x'), '/dia/');
});

test('topes: la medición se detiene antes y deja cupo para las visitas y las respuestas', async () => {
  const d = mundo();
  assert.ok(TOPE_MEDICION < TOPE_EVENTOS);
  await d.db.prepare('INSERT INTO rastreo_dia (dia, eventos) VALUES (?1, ?2)').bind('2026-12-30', TOPE_MEDICION).run();
  await mandar(d, { evento: 'boton', boton: 'empezar' });
  assert.deepEqual(await filas(d), []);
  await mandar(d, { evento: 'visita', origen: 'ig-reel-a-261209', pagina: '/' });
  assert.equal((await filas(d)).length, 1);
});

test('lo nuevo no suma en las cuentas por video ni en las visitas del plan', async () => {
  const d = mundo();
  await mandar(d, { evento: 'correo', correo: '3', pagina: '/plan-2-dias/' });
  await mandar(d, { evento: 'boton', boton: 'empezar' });
  await mandar(d, { evento: 'whatsapp', pagina: '/dia/lucia/' });
  assert.deepEqual(await resumen(d.db, { ahora: t0 }), []);
  assert.deepEqual((await resultadosPorOrigen(d.db, { desde: '2026-01-01', hasta: '2027-01-01' })).filas, []);
  assert.deepEqual((await enlacesVistos(d.db, t0)).vistos, []);
});

test('correos: todos los enlaces a la web llevan su marca; la baja, el calendario y el Meet no', () => {
  const datos = { nombre: 'Ana', enlace: 'abcDEF123456789012', bajaToken: 'tokTOK1234567890abc' };
  const vl = { nombre: 'Ana', inicio: '2026-12-31T15:00:00.000Z', fin: '2026-12-31T15:30:00.000Z', enlace: datos.enlace, enlaceMeet: 'https://meet.google.com/abc-defg-hij' };
  for (const sitio of [PROD, 'http://127.0.0.1:8797']) {
    const correos = { pendiente: armarCorreo(-1, datos, sitio), reenvio: armarReenvio({ ...datos, gestion: 'gestion-1234567890' }, sitio) };
    for (let n = 0; n <= 7; n++) correos[n] = armarCorreo(n, datos, sitio);
    for (const t of ['confirmacion', 'cambio', 'recordatorio', 'cancelacion']) correos[`vl-${t}`] = armarCorreoVideollamada(t, vl, sitio);
    assert.deepEqual(Object.keys(correos).sort(), [...ORDEN_CORREOS].sort());
    assert.deepEqual(Object.keys(CORREOS).sort(), [...ORDEN_CORREOS].sort());
    for (const [marca, c] of Object.entries(correos)) {
      let marcados = 0;
      for (const e of enlaces(c.html)) {
        const u = new URL(e);
        if (u.origin !== sitio || u.pathname === '/baja/') { assert.ok(!u.searchParams.has('correo'), e); continue; }
        assert.deepEqual(u.searchParams.getAll('correo'), [marca], e);
        marcados++;
      }
      assert.ok(marcados > 0, marca);
      if (c.headers) assert.doesNotMatch(c.headers['List-Unsubscribe'], /correo=/);
    }
    const tres = enlaces(correos[3].html);
    assert.ok(tres.includes(`${sitio}/dia/lucia/?correo=3#video`), 'el ancla queda al final');
    assert.ok(tres.includes(`${sitio}/mis-2-dias/${datos.enlace}?correo=3`));
    assert.ok(tres.includes(`${sitio}/baja/?t=${datos.bajaToken}`));
    assert.ok(enlaces(correos[7].html).includes(`${sitio}/quiero-mi-plan/?e=${datos.enlace}&desde=correo-7&correo=7`));
    assert.ok(enlaces(correos.pendiente.html).includes(`${sitio}/plan-2-dias/?r=${datos.enlace}&correo=pendiente`));
    assert.ok(enlaces(correos.reenvio.html).includes(`${sitio}/plan-2-dias/?datos=gestion-1234567890&correo=reenvio`));
  }
});

test('saltos: /mis-2-dias/<enlace> conserva la marca del correo y descarta lo demás', () => {
  const a = (r) => resolverSalto(`${PROD}${r}`).destino;
  assert.equal(a('/mis-2-dias/Ab3_x-9?correo=3&fbclid=z'), '/mis-2-dias/?e=Ab3_x-9&correo=3');
  assert.equal(a('/mis-2-dias/Ab3_x-9?correo=otro'), '/mis-2-dias/?e=Ab3_x-9');
  assert.equal(a('/plan-2-dias/ig-a-261209?correo=3'), '/plan-2-dias/?o=ig-a-261209');
});

test('Layout: la marca sale de la dirección antes de la analítica y no toca lo demás', () => {
  const layout = readFileSync(new URL('../../src/layouts/Layout.astro', import.meta.url), 'utf8');
  const codigo = [...layout.matchAll(/<script is:inline>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((c) => c.includes('ajl_correo'));
  const abrir = (url) => {
    const u = new URL(url, PROD);
    const guarda = new Map();
    let queda = u.pathname + u.search + u.hash;
    new Function('location', 'sessionStorage', 'history', 'document', 'window', codigo)(u,
      { getItem: (k) => guarda.get(k) ?? null, setItem: (k, v) => guarda.set(k, String(v)) },
      { replaceState: (_a, _b, x) => { queda = x; } }, {}, {});
    return [queda, guarda.get('ajl_correo') ?? null, JSON.parse(guarda.get('ajl_origen')).o];
  };
  assert.deepEqual(abrir('/dia/lucia/?correo=3#video'), ['/dia/lucia/#video', '3', null]);
  assert.deepEqual(abrir('/videollamada/?e=abc&accion=cambiar&correo=vl-recordatorio'), ['/videollamada/?e=abc&accion=cambiar', 'vl-recordatorio', null]);
  assert.deepEqual(abrir('/plan-2-dias/?r=abc&correo=pendiente'), ['/plan-2-dias/', 'pendiente', null]);
  assert.deepEqual(abrir('/baja/?t=abc'), ['/baja/?t=abc', null, null]);
  // En /plan-2-dias/ la etiqueta y el contacto cifrado se quedan; el ID en claro y lo de ManyChat salen.
  const k = 'a'.repeat(60);
  assert.deepEqual(abrir(`/plan-2-dias/?o=ig-a-261229&k=${k}&mc=123456789&mcp_token=x&equipo=1`), [`/plan-2-dias/?o=ig-a-261229&k=${k}`, null, 'ig-a-261229']);
  assert.deepEqual(abrir('/?o=ig-a-261229'), ['/', null, 'ig-a-261229']);
});

test('panel: cuenta desde el primer evento nuevo, por página y por correo, sin pruebas', async () => {
  const d = mundo();
  const ver = async (sitio = PROD) => (await (await handleLeads(new Request(`${sitio}/api/equipo/leads`), {}, d)).json()).funnel;
  assert.equal(await ver(), null, 'sin eventos nuevos, nada que mostrar');
  const plan = (c, m = 'POST') => handlePlanDosDias(new Request(`${PROD}/api/plan-2-dias${m === 'GET' ? c : ''}`, m === 'GET' ? {} : { method: m, body: JSON.stringify(c) }), {}, d);
  await mandar(d, { evento: 'correo', correo: '3', pagina: '/dia/lucia/' });
  await mandar(d, { evento: 'correo', correo: '3', pagina: '/dia/lucia/', visita: 'visita0002' });
  await mandar(d, { evento: 'whatsapp', pagina: '/dia/lucia/', visita: 'visita0002' });
  await mandar(d, { evento: 'correo', correo: '3', pagina: '/dia/lucia/', visita: 'visita0003' }, { sitio: 'https://x.ajl-landing.pages.dev' });
  for (const v of ['pestana001', 'pestana002', 'pestana003']) await plan(`?v=${v}`, 'GET');
  for (const v of ['pestana001', 'pestana002']) await mandar(d, { evento: 'boton', boton: 'empezar', visita: v });
  await plan({ accion: 'paso', visita: 'pestana001', paso: 'email', nombre: 'Ana', valor: 'ana@example.com', consentimiento: true });
  const lead = await d.db.prepare('SELECT id, lead_id, correo_id FROM capturas').first();
  const salio = (n, modo, en) => d.db.prepare(`INSERT INTO recurso_correos (lead_id, captura_id, identificador_id, recurso_id, numero, modo, estado, creado_en, enviado_en)
    VALUES (?1, ?2, ?3, 'plan-2-dias', ?4, ?5, 'enviado', ?6, ?6)`).bind(lead.lead_id, lead.id, lead.correo_id, n, modo, en).run();
  await salio(3, 'real', t0.toISOString());
  await salio(3, 'simulado', t0.toISOString());
  await salio(2, 'real', '2026-12-29T12:00:00.000Z'); // salió sin marca, antes de empezar a medir
  const f = await ver();
  assert.equal(f.desde, t0.toISOString());
  const pasos = Object.fromEntries(f.pasos.map((g) => [g.pagina, g.pasos.map((p) => p.n)]));
  assert.deepEqual(pasos['Pedir el plan'], [3, 2, 1, 0, 0, 0]);
  assert.deepEqual(pasos['El día de un paciente'], [2, 1]);
  const de = (id) => { const c = f.correos.find((x) => x.correo === id); return [c.enviados, c.visitas]; };
  assert.deepEqual([de('3'), de('2'), de('reenvio')], [[1, 2], [0, 0], [null, 0]]);
  assert.equal((await ver('https://x.ajl-landing.pages.dev')).correos.find((c) => c.correo === '3').visitas, 3, 'en prueba se ven también las de prueba');
});

test('privacidad: lo que se mide está en la política', () => {
  const politica = readFileSync(new URL('../../src/pages/privacidad.astro', import.meta.url), 'utf8');
  assert.match(politica, /desde qué correo llegas/);
  assert.match(politica, /No usamos imágenes ocultas/);
});
