// ─── Demo local del funnel (27-dic-2026) ────────────────────────────────────────
// Solo responde con DEMO_LOCAL = 'encendido' y en una dirección local o del wifi (local.mjs). En producción y en las
// vistas previas devuelve 404 y no cambia nada.
//
// En el demo NADA sale a internet: los correos (también el aviso interno de la videollamada) se guardan en la tabla demo_correos de
// la base LOCAL del demo (.wrangler/demo), y el calendario es el simulado, con horarios.
//
//   GET  /api/demo/correos         bandeja de los correos simulados, con botones para adelantar la serie.
//   GET  /api/demo/probar          el checklist de todas las vistas (server/demo/probar.mjs).
//   GET  /api/demo/estado          personas de ejemplo y sus enlaces.
//   POST /api/demo/reiniciar       vacía la base del demo y vuelve a sembrar las personas de ejemplo.
//   POST /api/demo/serie           manda el siguiente correo de la serie a cada persona (reloj adelantado 8 días).
//   POST /api/demo/recordatorios   manda el recordatorio de las videollamadas agendadas.
//   POST /api/demo/agenda          { llena: true|false }  sin horarios / con horarios.
//   POST /api/demo/vaciar          vacía la bandeja de correos.
//   GET  /api/demo/notas           las notas del checklist, guardadas en la Mac (28-dic-2026).
//   POST /api/demo/notas           { accion: 'combinar', notas } o { accion: 'guardar', marca, nota }.
import { json } from '../http.mjs';
import { esDemo } from './local.mjs';
import { handlePlanDosDias } from '../handlers/plan-dos-dias.mjs';
import { handleVideollamada } from '../handlers/videollamada.mjs';
import { procesarCorreos } from '../recursos/correos.mjs';
import { procesarRecordatorios } from '../recursos/videollamada.mjs';
import { paginaProbar } from './probar.mjs';
import { crearCalendarioSimulado } from '../recursos/calendario-videollamada.mjs';

// Personas inventadas, una por camino. Correos en .test (dominio reservado: no existe).
export const PERSONAS = [
  { id: 'ana', nombre: 'Ana Demo', email: 'ana@demo.test', wsp: '900000101', enlace: 'demo-ana-plan-000001', que: 'Con plan; para la clase' },
  { id: 'beto', nombre: 'Beto Demo', email: 'beto@demo.test', wsp: '900000102', enlace: 'demo-beto-plan-00002', que: 'Con plan; para la web' },
  { id: 'caro', nombre: 'Caro Demo', email: 'caro@demo.test', wsp: '900000103', enlace: 'demo-caro-plan-00003', que: 'Con plan; para el calendario (camino «planes»)' },
  { id: 'dani', nombre: 'Dani Demo', email: 'dani@demo.test', wsp: '900000104', enlace: 'demo-dani-plan-00004', que: 'Con plan; para el calendario (camino «videollamada»)' },
  { id: 'eli', nombre: 'Eli Demo', email: 'eli@demo.test', wsp: '900000105', enlace: 'demo-eli-plan-000005', que: 'Con plan; «solo viendo»' },
  { id: 'fio', nombre: 'Fio Demo', email: 'fio@demo.test', wsp: '900000106', enlace: 'demo-fio-plan-000006', que: 'Con plan y videollamada agendada', agenda: 0 },
  { id: 'hugo', nombre: 'Hugo Demo', email: 'hugo@demo.test', wsp: '900000108', enlace: null, que: 'Dejó su correo y no terminó la calculadora', pendiente: true },
  { id: 'gabo', nombre: 'Gabo Demo', email: 'gabo@demo.test', wsp: '900000107', enlace: 'demo-gabo-directo-07', que: 'Agendó antes por el camino directo (enlace propio)', agenda: 1, directo: true },
];
export const enlaceDe = (id) => PERSONAS.find((p) => p.id === id)?.enlace;

