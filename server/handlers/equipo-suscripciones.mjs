// ─── Panel del equipo · suscripciones ───────────────────────────────────────
// GET  /api/equipo/suscripciones?filtro=     lista y conteos
// POST /api/equipo/suscripciones             crea un link de suscripción (la URL solo se ve aquí)
// POST /api/equipo/suscripciones-penalidad   marca a mano una penalidad como pagada
// POST /api/equipo/suscripciones-traspaso    «Traspaso hecho» (Plan Parejas): cancela la original sin penalidad
// POST /api/equipo/suscripciones-sincronizar  (solo administradores) revisa en Mercado Pago los cobros de una suscripción
//                                             (de todos los preapprovals de su plan)
import { json, readJson, siteUrl } from '../http.mjs';
import { randomToken, sha256Hex } from '../tokens.mjs';
import * as sus from '../suscripciones/repo.mjs';
import { sincronizarSuscripcion } from '../suscripciones/procesar.mjs';
import { traspasoHecho } from '../suscripciones/pareja.mjs';
import { condicionesSuscripcion, PRODUCTO_PRUEBA } from '../suscripciones/calculo.mjs';
import { culqiAbierto } from '../pagos/culqi.mjs';
import { nombrePasarela } from '../../src/data/pasarelas.js';
import { esPareja } from '../reservas/pareja.mjs';

const VENCE_DIAS = 7;
const MES = 30 * 86400000;
const sinAcceso = () => json(401, { ok: false, error: 'Necesitas entrar con un correo autorizado del equipo.' });
const bad = (status, error) => json(status, { ok: false, error });

const fila = (s) => ({
  id: s.id, pasarela: nombrePasarela(s), nombre: s.nombre, dni: s.dni, whatsapp: s.whatsapp, producto: s.producto, duracion_meses: s.duracion_meses,
  titulo: condicionesSuscripcion(s.producto, s.duracion_meses)?.titulo ?? s.producto, cobros_aprobados: s.cobros_aprobados,
  cuota_centimos: s.cuota_centimos, neto_ultimo_centimos: s.neto_ultimo_centimos ?? null,
  con_cobro: s.cobrado_ultimo_centimos != null, estado: s.estado, penalidad_estado: s.penalidad_estado, penalidad_centimos: s.penalidad_centimos,
  proximo_cobro: s.estado === 'activa' && s.ultimo_cobro_en ? new Date(Date.parse(s.ultimo_cobro_en) + MES).toISOString() : null,
  cancelada_en: s.cancelada_en, motivo_cancelacion: s.motivo_cancelacion,
  personas: s.personas ?? 1, pareja_de: s.pareja_de ?? null, traspaso_estado: s.traspaso_estado ?? null, traspaso_limite: s.traspaso_limite ?? null,
  ...(s.pareja_de ? { persona: s.persona_nombre ?? null } : {}),
});

async function crearLink(request, env, deps, { email, admin }) {
  const d = await readJson(request);
  const nombre = String(d.nombre ?? '').trim().slice(0, 120);
  const c = condicionesSuscripcion(d.producto, Number(d.meses));
  if (!nombre) return bad(400, 'Escribe el nombre del paciente.');
  // El Plan Parejas se cobra con la suscripción de la compra web (personas = 2); aquí saldría de una persona con la cuota de dos.
  if (esPareja(d.producto)) return bad(400, 'El Plan Parejas no se cobra con un link del panel: se compra en la web.');
  if (!c) return bad(400, 'Elige el plan y el paquete.');
  // El mes a mes cobraría sin fin hasta que alguien lo cancele: desde el panel solo 3 o 6 meses (Alejandro, 2026-11-06).
  if (c.duracion_meses === 1) return bad(400, 'El mes a mes no se cobra con suscripción desde el panel: elige 3 o 6 meses.');
  // La prueba interna de S/5 terminó (Joaquín, 2026-10-29): ya no se crean links de prueba.
  if (d.producto === PRODUCTO_PRUEBA) return bad(400, 'Ese plan ya no está disponible.');
  const pasarela = d.pasarela === 'culqi' ? 'culqi' : 'mercadopago';
  if (pasarela === 'culqi' && !culqiAbierto(env)) return bad(409, 'El pago con Culqi está apagado. Usa Mercado Pago.');
  if (env.SUSCRIPCIONES_ABIERTAS !== '1') return bad(400, 'El pago mensual todavía no está disponible.');
  const token = randomToken();
  const ahora = deps.ahora();
  const vence = new Date(ahora.getTime() + VENCE_DIAS * 86400000).toISOString();
  await sus.crear(deps.db, { id: crypto.randomUUID(), token: randomToken(), link_token_hash: await sha256Hex(token), vence_en: vence, nombre,
    producto: d.producto, duracion_meses: c.duracion_meses, cuota_centimos: c.cuota_centimos, precio_mes_centimos: c.precio_mes_centimos,
    precio_3m_centimos: c.precio_3m_centimos, estado: 'pendiente', creado_por: email, creado_en: ahora.toISOString(), pasarela });
  return json(200, { ok: true, url: `${siteUrl(env)}/suscribirse/?l=${token}`, vence_en: vence, titulo: c.titulo,
    cuota_centimos: c.cuota_centimos, precio_mes_centimos: c.precio_mes_centimos });
}

