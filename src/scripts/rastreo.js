// ─── Rastreo del origen · navegador ─────────────────────────────────────────
// Solo si la pestaña llegó con un origen (lo guarda el script del <head> del
// Layout en sessionStorage 'ajl_origen'):
// - anota la llegada, una vez por visita (en /guia/ y /plan-2-dias/ la anota su propio servidor);
// - anota cada toque a un botón de WhatsApp, con la sección del botón.
// Y siempre, con o sin origen (29-dic-2026, src/data/medicion-funnel.js):
// - desde qué correo llegó, una vez por pestaña y correo (la marca la guarda el <head> en 'ajl_correo');
// - el toque a WhatsApp en /dia/, adonde llevan los correos.
// No manda nada que identifique a nadie. Nunca rompe la página.
import { correoValido, paginaDelFunnel } from '../data/medicion-funnel.js';
import { enviar, primeraVez } from './anotar.js';
import { codigoDeVisita } from './visita.js';

function origenDeLaPestana() {
  try {
    const d = JSON.parse(sessionStorage.getItem('ajl_origen') || 'null');
    return d && typeof d.o === 'string' && typeof d.v === 'string' ? d : null;
  } catch {
    return null;
  }
}

const pagina = location.pathname;
const actual = origenDeLaPestana();

if (actual && pagina.startsWith('/plan-2-dias')) {
  // La anota el plan (también sin origen). Se marca para que otra página de la pestaña no la repita.
  try { sessionStorage.setItem('ajl_origen_anotado', actual.v); } catch {}
} else if (actual && !pagina.startsWith('/guia/')) {
  let yaEnviada = null;
  try { yaEnviada = sessionStorage.getItem('ajl_origen_anotado'); } catch {}
  if (yaEnviada !== actual.v) {
    enviar({ visita: actual.v, evento: 'visita', origen: actual.o, pagina });
    try { sessionStorage.setItem('ajl_origen_anotado', actual.v); } catch {}
  }
}

let correo = null;
try { correo = correoValido(sessionStorage.getItem('ajl_correo')); } catch {}
if (correo && paginaDelFunnel(pagina) && primeraVez(`correo_${correo}`)) {
  enviar({ visita: codigoDeVisita(), evento: 'correo', correo, pagina: paginaDelFunnel(pagina) });
}

// Un solo escuchador para toda la página: sirve también para los botones que
// aparecen después (la pantalla final de /guia/, por ejemplo).
document.addEventListener('click', (e) => {
  const boton = e.target instanceof Element ? e.target.closest('[data-wa-section]') : null;
  const ahora = origenDeLaPestana();
  const enDia = pagina.startsWith('/dia/');
  if (!boton || (!ahora && !enDia)) return;
  if (enDia && !ahora?.o && !primeraVez(`wa_${boton.dataset.waSection}`)) return;
  enviar({ visita: ahora?.v ?? codigoDeVisita(), evento: 'whatsapp', origen: ahora?.o, pagina, detalle: boton.dataset.waSection || null });
}, { capture: true });
