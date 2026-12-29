// ─── Recorre todas las filas del checklist del demo local (27-dic-2026) ─────────
// Abre el checklist en un Chromium sin ventana, hace cada fila con sus botones (window.__probar.correr) y confirma
// que llega a lo que la fila dice. Necesita el demo encendido (npm run demo).
//   npm run demo:recorrer               celular (390 px)
//   npm run demo:recorrer -- --compu    computadora
//   npm run demo:recorrer -- F31 F35    solo esas filas (código o llave)
// Las filas que dejan la base de una forma (videollamadas, correos) van una tras otra; las demás, en 3 pestañas a la vez.
import { readdirSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

async function playwright() {
  try { return await import('playwright'); } catch { /* no está en el proyecto */ }
  const npx = join(homedir(), '.npm/_npx');
  for (const d of existsSync(npx) ? readdirSync(npx) : []) {
    const p = join(npx, d, 'node_modules/playwright/index.mjs');
    if (existsSync(p)) return import(p);
  }
  console.error('Falta Playwright: npx playwright install chromium');
  process.exit(1);
}

const PUERTO = Number(process.env.DEMO_PUERTO || 8790);
const URL_PROBAR = `http://127.0.0.1:${PUERTO}/api/demo/probar`;
const args = process.argv.slice(2);
const compu = args.includes('--compu');
const solo = args.filter((a) => !a.startsWith('--'));
const { chromium } = await playwright();
const t0 = Date.now();
const nav = await chromium.launch();
const ctx = await nav.newContext({ viewport: { width: compu ? 1900 : 1280, height: 1000 },
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 demo-recorrer' });
const abrir = async () => {
  const p = await ctx.newPage();
  await p.goto(URL_PROBAR).catch(() => { console.error('El demo no respondió. ¿Está encendido? (npm run demo)'); process.exit(1); });
  if (compu) await p.click('#vista');
  return p;
};
const p0 = await abrir();
const filas = await p0.evaluate(() => window.__probar.llaves.map((k) => ({ k, cod: k.split('-')[0] })));
const prep = await p0.evaluate(() => Object.fromEntries(FILAS.map((f) => [f.llave, f.prep || null]))); // eslint-disable-line no-undef
const elegidas = filas.filter((f) => !solo.length || solo.includes(f.k) || solo.includes(f.cod));
const deBase = (k) => { const x = prep[k]; return Boolean(x && !x.solo); };
const colas = [elegidas.filter((f) => deBase(f.k)), [], [], []];
elegidas.filter((f) => !deBase(f.k)).forEach((f, i) => colas[1 + (i % 3)].push(f));
const paginas = [p0, ...(await Promise.all(colas.slice(1).map((c) => (c.length ? abrir() : null))))];
const res = [];
await Promise.all(colas.map(async (cola, i) => {
  for (const f of cola) {
    const t = Date.now();
    const r = await paginas[i].evaluate((k) => window.__probar.correr(k), f.k);
    res.push({ ...f, ...r, ms: Date.now() - t });
    process.stdout.write(r.ok ? '.' : 'x');
  }
}));
await nav.close();
const orden = new Map(filas.map((f, i) => [f.k, i]));
res.sort((a, b) => orden.get(a.k) - orden.get(b.k));
const malas = res.filter((r) => !r.ok);
console.log(`\n${res.length - malas.length} de ${res.length} filas llegan (${compu ? 'computadora' : 'celular'}, ${Math.round((Date.now() - t0) / 1000)} s).`);
for (const r of malas) console.log(`  ✗ ${r.k}: ${r.error}${r.url ? `  (en ${r.url})` : ''}`);
process.exit(malas.length ? 1 : 0);
