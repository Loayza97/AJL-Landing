// ─── ¿La página se abrió en esta Mac o en el wifi de la casa? (demo local, 27-dic-2026) ───
// El demo solo responde si DEMO_LOCAL = 'encendido' Y la dirección es local o de una red privada. En producción
// (www.ajlnutricion.com) y en las vistas previas (*.pages.dev) nunca se cumple, aunque alguien definiera la variable.
export function hostLocal(h = '') {
  const host = String(h).toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.local')
    || /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host) || /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)
    || /^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(host);
}

export function esDemo(env, request) {
  if (env?.DEMO_LOCAL !== 'encendido') return false;
  try {
    const u = new URL(request.url);
    return u.protocol === 'http:' && hostLocal(u.hostname);
  } catch { return false; }
}
