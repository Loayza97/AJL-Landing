// Ensayo de los 8 correos de «tu plan de 2 días» sin enviar nada (25-dic-2026).
// Uso: node scripts/simular-correos-recurso.mjs <carpeta de salida> [sitio]
// Crea una persona de prueba en una base en memoria, corre la tarea en modo «simulado» durante 9 días
// y escribe cada correo armado (más el 7, retenido, para verlo) y un índice para revisarlos.
// No llama a Resend ni toca ninguna base real.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { d1DePrueba } from '../server/reservas/d1-prueba.mjs';
import { handlePlanDosDias } from '../server/handlers/plan-dos-dias.mjs';
import { procesarCorreos, armarCorreo, venceEl } from '../server/recursos/correos.mjs';
import CORREOS from '../server/recursos/plantillas-plan-2-dias.mjs';

const [salida, sitio = 'https://www.ajlnutricion.com'] = process.argv.slice(2);
if (!salida) { console.error('Falta la carpeta de salida'); process.exit(1); }
mkdirSync(salida, { recursive: true });

const t0 = new Date('2026-12-25T20:30:00Z'); // 3:30 p. m. en Lima
let reloj = t0;
const capturados = [];
const env = { CORREOS_RECURSOS: 'simulado', PUBLIC_SITE_URL: sitio };
const deps = { db: d1DePrueba(), ahora: () => reloj, sendEmail: async () => { throw new Error('Nunca en simulado'); }, simulador: (c) => capturados.push({ ...c, cuando: reloj.toISOString() }) };
const p2 = async (c) => (await handlePlanDosDias(new Request('https://x/api/plan-2-dias', { method: 'POST', body: JSON.stringify(c) }), env, deps)).json();
const base = { visita: 'v1234567', o: 'ig-story-plan-261224' };
const { clave } = await p2({ accion: 'paso', ...base, paso: 'email', nombre: 'Ana María', consentimiento: true, valor: 'ana.prueba@example.com' });
await p2({ accion: 'paso', ...base, clave, paso: 'whatsapp', valor: '987654321', codigo: 'PE' });
await p2({ accion: 'paso', ...base, clave, paso: 'reto', valor: 'calle' });
const { enlace } = await p2({ accion: 'calcular', clave, sexo: 'mujer', peso: '75', talla: '160', nacimiento: '1991-05-10', actividad: 'sentado' });
for (let m = 15; m <= 9 * 24 * 60; m += 15) { reloj = new Date(t0.getTime() + m * 60000); await procesarCorreos(deps.db, env, deps); }

const token = (await deps.db.prepare('SELECT baja_token FROM leads').first()).baja_token;
const filas = [];
const lima = (iso) => new Date(Date.parse(iso) - 5 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 16);
for (const plantilla of CORREOS) {
  const c = capturados.find((x) => x.n === plantilla.n) || { ...armarCorreo(plantilla.n, { nombre: 'Ana María', enlace, bajaToken: token }, sitio), para: 'ana.prueba@example.com' };
  const archivo = `correo-${plantilla.n}.html`;
  writeFileSync(join(salida, archivo), c.html);
  filas.push({ n: plantilla.n, asunto: c.asunto, para: c.para, cuando: c.cuando ? `${lima(c.cuando)} (Lima)` : `no sale: ${plantilla.retenido}`, archivo,
    vence: lima(new Date(venceEl(t0.toISOString(), plantilla.n)).toISOString()) });
}
const esc = (s) => String(s).replace(/[&<>"]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[x]));
writeFileSync(join(salida, 'index.html'), `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Simulación de los 8 correos</title>
<style>body{font-family:system-ui,sans-serif;background:#f3efe4;color:#202a4d;margin:0;padding:24px}table{border-collapse:collapse;background:#fff;border-radius:12px}td,th{padding:6px 10px;border-bottom:1px solid #e6dfcd;font-size:14px;text-align:left}
.correos{display:flex;flex-wrap:wrap;gap:20px;margin-top:20px}figure{margin:0}figcaption{font-weight:600;font-size:13px;margin-bottom:6px;max-width:390px}iframe{width:390px;height:780px;border:0;border-radius:12px;background:#fff;box-shadow:0 6px 20px rgba(32,42,77,.15)}.ret{color:#8a2a1c}</style></head><body>
<h1>Simulación de los 8 correos (modo «simulado»: no se envió nada)</h1>
<p>Persona de prueba: Ana María, ana.prueba@example.com. Terminó la calculadora el 25-dic a las 15:30 de Lima. La tarea corrió cada 15 minutos durante 9 días.</p>
<table><tr><th>N.º</th><th>Asunto</th><th>Para</th><th>Salió (simulado)</th></tr>
${filas.map((f) => `<tr><td>${f.n}</td><td>${esc(f.asunto)}</td><td>${esc(f.para)}</td><td class="${f.cuando.startsWith('no') ? 'ret' : ''}">${esc(f.cuando)}</td></tr>`).join('\n')}</table>
<div class="correos">${filas.map((f) => `<figure><figcaption>${f.n} · ${esc(f.asunto)}</figcaption><iframe src="${f.archivo}" title="Correo ${f.n}"></iframe></figure>`).join('')}</div>
</body></html>`);
console.log(JSON.stringify({ enlace, simulados: capturados.map((c) => [c.n, c.cuando]), carpeta: salida }));