async function tablas(db) {
  await db.prepare('CREATE TABLE IF NOT EXISTS demo_correos (id INTEGER PRIMARY KEY AUTOINCREMENT, creado_en TEXT NOT NULL, tipo TEXT, para TEXT, asunto TEXT, html TEXT)').run();
  await db.prepare('CREATE TABLE IF NOT EXISTS demo_estado (clave TEXT PRIMARY KEY, valor TEXT)').run();
}
// Tipo de cada correo en la bandeja: serie-0 (tu plan) … serie-7, falta-un-paso, reenvio, confirmacion, cambio,
// cancelacion, recordatorio y equipo (el aviso interno de la videollamada, que va a una sola persona; la llave sigue siendo «equipo»).
export const tipoDe = (c) => (c.tipo ? String(c.tipo) : c.n === -1 ? 'falta-un-paso' : c.n != null ? `serie-${c.n}` : 'correo');
async function guardarCorreo(db, c) {
  await tablas(db);
  await db.prepare('INSERT INTO demo_correos (creado_en, tipo, para, asunto, html) VALUES (?1, ?2, ?3, ?4, ?5)')
    .bind(new Date().toISOString(), tipoDe(c), c.para || c.to || '', c.asunto || c.subject || '', c.html || '').run();
}
async function estado(db, clave) {
  await tablas(db);
  return (await db.prepare('SELECT valor FROM demo_estado WHERE clave = ?1').bind(clave).first())?.valor ?? null;
}

// El calendario del demo: guardado en la base local (sobrevive a reiniciar el servidor), con 9:30–10:30 ocupado
// todos los días como ejemplo de una hora ya tomada, y un interruptor para probar «sin horarios».
const diario = crearCalendarioSimulado({ diario: ['09:30', '10:30'] });
function calendarioDemo(db) {
  const tabla = () => db.prepare('CREATE TABLE IF NOT EXISTS demo_eventos (id TEXT PRIMARY KEY, videollamada INTEGER, inicio TEXT, fin TEXT, nombre TEXT)').run();
  return {
    async ocupados(desde, hasta) {
      if ((await estado(db, 'agenda_llena')) === '1') return [{ desde, hasta }];
      return diario.ocupados(desde, hasta);
    },
    async crear({ id, inicio, fin, nombre }) {
      await tabla();
      const eventoId = `demo-${id}-${Date.now().toString(36)}`;
      await db.prepare('INSERT INTO demo_eventos (id, videollamada, inicio, fin, nombre) VALUES (?1, ?2, ?3, ?4, ?5)').bind(eventoId, id, inicio, fin, nombre || '').run();
      return { eventoId, meet: 'https://meet.google.com/demo-local' };
    },
    async mover(eventoId, { inicio, fin }) { await tabla(); await db.prepare('UPDATE demo_eventos SET inicio = ?2, fin = ?3 WHERE id = ?1').bind(eventoId, inicio, fin).run(); },
    async borrar(eventoId) { await tabla(); await db.prepare('DELETE FROM demo_eventos WHERE id = ?1').bind(eventoId).run(); },
  };
}

// En el demo los envíos son SIEMPRE simulados y el calendario el del demo, diga lo que diga la configuración local.
export function envDemo(ctx) {
  if (!esDemo(ctx.env, ctx.request)) return ctx.env;
  return { ...ctx.env, CORREOS_RECURSOS: 'simulado', CORREOS_VIDEOLLAMADA: 'simulado', HUELLA_SECRETO: 'solo-demo-local', AVISO_VIDEOLLAMADA_PARA: 'aviso@demo.test',
    VIDEOLLAMADA_CALENDARIO: 'simulado', VIDEOLLAMADA_ENLACE: 'https://meet.google.com/demo-local' };
}

