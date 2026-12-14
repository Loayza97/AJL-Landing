// ─── Panel del equipo · pagos rechazados ────────────────────────────────────
// GET  /api/equipo/rechazos   rechazos de Mercado Pago de los últimos 30 días, agrupados por persona
// POST /api/equipo/rechazos   { clave, que: 'visto' | 'contactado' | 'resuelto', valor: true | false, antes?: [claves viejas del caso] }
// Necesita deps.mp. Lo ve todo el equipo (decisión de Alejandro, 13-dic-2026).
import { json, readJson } from '../http.mjs';
import { armarRechazos, marcar, QUE_SE_MARCA } from '../equipo/rechazos.mjs';

const MAX_CLAVE = 300;
const sinAcceso = () => json(401, { ok: false, error: 'Necesitas entrar con un correo autorizado del equipo.' });
const bad = (status, error) => json(status, { ok: false, error });

export async function handleEquipoRechazos(request, env, deps) {
  if (!['GET', 'POST'].includes(request.method)) return bad(405, 'Método no permitido');
  const acceso = await deps.acceso(request, env);
  if (!acceso.ok) return sinAcceso();
  if (request.method === 'GET') {
    try {
      return json(200, { ok: true, casos: await armarRechazos({ db: deps.db, mp: deps.mp, ahora: deps.ahora() }) });
    } catch (e) {
      console.error('pagos rechazados', e);
      return bad(502, 'No pudimos leer los rechazos de Mercado Pago. Intenta en un rato.');
    }
  }
  const d = await readJson(request);
  if (typeof d?.clave !== 'string' || !d.clave || d.clave.length > MAX_CLAVE || !QUE_SE_MARCA.includes(d.que) || typeof d.valor !== 'boolean') {
    return bad(400, 'Datos inválidos');
  }
  const antes = Array.isArray(d.antes) ? d.antes.filter((a) => typeof a === 'string' && a && a.length <= MAX_CLAVE && a !== d.clave).slice(0, 5) : [];
  await marcar(deps.db, { clave: d.clave, que: d.que, valor: d.valor, por: acceso.email, ahora: deps.ahora(), antes });
  return json(200, { ok: true });
}
