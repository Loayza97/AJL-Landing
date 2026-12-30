// ─── Qué se mide en el funnel «plan de 2 días» (29-dic-2026) ─────────────────
// Lo usan el navegador (rastreo.js, anotar.js), los correos y el servidor. Todo va a rastreo_eventos (server/rastreo/topes.mjs),
// sin tabla nueva. La columna `evento` solo admite 5 valores, así que lo nuevo se distingue por `detalle`:
//   llegada desde un correo   evento 'visita',   detalle 'correo:<marca>'
//   toque a un botón          evento 'visita',   detalle 'boton:<id>'
//   hasta dónde llega en su plan  evento 'visita', detalle 'plan:<paso>' (30-dic-2026)
//   WhatsApp en /dia/         evento 'whatsapp', detalle 'dia-<nombre>'
// Ninguna lleva origen ni guía: así no suman en las cuentas por video ni en las visitas del plan.
// Lo demás del recorrido ya se guardaba: capturas (correo, WhatsApp, reto, plan), recurso_precalificacion (cada pregunta
// y la salida) y llamada_pasos (vio, agendó, canceló).

// Los botones que faltaban para saber dónde se queda la gente, y su página.
export const BOTONES = {
  empezar: '/plan-2-dias/',             // escribió su nombre y pasó a la pantalla del correo
  'quiero-mi-plan': '/mis-2-dias/',     // de su plan a las preguntas
  'elegir-hora': '/videollamada/',      // marcó una hora (confirmarla ya se anota: 'agendo')
};

// Hasta dónde llega cada visita en /mis-2-dias/ (30-dic-2026): abrió el plan, vio el segundo día y llegó a ver el botón
// «Quiero mi plan». El cuarto paso, tocarlo, es el botón 'quiero-mi-plan' de arriba.
export const PASOS_PLAN = ['abrio', 'dia2', 'boton'];
export const pasoPlanValido = (p) => (PASOS_PLAN.includes(p) ? p : null);

// La marca `correo` de los enlaces de cada correo: dice qué correo es, nunca de quién. El orden es el del panel.
export const CORREOS = {
  pendiente: 'Recordatorio: te falta un paso',
  0: 'Correo 0 · Tu plan',
  ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((n) => [n, `Correo ${n}`])),
  reenvio: 'Reenvío del enlace',
  'vl-confirmacion': 'Videollamada · confirmación',
  'vl-cambio': 'Videollamada · cambio',
  'vl-recordatorio': 'Videollamada · recordatorio',
  'vl-cancelacion': 'Videollamada · cancelación',
};
export const ORDEN_CORREOS = ['pendiente', '0', '1', '2', '3', '4', '5', '6', '7', 'reenvio',
  'vl-confirmacion', 'vl-cambio', 'vl-recordatorio', 'vl-cancelacion'];

export const correoValido = (c) => (typeof c === 'string' && Object.hasOwn(CORREOS, c) ? c : null);
export const botonValido = (b) => (typeof b === 'string' && Object.hasOwn(BOTONES, b) ? b : null);

// La página sin nada personal: la dirección de /mis-2-dias/ puede llevar el enlace de la persona. Otra página, null.
const PAGINAS = 'plan-2-dias|mis-2-dias|quiero-mi-plan|videollamada|reservar|testimonios|dia';
export function paginaDelFunnel(ruta) {
  const m = new RegExp(`^/(${PAGINAS})(?:/([a-z]{2,20})?)?`).exec(typeof ruta === 'string' ? ruta : '');
  if (!m) return null;
  return m[1] === 'dia' && m[2] ? `/dia/${m[2]}/` : `/${m[1]}/`;
}

// Le pone la marca a los enlaces de un correo ya armado que van a páginas de la web. No toca la baja, las imágenes, el
// calendario ni el Meet. Va antes del «#» y sin mover lo que el enlace ya traía.
export function marcarEnlaces(html, marca, sitio) {
  if (!correoValido(marca)) throw new Error(`marca de correo desconocida: ${marca}`);
  const base = sitio.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return html.replace(new RegExp(`href="(${base}/(?:${PAGINAS})/[^"#]*)(#[^"]*)?"`, 'g'),
    (_, url, ancla = '') => `href="${url}${url.includes('?') ? '&amp;' : '?'}correo=${marca}${ancla}"`);
}