// Dependencias del demo: los envíos (también el aviso interno de la videollamada, que usa sendEmail) se guardan en la bandeja local.
export function depsDemo(ctx, deps) {
  if (!esDemo(ctx.env, ctx.request)) return deps;
  const db = ctx.env.DB;
  const pendientes = [];
  const guardar = (c) => { const p = guardarCorreo(db, c).catch((e) => console.error('demo: correo', e)); pendientes.push(p); ctx.waitUntil?.(p); return p; };
  return {
    ...deps,
    demo: true,
    sitio: new URL(ctx.request.url).origin, // los enlaces de los correos simulados abren el mismo demo
    esperarCorreos: () => Promise.all(pendientes.splice(0)),
    simulador: (c) => { guardar(c); },
    sendEmail: async (c) => { await guardar({ tipo: 'equipo', ...c }); return { id: 'demo' }; },
    ...(('calendario' in deps) ? { calendario: calendarioDemo(db) } : {}),
  };
}

// ─── Sembrar ───
const post = (origen, ruta, cuerpo) => new Request(`${origen}${ruta}`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(cuerpo) });
async function sembrar(origen, env, deps) {
  const db = deps.db;
  const hechos = [];
  const p2 = async (c) => (await handlePlanDosDias(post(origen, '/api/plan-2-dias', c), env, deps)).json();
  const vl = async (c) => (await handleVideollamada(post(origen, '/api/videollamada', c), env, deps)).json();
  const vlGet = async (e) => (await handleVideollamada(new Request(`${origen}/api/videollamada?e=${e}`), env, deps)).json();
  let i = 0;
  for (const x of PERSONAS) {
    i++;
    const visita = `vdemo${String(i).padStart(4, '0')}`;
    if (x.directo) {
      const d = await vl({ accion: 'registrar', nombre: x.nombre, email: x.email, whatsapp: x.wsp, codigo: 'PE', edad: '35', visita,
        r: { intento: 'no', urgencia: 'esta_semana', presupuesto: 'mas600' } });
      if (!d.enlace) { hechos.push(`${x.id}: no se pudo registrar (${d.error || 'sin enlace'})`); continue; }
      await db.prepare('UPDATE capturas SET enlace_gestion = ?1 WHERE enlace_gestion = ?2').bind(x.enlace, d.enlace).run();
    } else if (x.pendiente) {
      await p2({ accion: 'paso', visita, o: 'demo', paso: 'email', nombre: x.nombre, consentimiento: true, valor: x.email });
      hechos.push(`${x.id}: solo dejó su correo`);
      continue;
    } else {
      const { clave } = await p2({ accion: 'paso', visita, o: 'demo', paso: 'email', nombre: x.nombre, consentimiento: true, valor: x.email });
      await p2({ accion: 'paso', visita, clave, paso: 'whatsapp', valor: x.wsp, codigo: 'PE' });
      await p2({ accion: 'paso', visita, clave, paso: 'reto', valor: 'calle' });
      const r = await p2({ accion: 'calcular', clave, sexo: i % 2 ? 'mujer' : 'hombre', peso: String(68 + i * 3), talla: String(158 + i * 2), nacimiento: '1990-04-15', actividad: 'sentado' });
      if (!r.enlace) { hechos.push(`${x.id}: no se pudo crear el plan (${r.error || 'sin enlace'})`); continue; }
      await db.prepare('UPDATE recurso_plan_dos_dias SET enlace = ?1 WHERE enlace = ?2').bind(x.enlace, r.enlace).run();
    }
    if (x.agenda != null) {
      const g = await vlGet(x.enlace);
      const dia = g.dias?.[Math.min(x.agenda, (g.dias?.length || 1) - 1)];
      const hora = dia?.horas?.[dia.horas.length > 2 ? 2 : 0];
      const a = hora ? await vl({ accion: 'agendar', e: x.enlace, inicio: hora.inicio }) : { error: 'sin horarios' };
      hechos.push(`${x.id}: ${a.ok ? `agendada (${a.videollamada?.cuando || hora.hora})` : `no se pudo agendar (${a.error})`}`);
    } else hechos.push(`${x.id}: listo`);
  }
  return hechos;
}

