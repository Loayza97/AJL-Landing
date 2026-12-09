// Smoke no destructivo del sitio y de /api.
// Uso: node scripts/smoke-api.mjs <url-base> [host-esperado]
//   host-esperado: el host de PUBLIC_SITE_URL de ese entorno. Por defecto, el
//   de la URL base. Contra el alias de producción (ajl-landing.pages.dev) va
//   www.ajlnutricion.com, porque producción redirige siempre al dominio real.
// Sigue a mano las redirecciones de barra final (301/308) y se detiene en la
// primera que no lo sea, para poder comparar 302 y 404 entre Vercel y Cloudflare.

const BASE = (process.argv[2] || '').replace(/\/$/, '');
if (!BASE) { console.error('Falta la URL base'); process.exit(2); }
const HOST_ESPERADO = process.argv[3] || new URL(BASE).host;

async function hop(path, init = {}) {
  let url = BASE + path;
  for (let i = 0; i < 5; i++) {
    const r = await fetch(url, { ...init, redirect: 'manual' });
    if (r.status !== 301 && r.status !== 308) return r;
    url = new URL(r.headers.get('Location'), url).toString();
  }
  throw new Error(`Demasiadas redirecciones en ${path}`);
}

const checks = [];
const check = (nombre, fn) => checks.push([nombre, fn]);
const postJson = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body });

check('home 200', async () => (await hop('/')).status === 200);
check('checkout con y sin barra 200', async () =>
  (await hop('/checkout/basico')).status === 200 && (await hop('/checkout/basico/')).status === 200);
check('privacidad 200', async () => (await hop('/privacidad/')).status === 200);
check('reclamaciones 200', async () => (await hop('/reclamaciones/')).status === 200);
check('newsletter/baja 200', async () => (await hop('/newsletter/baja/')).status === 200);
check('404 real', async () => (await hop('/no-existe-smoke/')).status === 404);

for (const p of ['/api/conversion', '/api/conversion/', '/api/reclamaciones', '/api/newsletter']) {
  check(`GET ${p} → 405 JSON`, async () => {
    const r = await hop(p);
    return r.status === 405 && (r.headers.get('content-type') || '').includes('application/json');
  });
}
check('no-store en /api', async () => (await hop('/api/conversion')).headers.get('cache-control') === 'no-store');
check('conversion: evento inválido → 400', async () =>
  (await hop('/api/conversion', postJson('{"evento":"smoke"}'))).status === 400);
check('reclamaciones: cuerpo inválido → 400', async () =>
  (await hop('/api/reclamaciones', postJson('no es json'))).status === 400);
check('newsletter: email inválido → 400', async () =>
  (await hop('/api/newsletter', postJson('{"email":"x","consent":true}'))).status === 400);
check('confirm sin token → 302 invalido', async () => {
  const r = await hop('/api/newsletter-confirm');
  return r.status === 302 && r.headers.get('location').endsWith('/newsletter/gracias/?estado=invalido');
});
// Si PUBLIC_SITE_URL no llega a la función, redirige al dominio por defecto
// y los links de los correos salen apuntando a otro sitio.
check('las funciones leen PUBLIC_SITE_URL de este entorno', async () => {
  const r = await hop('/api/newsletter-confirm');
  return new URL(r.headers.get('location')).host === HOST_ESPERADO;
});
check('baja con token falso consulta Supabase → 302 invalido', async () => {
  const r = await hop('/api/newsletter-unsubscribe?token=smoke-no-existe');
  return r.status === 302 && r.headers.get('location').endsWith('/newsletter/baja/?estado=invalido');
});

// Rastreo del origen (2026-12-09): enlaces cortos de los videos, página de guías y sus API.
// Ninguno escribe en la base: sin visita válida, los dos POST responden 400 antes de guardar.
const destino = (r) => r.headers.get('location') || '';
for (const [ruta, esperado] of [
  ['/guia/smoke/ig-test-261209', '/guia/?g=smoke&o=ig-test-261209'],
  ['/guia/smoke/ig-test-261209/?mcp_token=prueba&fbclid=x', '/guia/?g=smoke&o=ig-test-261209'],
  ['/v/ig-test-261209', '/?o=ig-test-261209'],
  ['/v/ig-test-261209/reservar/constancia/3', '/reservar/?plan=constancia&meses=3&o=ig-test-261209'],
  ['/v/ig-test-261209/reservar/constancia/3/mensual', '/reservar/?plan=constancia&meses=3&forma=mensual&o=ig-test-261209'],
  ['/v/ig-test-261209/condiciones/', '/condiciones/?o=ig-test-261209'],
]) {
  check(`${ruta} → 302 ${esperado}`, async () => {
    const r = await hop(ruta);
    return r.status === 302 && new URL(destino(r), BASE).pathname + new URL(destino(r), BASE).search === esperado;
  });
}
check('guía 200', async () => (await hop('/guia/')).status === 200);
check('panel de guías 200', async () => (await hop('/panel/guias/')).status === 200);
check('rastreo: visita inválida → 400', async () =>
  (await hop('/api/rastreo', postJson('{"visita":"x","evento":"visita","origen":"ig-test-261209"}'))).status === 400);
check('guía: visita inválida → 400', async () => (await hop('/api/guia', postJson('{"accion":"paso","visita":"x"}'))).status === 400);
check('panel guías sin sesión → 401', async () => (await hop('/api/equipo/guias')).status === 401);
check('panel origen sin sesión → 401', async () => (await hop('/api/equipo/origen')).status === 401);

let fallas = 0;
for (const [nombre, fn] of checks) {
  let ok = false;
  try { ok = await fn(); } catch (e) { console.error(e.message); }
  console.log(`${ok ? 'OK  ' : 'FALLA'} ${nombre}`);
  if (!ok) fallas++;
}
console.log(`\n${checks.length - fallas}/${checks.length} OK contra ${BASE}`);
process.exit(fallas ? 1 : 0);
