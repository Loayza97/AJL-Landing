// Vuelve los datos del demo local al inicio: vacía la base LOCAL del demo y siembra las personas de ejemplo.
// Necesita el demo encendido (npm run demo).
const PUERTO = Number(process.env.DEMO_PUERTO || 8790);
const r = await fetch(`http://127.0.0.1:${PUERTO}/api/demo/reiniciar`, { method: 'POST', body: '{}' }).then((x) => x.json()).catch(() => null);
if (!r?.ok) { console.error('El demo no respondió. ¿Está encendido? (npm run demo)'); process.exit(1); }
console.log('Datos del demo reiniciados:');
for (const h of r.hechos) console.log('  ' + h);