// No se vacían: demo_notas (las notas del checklist, 28-dic-2026), ni lo que siembran las migraciones: recursos,
// disp_* (sin ellas /reservar/ decía «No pudimos cargar los horarios», F21–F23 y F84) y sync_estado.
const seConserva = (t) => ['demo_notas', 'recursos', 'sync_estado'].includes(t) || /^(disp_|sqlite_|d1_|_cf_)/.test(t);

// Las tablas en el orden en que se pueden vaciar: cada hija antes que su madre (la base exige las llaves foráneas).
async function hijasPrimero(db) {
  const todas = ((await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).results || []).map((x) => x.name);
  const madres = new Map();
  for (const t of todas.filter((n) => !seConserva(n))) {
    const fk = (await db.prepare(`PRAGMA foreign_key_list("${t.replace(/"/g, '')}")`).all()).results || [];
    madres.set(t, new Set(fk.map((f) => f.table).filter((m) => m !== t)));
  }
  const orden = [];
  while (madres.size) {
    const libres = [...madres.keys()].filter((t) => ![...madres.values()].some((m) => m.has(t)));
    if (!libres.length) throw new Error('llaves foráneas en círculo');
    for (const t of libres) { orden.push(t); madres.delete(t); }
  }
  return orden;
}

async function reiniciar(origen, env, deps) {
  const db = deps.db;
  // Solo la base LOCAL del demo: esta función no corre fuera de esta Mac o del wifi (esDemo).
  for (const t of await hijasPrimero(db)) await db.prepare(`DELETE FROM "${t.replace(/"/g, '')}"`).run();
  return sembrar(origen, env, deps);
}

// ─── Preparar una fila del checklist ───
// Deja la base como la fila la necesita. Borra solo en la base LOCAL del demo (esta función no corre en otro sitio).
// El pedido (captura) de una persona de ejemplo.
async function capturaDe(db, x) {
  if (!x) return null;
  const r = x.directo
    ? await db.prepare('SELECT id FROM capturas WHERE enlace_gestion = ?1').bind(x.enlace).first()
    : x.enlace
      ? await db.prepare('SELECT captura_id AS id FROM recurso_plan_dos_dias WHERE enlace = ?1').bind(x.enlace).first()
      : await db.prepare("SELECT c.id FROM capturas c JOIN lead_identificadores i ON i.id = c.correo_id WHERE i.valor = ?1 ORDER BY c.id DESC LIMIT 1").bind(x.email).first();
  return r?.id ?? null;
}
async function enBandeja(deps, tipo) {
  const db = deps.db;
  await deps.esperarCorreos?.();
  await tablas(db);
  return Boolean(await db.prepare('SELECT 1 FROM demo_correos WHERE tipo = ?1').bind(tipo).first());
}
const DIA = 86400000;
async function asegurarCorreo(tipo, origen, env, deps) {
  const db = deps.db;
  if (await enBandeja(deps, tipo)) return true;
  const sitio = { ...deps, sitio: origen, pausaMs: 0 };
  const vl = async (c) => (await handleVideollamada(post(origen, '/api/videollamada', c), env, sitio)).json();
  const fio = enlaceDe('fio');
  if (tipo === 'reenvio') {
    await handlePlanDosDias(post(origen, '/api/plan-2-dias', { accion: 'reenviar', email: 'ana@demo.test' }), env, sitio);
  } else if (tipo === 'falta-un-paso' || tipo.startsWith('serie-')) {
    // La serie de verdad (procesarCorreos), con el reloj adelantado. Para volver a ver un correo que ya salió, se olvida
    // en la base LOCAL que salió ese número y los siguientes (solo los simulados).
    const pendiente = tipo === 'falta-un-paso';
    const n = pendiente ? -1 : Number(tipo.slice(6));
    const capturaId = await capturaDe(db, PERSONAS.find((p) => p.id === (pendiente ? 'hugo' : 'ana')));
    if (!capturaId) return false;
    const ficha = '(SELECT lead_id FROM capturas WHERE id = ?1)';
    await db.prepare(`DELETE FROM recurso_correos WHERE lead_id = ${ficha} AND modo = 'simulado' AND numero >= ?2`).bind(capturaId, n).run();
    if (pendiente) await db.prepare(`UPDATE recurso_secuencias SET empezo_en = ?2 WHERE lead_id = ${ficha}`).bind(capturaId, new Date(Date.now() - 3 * 3600000).toISOString()).run();
    const ahora = new Date(Date.now() + (pendiente ? 0 : 9 * DIA));
    for (let k = 0; k <= 9 && !(await enBandeja(deps, tipo)); k++) {
      await procesarCorreos(db, env, { ...sitio, ahora: () => ahora }, { capturaId });
    }
  } else if (['confirmacion', 'equipo', 'cambio', 'cancelacion', 'recordatorio'].includes(tipo)) {
    await prepararPersona(db, 'fio', 'agendada', origen, env, deps);
    if (tipo === 'cambio') {
      const g = await (await handleVideollamada(new Request(`${origen}/api/videollamada?e=${fio}`), env, sitio)).json();
      const otra = g.dias?.flatMap((d) => d.horas).find((h) => h.inicio !== g.videollamada?.inicio);
      if (otra) await vl({ accion: 'cambiar', e: fio, inicio: otra.inicio });
    }
    if (tipo === 'cancelacion') await vl({ accion: 'cancelar', e: fio });
    if (tipo === 'recordatorio') {
      const v = await db.prepare("SELECT MIN(inicio_utc) AS i FROM videollamadas WHERE estado = 'agendada'").first();
      if (v?.i) await procesarRecordatorios(db, env, { ...sitio, ahora: () => new Date(Date.parse(v.i) - 90 * 60000) });
    }
  }
  return enBandeja(deps, tipo);
}

