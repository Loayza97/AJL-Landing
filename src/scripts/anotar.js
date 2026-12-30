// Manda un evento a /api/rastreo sin frenar la página ni romperla.
import { codigoDeVisita } from './visita.js';

export function enviar(datos) {
  try {
    const cuerpo = new Blob([JSON.stringify(datos)], { type: 'text/plain' });
    if (navigator.sendBeacon?.('/api/rastreo', cuerpo)) return;
    fetch('/api/rastreo', { method: 'POST', body: cuerpo, keepalive: true }).catch(() => {});
  } catch {}
}

// ¿Es la primera vez en esta pestaña? Sin almacenamiento, vale mientras dure la página.
const vistas = new Set();
export function primeraVez(que) {
  const llave = `ajl_anotado_${que}`;
  try {
    if (sessionStorage.getItem(llave)) return false;
    sessionStorage.setItem(llave, '1');
    return true;
  } catch {
    if (vistas.has(que)) return false;
    vistas.add(que);
    return true;
  }
}

// Un botón de BOTONES (src/data/medicion-funnel.js), una vez por pestaña. La página la pone el servidor.
export function anotarBoton(boton) {
  if (primeraVez(`boton_${boton}`)) enviar({ visita: codigoDeVisita(), evento: 'boton', boton });
}
