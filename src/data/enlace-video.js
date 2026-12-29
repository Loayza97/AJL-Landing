// Armador de enlaces con la etiqueta del video (panel /panel/guias/).
// Etiqueta: canal-tipo-palabra-aammdd (ej. ig-reel-paneton-261207). Los enlaces
// usan las reglas de public/_redirects.
import { origenValido } from './origen.js';

export const SITIO = 'https://www.ajlnutricion.com';
export const CANALES = [['ig', 'Instagram'], ['tt', 'TikTok'], ['fb', 'Facebook'], ['yt', 'YouTube'], ['wa', 'WhatsApp']];
export const PIEZAS = [['reel', 'Reel'], ['story', 'Historia'], ['post', 'Publicación'], ['live', 'En vivo'], ['bio', 'Enlace de la biografía']];

// Palabra libre → minúsculas, sin tildes, guiones.
export const limpiarPalabra = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);

// Fecha de Lima de la publicación → aammdd.
export const fechaCorta = (dia) => (/^\d{4}-\d{2}-\d{2}$/.test(dia || '') ? dia.slice(2).replace(/-/g, '') : '');

export function etiqueta({ canal, pieza, palabra, dia }) {
  const o = [canal, pieza, limpiarPalabra(palabra), fechaCorta(dia)].filter(Boolean).join('-');
  return origenValido(o) && limpiarPalabra(palabra) && fechaCorta(dia) ? o : null;
}

// destino: { tipo: 'guia', guia } | { tipo: 'portada' } | { tipo: 'reservar', ruta } (ruta de LINKS_RESERVA) | { tipo: 'pagina', ruta }
export function armarEnlace(destino, origen) {
  if (!origenValido(origen)) return null;
  if (destino.tipo === 'guia') return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(destino.guia || '') ? `${SITIO}/guia/${destino.guia}/${origen}` : null;
  if (destino.tipo === 'portada') return `${SITIO}/v/${origen}`;
  if (destino.tipo === 'reservar') {
    let u = null;
    try { u = new URL(destino.ruta, SITIO); } catch {}
    const plan = u?.searchParams.get('plan');
    if (!plan || !/^[a-z0-9_]+$/.test(plan)) return null;
    const meses = u.searchParams.get('meses');
    const mensual = u.searchParams.get('forma') === 'mensual';
    return `${SITIO}/v/${origen}/reservar/${plan}${meses ? `/${meses}${mensual ? '/mensual' : ''}` : ''}`;
  }
  if (destino.tipo === 'pagina') {
    const ruta = String(destino.ruta || '').replace(/^https?:\/\/[^/]+/, '').replace(/^\/+/, '');
    if (!/^[a-z0-9/_-]*$/.test(ruta)) return null;
    return ruta ? `${SITIO}/v/${origen}/${ruta}` : `${SITIO}/v/${origen}`;
  }
  return null;
}