async function prepararPersona(db, id, estadoPersona, origen, env, deps) {
  const x = PERSONAS.find((p) => p.id === id);
  if (!x || !x.enlace) return null;
  if (estadoPersona === 'agendada') {
    const sitio = { ...deps, sitio: origen };
    const g = await (await handleVideollamada(new Request(`${origen}/api/videollamada?e=${x.enlace}`), env, sitio)).json();
    if (g.videollamada) return g.videollamada;
    const hora = g.dias?.[0]?.horas?.[0];
    if (!hora) return null;
    const a = await (await handleVideollamada(post(origen, '/api/videollamada', { accion: 'agendar', e: x.enlace, inicio: hora.inicio }), env, sitio)).json();
    return a.videollamada || null;
  }
  return null;
}

// SQL: el contacto de correo anotado con ese valor, del mismo tipo (prueba o real) que la captura ?1.
const CORREO_DE = (valor) => `(SELECT i.id FROM lead_identificadores i WHERE i.tipo = 'correo' AND i.valor = ${valor}
  AND i.es_prueba = (SELECT prueba FROM capturas WHERE id = ?1))`;

async function preparar(d, origen, env, deps) {
  const db = deps.db;
  await tablas(db);
  // Arreglos chicos que no tocan las videollamadas (así esas filas pueden correr junto a otras).
  const SOLO = { clase: "lead_permisos WHERE tipo = 'aviso_de_clase'", reenvios: 'recurso_reenvios' };
  if (d.solo) {
    if (SOLO[d.solo]) await db.prepare(`DELETE FROM ${SOLO[d.solo]}`).run();
    return { ok: Boolean(SOLO[d.solo]) };
  }
  await db.prepare("INSERT INTO demo_estado (clave, valor) VALUES ('agenda_llena', ?1) ON CONFLICT (clave) DO UPDATE SET valor = ?1").bind(d.agendaLlena ? '1' : '0').run();
  // Cada fila empieza igual: sin videollamadas, sin lista de la clase, sin reenvíos del día y cada persona con su correo.
  for (const t of ['videollamadas', SOLO.clase, 'recurso_reenvios', 'demo_eventos']) {
    try { await db.prepare(`DELETE FROM ${t}`).run(); } catch { /* la tabla aún no existe */ }
  }
  for (const x of PERSONAS) {
    const id = await capturaDe(db, x);
    if (id) await db.prepare(`UPDATE capturas SET correo_id = COALESCE(${CORREO_DE('?2')}, correo_id) WHERE id = ?1`).bind(id, x.email).run();
  }
  if (d.persona && d.estado === 'agendada') await prepararPersona(db, d.persona, 'agendada', origen, env, deps);
  // «Datos ya usados»: otra ficha con el mismo correo ya tiene una videollamada.
  if (d.persona && d.estado === 'datos-usados') {
    await prepararPersona(db, 'fio', 'agendada', origen, env, deps);
    const fio = await capturaDe(db, PERSONAS.find((p) => p.id === 'fio'));
    const suyo = PERSONAS.find((p) => p.id === d.persona)?.email;
    if (fio && suyo) await db.prepare(`UPDATE capturas SET correo_id = COALESCE(${CORREO_DE('?2')}, correo_id) WHERE id = ?1`).bind(fio, suyo).run();
  }
  if (d.correo) {
    await db.prepare('DELETE FROM demo_correos WHERE tipo = ?1').bind(d.correo).run();
    const ok = await asegurarCorreo(d.correo, origen, env, deps);
    if (['confirmacion', 'equipo', 'cambio', 'cancelacion', 'recordatorio'].includes(d.correo)) {
      for (const t of ['videollamadas', 'demo_eventos']) await db.prepare(`DELETE FROM ${t}`).run();
    }
    return { ok, correo: d.correo };
  }
  return { ok: true };
}

