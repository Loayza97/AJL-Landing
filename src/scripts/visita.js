// El código de visita de la pestaña, uno solo para toda la web (lo crea el <head> del Layout en
// sessionStorage 'ajl_origen'). Un origen nuevo abre una visita nueva. Es un seudónimo: no lleva
// datos de la persona. Sin almacenamiento, vale uno en memoria mientras dure la página.
let enMemoria = '';

export function codigoDeVisita() {
  let d = null;
  try { d = JSON.parse(sessionStorage.getItem('ajl_origen') || 'null'); } catch {}
  if (typeof d?.v === 'string') return d.v;
  enMemoria ||= Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
  try { sessionStorage.setItem('ajl_origen', JSON.stringify({ o: null, en: null, v: enMemoria })); } catch {}
  return enMemoria;
}
