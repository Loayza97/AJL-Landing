// ─── Demo local del funnel: un comando para encenderlo (27-dic-2026) ───────────
//   npm run demo                → compila si hace falta, prepara la base local, enciende y siembra los ejemplos
//   npm run demo:reiniciar      → vuelve los datos al inicio (con el demo encendido)
//   npm run demo:recorrer       → recorre todas las filas del checklist y dice cuáles no llegan
// Todo es local: base en .wrangler/demo (no la de producción ni la de la vista previa), correos simulados que se leen en
// /api/demo/correos y calendario simulado. Escucha en el wifi para poder abrirlo desde el iPhone.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, statSync, readdirSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';

const PUERTO = Number(process.env.DEMO_PUERTO || 8790);
const BASE = '.wrangler/demo';

function masNuevo(dir) {
  let t = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    t = Math.max(t, e.isDirectory() ? masNuevo(p) : statSync(p).mtimeMs);
  }
  return t;
}
const compilado = existsSync('dist/index.html') ? statSync('dist/index.html').mtimeMs : 0;
if (!compilado || masNuevo('src') > compilado || masNuevo('functions') > compilado) {
  console.log('Compilando la web…');
  if (spawnSync('npm', ['run', 'build'], { stdio: 'inherit' }).status !== 0) process.exit(1);
}

console.log('Preparando la base local del demo…');
const m = spawnSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'ajl-reservas', '--local', '--persist-to', BASE],
  { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, CI: '1' }, encoding: 'utf8' });
if (m.status !== 0) { console.error(m.stdout); process.exit(1); }

const ip = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal && /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(i.address))?.address;
const srv = spawn('npx', ['wrangler', 'pages', 'dev', 'dist', '--ip', '0.0.0.0', '--port', String(PUERTO), '--persist-to', BASE,
  '-b', 'DEMO_LOCAL=encendido'], { stdio: ['ignore', 'pipe', 'pipe'] });
let listo = false;
const log = (b) => { if (!listo) return; const s = String(b); if (/error/i.test(s)) process.stderr.write(s); };
srv.stdout.on('data', log); srv.stderr.on('data', log);
process.on('SIGINT', () => { srv.kill('SIGINT'); process.exit(0); });
srv.on('exit', (c) => { if (!listo) console.error('El servidor no encendió (código ' + c + ').'); process.exit(c ?? 1); });

const local = `http://127.0.0.1:${PUERTO}`;
for (let t = 0; t < 120 && !listo; t++) {
  await new Promise((r) => setTimeout(r, 500));
  listo = await fetch(`${local}/api/demo/estado`).then((r) => r.ok).catch(() => false);
}
if (!listo) { console.error('El demo no respondió en 60 s.'); srv.kill(); process.exit(1); }
const estado = await fetch(`${local}/api/demo/estado`).then((r) => r.json());
if (!estado.sembrado) {
  console.log('Sembrando las personas de ejemplo…');
  const r = await fetch(`${local}/api/demo/reiniciar`, { method: 'POST', body: '{}' }).then((x) => x.json());
  for (const h of r.hechos || []) console.log('  ' + h);
}
console.log(`
Demo encendido. Déjalo corriendo en esta terminal (Ctrl+C lo apaga).

  En esta Mac:   http://localhost:${PUERTO}/api/demo/probar        (checklist)
                 http://localhost:${PUERTO}/plan-2-dias/            (el funnel como lo ve un lead)
                 http://localhost:${PUERTO}/api/demo/correos        (correos simulados)
${ip ? `  En el iPhone (mismo wifi):
                 http://${ip}:${PUERTO}/api/demo/probar
                 http://${ip}:${PUERTO}/plan-2-dias/
` : '  (No encontré la dirección del wifi: conecta la Mac a la red para abrirlo desde el iPhone.)\n'}
  Reiniciar los datos: npm run demo:reiniciar      Recorrer todo el checklist: npm run demo:recorrer
`);
