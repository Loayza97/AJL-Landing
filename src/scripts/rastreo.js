// ─── Rastreo del origen · navegador ─────────────────────────────────────────
// Solo si la pestaña llegó con un origen (lo guarda el script del <head> del
// Layout en sessionStorage 'ajl_origen'):
// - anota la llegada, una vez por visita (en /guia/ y /plan-2-dias/ la anota su propio servidor);
// - anota cada toque a un botón de WhatsApp, con la sección del botón.
// No manda nada que identifique a nadie. Nunca rompe la página.

function origenDeLaPestana() {
  try {
    const d = JSON.parse(sessionStorage.getItem('ajl_origen') || 'null');
    return d && typeof d.o === 'string' && typeof d.v === 'string' ? d : null;
  } catch {
    return null;
  }
}

function enviar(datos) {
  try {
    const cuerpo = new Blob([JSON.stringify(datos)], { type: 'text/plain' });
    if (navigator.sendBeacon?.('/api/rastreo', cuerpo)) return;
    fetch('/api/rastreo', { method: 'POST', body: cuerpo, keepalive: true }).catch(() => {});
  } catch {}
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

// Un solo escuchador para toda la página: sirve también para los botones que
// aparecen después (la pantalla final de /guia/, por ejemplo).
document.addEventListener('click', (e) => {
  const boton = e.target instanceof Element ? e.target.closest('[data-wa-section]') : null;
  const ahora = origenDeLaPestana();
  if (!boton || !ahora) return;
  enviar({ visita: ahora.v, evento: 'whatsapp', origen: ahora.o, pagina, detalle: boton.dataset.waSection || null });
}, { capture: true });
