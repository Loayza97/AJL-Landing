// ─── Panel del equipo · pagos por transferencia (21-dic-2026) ───────────────
// GET  /api/equipo/transferencias            reservas que esperan el comprobante (y las vencidas de las últimas 48 h)
// POST /api/equipo/transferencia-confirmar   { id } llegó el comprobante: confirma como un pago aprobado
// POST /api/equipo/transferencia-liberar     { id } no llegó: cancela la reserva y suelta la hora
// Todas exigen sesión del equipo (server/equipo/acceso.mjs), igual que «Cancelar cita».
import { json, readJson } from '../http.mjs';
import * as repo from '../reservas/repo.mjs';
import { cotizar } from '../reservas/catalogo.mjs';
import { etiquetaLima } from '../reservas/tiempo.mjs';
import { confirmarTransferencia } from '../reservas/confirmar.mjs';
import { codigoReserva } from '../../src/data/transferencia.js';

const bad = (status, error) => json(status, { ok: false, error });
const sinAcceso = () => json(401, { ok: false, error: 'Necesitas entrar con un correo autorizado del equipo.' });
// Una transferencia vencida se sigue viendo dos días: el comprobante puede llegar tarde y aún se puede confirmar
// (si la hora sigue libre se confirma; si no, queda «pagada sin hora» y se le pide elegir otra).
export const VENCIDAS_HORAS = 48;

export async function listarTransferencias(db, ahora) {
  const desde = new Date(ahora.getTime() - VENCIDAS_HORAS * 3600000).toISOString();
  // Una fila por compra: en pareja, la reserva 1 con el monto de las dos.
  const { results } = await db.prepare(
    `SELECT r.id, r.estado, r.producto, r.duracion_meses, r.inicio_utc, r.modalidad, r.nutricionista_id, r.retencion_hasta, r.pareja_id,
       r.monto_centimos + COALESCE((SELECT r2.monto_centimos FROM reservas r2 WHERE r2.pareja_id = r.pareja_id AND r2.id <> r.id), 0) AS monto_centimos,
       (SELECT COALESCE(c2.nombre, c2.nombres) FROM reservas r2 JOIN clientes c2 ON c2.id = r2.cliente_id
         WHERE r2.pareja_id = r.pareja_id AND r2.id <> r.id LIMIT 1) AS pareja_con,
       c.nombre, c.nombres, c.apellido_paterno, c.whatsapp, c.email, c.paciente_es_pagador, c.pagador_nombres, c.pagador_apellido_paterno, c.pagador_whatsapp
     FROM reservas r JOIN clientes c ON c.id = r.cliente_id
     WHERE r.forma_pago = 'transferencia' AND r.estado IN ('pagando', 'expirada') AND (r.pareja_orden IS NULL OR r.pareja_orden = 1)
       AND r.retencion_hasta >= ?1
     ORDER BY r.retencion_hasta`,
  ).bind(desde).all();
  return results;
}

export function vistaTransferencia(r, deps, ahora) {
  const esperando = r.estado === 'pagando' && Date.parse(r.retencion_hasta) >= ahora.getTime();
  const otro = r.paciente_es_pagador === 0 && r.pagador_nombres;
  return {
    id: r.id, codigo: codigoReserva(r.pareja_id ?? r.id), esperando,
    titulo: cotizar(r.producto, r.duracion_meses)?.titulo ?? r.producto,
    monto_centimos: r.monto_centimos, retencion_hasta: r.retencion_hasta,
    etiqueta: etiquetaLima(r.inicio_utc), modalidad: r.modalidad,
    nutricionista: deps.nutricionistas.find((n) => n.id === r.nutricionista_id)?.nombre ?? r.nutricionista_id,
    nombre: [r.nombres || r.nombre, r.apellido_paterno].filter(Boolean).join(' '), whatsapp: r.whatsapp, email: r.email,
    pareja_con: r.pareja_con ?? null,
    pagador: otro ? { nombre: [r.pagador_nombres, r.pagador_apellido_paterno].filter(Boolean).join(' '), whatsapp: r.pagador_whatsapp } : null,
  };
}

export async function handleTransferencias(request, env, deps) {
  if (request.method !== 'GET') return bad(405, 'Método no permitido');
  const acceso = await deps.acceso(request, env);
  if (!acceso.ok) return sinAcceso();
  const ahora = deps.ahora();
  const filas = await listarTransferencias(deps.db, ahora);
  return json(200, { ok: true, email: acceso.email, admin: acceso.admin === true, filas: filas.map((r) => vistaTransferencia(r, deps, ahora)) });
}

const MSJ_YA_NO = 'Esta reserva ya no espera una transferencia. Recarga el panel.';

export async function handleConfirmarTransferencia(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const acceso = await deps.acceso(request, env);
  if (!acceso.ok) return sinAcceso();
  const d = await readJson(request);
  if (typeof d.id !== 'string' || !d.id) return bad(400, 'Datos inválidos');
  const r = await repo.reservaPorId(deps.db, d.id);
  if (!r) return bad(404, 'No encontramos esa reserva.');
  try {
    const res = await confirmarTransferencia(deps, env, r, { por: acceso.email });
    if (res.estado === 'confirmada' || res.estado === 'pagada_sin_hora') return json(200, { ok: true, estado: res.estado });
    return bad(409, MSJ_YA_NO);
  } catch (e) {
    console.error('confirmar transferencia', e);
    return bad(503, 'No se pudo confirmar. Intenta de nuevo en un momento.');
  }
}

export async function handleLiberarTransferencia(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const acceso = await deps.acceso(request, env);
  if (!acceso.ok) return sinAcceso();
  const d = await readJson(request);
  if (typeof d.id !== 'string' || !d.id) return bad(400, 'Datos inválidos');
  const hecho = await repo.liberarTransferencia(deps.db, { id: d.id, por: acceso.email, ahora: deps.ahora() });
  if (!hecho) return bad(409, MSJ_YA_NO);
  return json(200, { ok: true });
}