export async function handleEquipoSuscripciones(request, env, deps) {
  if (!['GET', 'POST'].includes(request.method)) return bad(405, 'Método no permitido');
  const acceso = await deps.acceso(request, env);
  if (!acceso.ok) return sinAcceso();
  if (request.method === 'POST') return crearLink(request, env, deps, acceso);
  const filtro = new URL(request.url).searchParams.get('filtro') || 'todas';
  if (!sus.FILTROS_SUSCRIPCION.includes(filtro)) return bad(400, 'Filtro inválido');
  return json(200, { ok: true, admin: acceso.admin === true, filas: (await sus.listar(deps.db, { filtro })).map(fila), conteos: await sus.conteos(deps.db) });
}

export async function handleEquipoSuscripcionPenalidad(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const acceso = await deps.acceso(request, env);
  if (!acceso.ok) return sinAcceso();
  const d = await readJson(request);
  if (typeof d.id !== 'string') return bad(400, 'Datos inválidos');
  const s = await sus.porId(deps.db, d.id);
  if (!s) return bad(404, 'No encontramos esa suscripción.');
  if (s.penalidad_estado !== 'pendiente') return bad(409, 'Esa suscripción no tiene una penalidad pendiente.');
  const ok = await sus.marcarPenalidadPagada(deps.db, { id: d.id, por: acceso.email, ahora: deps.ahora() });
  return ok ? json(200, { ok: true }) : bad(409, 'Esa suscripción no tiene una penalidad pendiente.');
}

// Respaldo manual si un aviso de Mercado Pago se perdió o llegó incompleto. Necesita deps.mp.
export async function handleEquipoSuscripcionSincronizar(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const acceso = await deps.acceso(request, env);
  if (!acceso.ok) return sinAcceso();
  if (acceso.admin !== true) return bad(403, 'Solo administradores.');
  const d = await readJson(request);
  if (typeof d.id !== 'string') return bad(400, 'Datos inválidos');
  const s = await sus.porId(deps.db, d.id);
  if (!s) return bad(404, 'No encontramos esa suscripción.');
  try {
    if (!(await sincronizarSuscripcion(deps, env, s))) return bad(409, `${nombrePasarela(s)} todavía no tiene una suscripción autorizada para este plan.`);
  } catch (e) {
    console.error('sincronizar suscripción', d.id, e);
    return bad(502, `No se pudo consultar ${nombrePasarela(s)}. Intenta de nuevo.`);
  }
  const f = await sus.porId(deps.db, d.id);
  return json(200, { ok: true, estado: f.estado, cobros_aprobados: f.cobros_aprobados });
}

// «Traspaso hecho»: la persona que sigue en un Plan Parejas ya autorizó su membresía nueva. Registra quién lo
// marcó. Necesita deps.mp.
export async function handleEquipoSuscripcionTraspaso(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const acceso = await deps.acceso(request, env);
  if (!acceso.ok) return sinAcceso();
  const d = await readJson(request);
  if (typeof d.id !== 'string') return bad(400, 'Datos inválidos');
  const s = await sus.porId(deps.db, d.id);
  if (!s) return bad(404, 'No encontramos esa suscripción.');
  const r = await traspasoHecho(deps, env, s, { por: acceso.email });
  return r.ok ? json(200, { ok: true }) : bad(r.status, r.error);
}