// ─── Páginas ───
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const html = (cuerpo) => new Response(cuerpo, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });

async function bandeja(db) {
  await tablas(db);
  const filas = (await db.prepare('SELECT * FROM demo_correos ORDER BY id DESC LIMIT 200').all()).results || [];
  const llena = (await estado(db, 'agenda_llena')) === '1';
  return html(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Demo · correos simulados</title><style>
body{margin:0;font:16px/1.45 system-ui,sans-serif;color:#202a4d;background:#f4f1e8}main{max-width:900px;margin:0 auto;padding:16px}
h1{font-size:1.25rem;margin:0 0 4px}.ac{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 18px}button,a.b{min-height:44px;padding:0 14px;border:1.5px solid #202a4d;border-radius:999px;background:#fff;font:inherit;color:inherit;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center}
details{background:#fff;border:1px solid #ded7c4;border-radius:14px;margin:0 0 10px;padding:10px 14px}summary{cursor:pointer}summary b{margin-right:6px}.m{color:#5a5f73;font-size:.875rem}
iframe{width:100%;height:640px;border:1px solid #ded7c4;border-radius:10px;margin-top:8px;background:#fff}</style></head><body><main>
<h1>Correos simulados del demo</h1><p class="m">Nada de esto salió a internet: cada correo que el funnel «manda» queda aquí. ${filas.length} correos.</p>
<div class="ac"><button data-p="serie">Mandar el siguiente correo de la serie</button><button data-p="recordatorios">Mandar el recordatorio de la videollamada</button>
<button data-p="agenda" data-llena="${llena ? 0 : 1}">${llena ? 'Volver a mostrar horarios' : 'Simular «sin horarios»'}</button>
<button data-p="vaciar">Vaciar la bandeja</button><a class="b" href="/api/demo/probar">Checklist</a></div>
${filas.map((f, i) => `<details${i === 0 ? ' open' : ''}><summary><b>${esc(f.asunto)}</b><span class="m">${esc(f.tipo)} · para ${esc(f.para)} · ${esc(new Date(f.creado_en).toLocaleString('es-PE', { timeZone: 'America/Lima' }))}</span></summary>
<iframe title="${esc(f.asunto)}" srcdoc="${esc(f.html)}" loading="lazy"></iframe></details>`).join('') || '<p>Todavía no hay correos. Pide un plan en <a href="/plan-2-dias/">/plan-2-dias/</a>.</p>'}
<script>document.querySelectorAll('[data-p]').forEach(function(b){b.addEventListener('click',async function(){b.disabled=true;
await fetch('/api/demo/'+b.dataset.p,{method:'POST',headers:{'Content-Type':'text/plain'},body:JSON.stringify({llena:b.dataset.llena==='1'})});location.reload();});});</script>
</main></body></html>`);
}

// Un correo solo, tal cual llega (el último de ese tipo), con una franja arriba que dice que es simulado.
async function unCorreo(db, tipo, limpio = false) {
  await tablas(db);
  const f = await db.prepare('SELECT * FROM demo_correos WHERE tipo = ?1 ORDER BY id DESC LIMIT 1').bind(tipo).first();
  if (!f) return html(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><p style="font:16px system-ui;padding:16px">Todavía no hay un correo «${esc(tipo)}». Toca «Llevarme ahí» otra vez.</p>`);
  // limpio: sin la franja, con el asunto como título de la pestaña (para las capturas del wireflow).
  if (limpio) return html(`<title>${esc(f.asunto)}</title>${f.html.replace(/<title>[\s\S]*?<\/title>/i, '')}`);
  // F78/F79: en el celular del checklist
  // (borde redondeado de 34 px) el texto de la franja quedaba a 10 px del borde. Más aire arriba y a los lados.
  const franja = `<div id="demo-correo" style="font:14px/1.4 system-ui,sans-serif;background:#202a4d;color:#fff;padding:22px 22px 14px">Correo simulado · <b>${esc(f.asunto)}</b><br>Para ${esc(f.para)}</div>`;
  const cuerpo = /<body[^>]*>/i.test(f.html) ? f.html.replace(/<body[^>]*>/i, (m) => m + franja) : franja + f.html;
  return html(cuerpo);
}

// ─── Notas del checklist (28-dic-2026) ───
// Antes vivían solo en el localStorage de cada dirección: al cambiar la IP de la Mac se dejaban de ver. Ahora se
// guardan también en la base local del demo (archivo en .wrangler/demo, fuera de git), la misma desde localhost, la IP o el
// celular, y reiniciar los datos no las toca. Al combinar nunca se pisa una nota: si llegan dos distintas para la misma vista,
// se conserva la guardada y la otra queda en «otras» (la página las muestra y avisa).
const notaVacia = (n) => !n || (!n.v && !String(n.n || '').trim() && !(n.otras || []).length);
const igual = (a, b) => (a?.v || '') === (b?.v || '') && String(a?.n || '').trim() === String(b?.n || '').trim();
async function tablaNotas(db) {
  await db.prepare('CREATE TABLE IF NOT EXISTS demo_notas (marca TEXT PRIMARY KEY, nota TEXT NOT NULL, actualizado_en TEXT NOT NULL)').run();
}
export async function leerNotas(db) {
  await tablaNotas(db);
  const r = (await db.prepare('SELECT marca, nota FROM demo_notas').all()).results || [];
  return Object.fromEntries(r.map((x) => [x.marca, JSON.parse(x.nota)]));
}
async function escribirNota(db, marca, nota) {
  await db.prepare('INSERT INTO demo_notas (marca, nota, actualizado_en) VALUES (?1, ?2, ?3) ON CONFLICT (marca) DO UPDATE SET nota = ?2, actualizado_en = ?3')
    .bind(marca, JSON.stringify(nota), new Date().toISOString()).run();
}
// Junta las notas que trae un navegador con las guardadas. Devuelve todas y las vistas con dos versiones.
export async function combinarNotas(db, traidas) {
  const guardadas = await leerNotas(db);
  const conflictos = [];
  for (const [marca, n] of Object.entries(traidas || {})) {
    if (typeof marca !== 'string' || marca.length > 120 || notaVacia(n)) continue;
    const limpia = { v: ['bien', 'mal'].includes(n.v) ? n.v : '', n: String(n.n || '').slice(0, 4000) };
    const g = guardadas[marca];
    if (notaVacia(g)) { guardadas[marca] = limpia; await escribirNota(db, marca, limpia); continue; }
    if (igual(g, limpia) || (g.otras || []).some((o) => igual(o, limpia))) continue;
    // Si una de las dos no tiene texto y solo le falta la marca, se completa; si las dos dicen algo distinto, se guardan ambas.
    if (!g.v && !String(g.n || '').trim()) { guardadas[marca] = { ...g, ...limpia }; await escribirNota(db, marca, guardadas[marca]); continue; }
    g.otras = [...(g.otras || []), limpia];
    conflictos.push(marca);
    await escribirNota(db, marca, g);
  }
  return { notas: guardadas, conflictos };
}

export async function handleDemo(request, env, deps) {
  if (!deps.demo) return new Response('No encontrado', { status: 404 });
  const u = new URL(request.url);
  const ruta = u.pathname.replace(/^\/api\/demo\/?/, '').replace(/\/$/, '');
  const db = deps.db;
  const origen = u.origin;
  if (request.method === 'GET') {
    if (ruta === 'correos') return u.searchParams.get('ver') ? unCorreo(db, u.searchParams.get('ver'), u.searchParams.has('limpio')) : bandeja(db);
    if (ruta === 'probar' || ruta === '') return html(paginaProbar(PERSONAS));
    if (ruta === 'notas') return json(200, { ok: true, notas: await leerNotas(db) });
    if (ruta === 'estado') {
      const n = (await db.prepare('SELECT COUNT(*) AS n FROM leads').first())?.n || 0;
      return json(200, { ok: true, personas: n, sembrado: n > 0, ejemplos: PERSONAS.map(({ id, nombre, enlace, que }) => ({ id, nombre, enlace, que })) });
    }
    return new Response('No encontrado', { status: 404 });
  }
  if (request.method !== 'POST') return json(405, { ok: false });
  const d = await request.json().catch(() => ({}));
  if (ruta === 'reiniciar') return json(200, { ok: true, hechos: await reiniciar(origen, env, deps) });
  if (ruta === 'notas') {
    if (d.accion === 'combinar') return json(200, { ok: true, ...(await combinarNotas(db, d.notas)) });
    if (d.accion === 'guardar' && typeof d.marca === 'string' && d.marca.length <= 120) {
      await tablaNotas(db);
      const n = d.nota || {};
      const previa = (await leerNotas(db))[d.marca];
      const nota = { v: ['bien', 'mal'].includes(n.v) ? n.v : '', n: String(n.n || '').slice(0, 4000), ...(previa?.otras ? { otras: previa.otras } : {}) };
      await escribirNota(db, d.marca, nota);
      return json(200, { ok: true });
    }
    return json(400, { ok: false });
  }
  if (ruta === 'preparar') return json(200, await preparar(d, origen, env, deps));
  if (ruta === 'serie') {
    const adelantado = { ...deps, sitio: origen, ahora: () => new Date(Date.now() + 8 * 86400000), pausaMs: 0 };
    return json(200, { ok: true, ...(await procesarCorreos(db, env, adelantado)) });
  }
  if (ruta === 'recordatorios') {
    const v = await db.prepare("SELECT MIN(inicio_utc) AS i FROM videollamadas WHERE estado = 'agendada'").first();
    if (!v?.i) return json(200, { ok: true, recordatorios: 0 });
    const antes = { ...deps, sitio: origen, ahora: () => new Date(Date.parse(v.i) - 90 * 60000) };
    return json(200, { ok: true, ...(await procesarRecordatorios(db, env, antes)) });
  }
  if (ruta === 'agenda') {
    await tablas(db);
    await db.prepare('INSERT INTO demo_estado (clave, valor) VALUES (\'agenda_llena\', ?1) ON CONFLICT (clave) DO UPDATE SET valor = ?1').bind(d.llena ? '1' : '0').run();
    return json(200, { ok: true, llena: Boolean(d.llena) });
  }
  if (ruta === 'vaciar') { await tablas(db); await db.prepare('DELETE FROM demo_correos').run(); return json(200, { ok: true }); }
  return json(404, { ok: false });
}
