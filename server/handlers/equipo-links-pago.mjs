// POST /api/equipo/links-pago   { producto, duracion } → { k }: el código que hace que un link de reserva se
// pague con Culqi. No crea nada en Culqi: el cobro se hace recién cuando el paciente paga.
import { json, readJson } from '../http.mjs';
import { cotizar } from '../reservas/catalogo.mjs';
import { culqiAbierto } from '../pagos/culqi.mjs';
import { crearLinkPago } from '../pagos/links.mjs';

const bad = (status, error) => json(status, { ok: false, error });

export async function handleEquipoLinksPago(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const acceso = await deps.acceso(request, env);
  if (!acceso.ok) return bad(401, 'Necesitas entrar con un correo autorizado del equipo.');
  if (!culqiAbierto(env)) return bad(409, 'El pago con Culqi está apagado. Usa Mercado Pago.');
  const d = await readJson(request);
  const duracion = Number(d.duracion);
  if (!cotizar(d.producto, duracion)) return bad(400, 'Elige el plan y la duración.');
  return json(200, { ok: true, k: await crearLinkPago(deps.db, { producto: d.producto, duracion, por: acceso.email, ahora: deps.ahora() }) });
}
