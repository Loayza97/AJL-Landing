// Enlaces con datos en la ruta (25-dic-2026). Antes vivían en public/_redirects, pero en la vista previa
// Cloudflare dejó de rellenar los comodines de la consulta (`/mis-2-dias/abc` mandaba a `?e=%3Aenlace`),
// también en /checkout/. Los resuelve el código: functions/<familia>/[[ruta]].js.
// Cada regla es [patrón de la ruta, destino, estado]; gana la primera que calza. La consulta que traiga
// el enlace (mcp_token, fbclid) se descarta cuando el destino ya lleva la suya, menos la marca `correo` de /mis-2-dias/.
import { cerrarMc } from './marca-mc.mjs';
import { manychatValido } from '../../src/data/origen.js';
import { correoValido } from '../../src/data/medicion-funnel.js';

const T = '([^/]+)';
const FIN = '/?$';
const r = (patron, destino, estado = 302) => [new RegExp(`^${patron}${FIN}`), destino, estado];

const REGLAS = [
  r(`/checkout/${T}`, '/reservar/?plan=$1', 301),
  r(`/guia/${T}/${T}`, '/guia/?g=$1&o=$2'),
  r(`/guia/${T}`, '/guia/?g=$1'),
  r(`/plan-2-dias/${T}/${T}`, '/plan-2-dias/?o=$1&mc=$2'), // $2: ID de contacto de ManyChat
  r(`/plan-2-dias/${T}`, '/plan-2-dias/?o=$1'),
  r(`/mis-2-dias/${T}`, '/mis-2-dias/?e=$1'),
  r(`/v/${T}/reservar/${T}/${T}/mensual`, '/reservar/?plan=$2&meses=$3&forma=mensual&o=$1'),
  r(`/v/${T}/reservar/${T}/${T}`, '/reservar/?plan=$2&meses=$3&o=$1'),
  r(`/v/${T}/reservar/${T}`, '/reservar/?plan=$2&o=$1'),
  r(`/v/${T}`, '/?o=$1'),
  // El resto de /v/: la misma página, con el origen.
  [new RegExp(`^/v/${T}/(.+)$`), '/$2?o=$1', 302],
];

export function resolverSalto(direccion) {
  const u = new URL(direccion);
  // Un archivo de la carpeta (index.html y demás) no es un dato: se sirve tal cual.
  if (/\.[a-z0-9]{2,5}$/i.test(u.pathname)) return null;
  for (const [patron, destino, estado] of REGLAS) {
    const m = u.pathname.match(patron);
    if (!m) continue;
    const correo = destino.startsWith('/mis-2-dias/') ? correoValido(u.searchParams.get('correo')) : null;
    return { destino: destino.replace(/\$(\d)/g, (_, n) => m[n]).replace(/^\/{2,}/, '/') + (correo ? `&correo=${correo}` : ''), estado };
  }
  return null;
}

// En /plan-2-dias/ el ID de contacto cambia a `k`, cifrado (marca-mc.mjs). Sin el secreto sigue como `mc`.
async function sellar(destino, secreto) {
  if (!secreto || !destino.startsWith('/plan-2-dias/?')) return destino;
  const [ruta, consulta] = destino.split('?');
  const q = new URLSearchParams(consulta);
  if (!q.has('mc')) return destino;
  const mc = manychatValido(q.get('mc'));
  q.delete('mc');
  if (mc) q.set('k', await cerrarMc(mc, secreto));
  return `${ruta}?${q}`;
}

export async function saltar(context) {
  const salto = resolverSalto(context.request.url);
  if (!salto) return context.next();
  return new Response(null, { status: salto.estado, headers: { Location: await sellar(salto.destino, context.env?.HUELLA_SECRETO) } });
}
