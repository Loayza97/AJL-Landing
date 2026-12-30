// ─── /mis-2-dias/<enlace> · navegador ───────────────────────────────────────
// Lee el enlace (?e= tras el salto de public/_redirects), pide los 2 días a /api/plan-2-dias y los
// pinta: día en casa y día en la calle, cada comida con su plato, ingredientes y medidas.
// Las comidas entran con «aparecer al bajar» del Layout (mira lo que se agrega); con «menos movimiento», quietas.
import { formatoMiles, gramos } from '../data/plan-dos-dias.js';
import { vigilarSugerencia } from './sugerencia-correo.js';
import { anotarBoton, anotarPasoPlan } from './anotar.js';
import { vigilarPlan } from './pasos-plan.js';

// Sin enlace o con uno que no existe: «Te reenviamos el enlace a tu correo» (25-dic-2026).
function mostrarReenvio(enlace) {
  const caja = document.querySelector('#mis-error');
  document.querySelector('#mis-cargando')?.setAttribute('hidden', '');
  caja.hidden = false;
  if (!enlace) {
    caja.querySelector('[data-error-titulo]').textContent = 'Te reenviamos tu enlace';
    caja.querySelector('[data-error-texto]').textContent = 'Escribe el correo con el que pediste tu plan.';
  }
  const form = caja.querySelector('[data-reenvio]');
  const input = form.querySelector('input');
  vigilarSugerencia(input);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const err = form.querySelector('.rs-error');
    const boton = form.querySelector('button[type="submit"]');
    err.textContent = '';
    boton.disabled = true;
    try {
      const r = await fetch('/api/plan-2-dias', { method: 'POST', headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify({ accion: 'reenviar', email: input.value }) });
      const d = await r.json().catch(() => ({}));
      if (!d.ok) throw new Error(d.error || 'No pudimos enviarlo. Inténtalo de nuevo.');
      form.hidden = true;
      const ok = caja.querySelector('[data-reenvio-ok]');
      ok.textContent = d.mensaje;
      ok.hidden = false;
    } catch (e) {
      err.textContent = e.message;
      boton.disabled = false;
    }
  });
}

const $ = (s) => document.querySelector(s);
const crear = (tag, clase, texto) => {
  const e = document.createElement(tag);
  if (clase) e.className = clase;
  if (texto != null) e.textContent = texto;
  return e;
};

function pintarDia(titulo, sub, dia) {
  const caja = crear('article', 'pd-dia');
  const cab = crear('header', 'pd-dia-cab');
  cab.append(crear('h2', 'pd-dia-t', titulo), crear('small', '', sub));
  caja.append(cab);
  for (const c of dia.comidas) {
    const comida = crear('section', 'pd-comida');
    // Jerarquía: tiempo de comida > plato > ingredientes con su cantidad.
    comida.append(crear('h3', 'pd-comida-hora', c.t), crear('p', 'pd-comida-plato', c.p));
    const ul = crear('ul', 'pd-ingr');
    for (const [ing, medida] of c.i) {
      const li = crear('li');
      // La cifra no se separa de su unidad al partir la línea («100 g», no «100 / g»; 26-dic-2026).
      li.append(crear('span', '', ing), crear('b', '', medida.replace(/(\d) (?=\S)/g, '$1\u00a0')));
      ul.append(li);
    }
    comida.append(ul);
    caja.append(comida);
  }
  return caja;
}

// Correo web por dominio (F61). Gmail abre la búsqueda del remitente; los demás, la bandeja.
const CORREOS_WEB = [
  [/^(gmail|googlemail)\.com$/, 'Gmail', 'https://mail.google.com/mail/u/0/#search/from%3Aequipo%40ajlnutricion.com'],
  [/^(hotmail|outlook|live|msn)\.[a-z.]+$/, 'Outlook', 'https://outlook.live.com/mail/0/'],
  [/^(yahoo|ymail)\.[a-z.]+$/, 'Yahoo', 'https://mail.yahoo.com/'],
  [/^(icloud|me|mac)\.com$/, 'iCloud', 'https://www.icloud.com/mail/'],
];
export function correoWeb(enmascarado) {
  const dom = String(enmascarado || '').split('@')[1]?.toLowerCase() || '';
  const c = CORREOS_WEB.find(([re]) => re.test(dom));
  return c ? { nombre: c[1], url: c[2] } : null;
}

async function iniciar() {
  const enlace = new URLSearchParams(location.search).get('e')
    || location.pathname.split('/').filter(Boolean)[1] || '';
  if (!enlace) { $('#mis-cargando').hidden = true; mostrarReenvio(''); return; }
  let d = null;
  try {
    const r = await fetch(`/api/plan-2-dias?e=${encodeURIComponent(enlace)}`);
    d = await r.json();
  } catch {}
  $('#mis-cargando').hidden = true;
  if (!d?.ok) { mostrarReenvio(enlace); return; }

  // Dirección limpia y guardada para volver desde esta pestaña.
  try {
    history.replaceState(null, '', `/mis-2-dias/${enlace}`);
    const g = JSON.parse(sessionStorage.getItem('ajl_plan2') || '{}');
    sessionStorage.setItem('ajl_plan2', JSON.stringify({ ...g, enlace }));
  } catch {}

  document.querySelectorAll('[data-nombre]').forEach((e) => { e.textContent = d.nombre; });
  // Este navegador ya pidió su plan: la portada le muestra «¿Ya pediste tu plan?» (26-dic-2026).
  try { localStorage.setItem('ajl-pidio-2dias', '1'); } catch {}
  if (d.correo) {
    document.querySelectorAll('[data-correo]').forEach((e) => { e.textContent = d.correo; });
    $('[data-enviado]').hidden = false;
    // F61: bloque «también está en tu correo» después del plan, con botón a su correo web si lo conocemos.
    const web = correoWeb(d.correo);
    if (web) { const a = $('[data-abrir-correo]'); a.href = web.url; a.textContent = `Abrir ${web.nombre}`; a.hidden = false; }
    $('[data-micorreo]').hidden = false;
  }
  else $('[data-no-enviado]').hidden = false;
  for (const dia of ['casa', 'calle']) $(`[data-kcal-dia="${dia}"]`).textContent = `${formatoMiles(d[dia].kcal)} kcal`;
  // Suma de los platos de cada día (el banco ya la trae por día); una cifra por macro, sin rangos.
  for (const dia of ['casa', 'calle']) for (const m of ['cho', 'pro', 'gra'])
    $(`[data-macros="${dia}"] [data-macro="${m}"]`).textContent = gramos(d[dia][m]);
  $('#mis-dias').append(
    // Las dos descripciones, cortas y parejas.
    pintarDia('Día 1 · En casa', 'Para preparar en casa', d.casa),
    pintarDia('Día 2 · En la calle', 'Para cuando comes fuera', d.calle),
  );
  $('[data-quiero-plan]').href = `/quiero-mi-plan/?${new URLSearchParams({ e: enlace, desde: 'mis-2-dias' })}`;
  $('#mis-plan').hidden = false;
  vigilarPlan({
    segundoDia: $('#mis-dias').children[1],
    boton: $('[data-quiero-plan]'),
    anotar: anotarPasoPlan,
    alTocar: () => anotarBoton('quiero-mi-plan'),
  });
}

iniciar();
