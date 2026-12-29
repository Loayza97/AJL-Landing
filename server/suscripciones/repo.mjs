// Acceso a D1 de las suscripciones. Las reglas que no pueden fallar por concurrencia
// (webhook y página de regreso a la vez) van dentro de la misma sentencia o batch.
import { penalidadAlCancelar } from './calculo.mjs';

const COLUMNAS = ['id', 'token', 'link_token_hash', 'link_usado_en', 'vence_en', 'reserva_id', 'nombre', 'email', 'dni', 'whatsapp',
  'producto', 'duracion_meses', 'cuota_centimos', 'precio_mes_centimos', 'precio_3m_centimos', 'penalidad_centimos', 'mp_plan_id', 'mp_preapproval_id', 'estado', 'cobros_aprobados',
  'penalidad_estado', 'creado_por', 'acepto_condiciones_version', 'creado_en', 'personas', 'pasarela'];
const normalDni = (d) => String(d ?? '').replace(/[\s.-]+/g, '').toUpperCase();

export async function crear(db, s) {
  const fila = { cobros_aprobados: 0, penalidad_estado: 'no_aplica', ...s, dni: s.dni ? normalDni(s.dni) : null };
  const cols = COLUMNAS.filter((c) => fila[c] !== undefined);
  await db.prepare(`INSERT INTO suscripciones (${cols.join(', ')}, actualizado_en) VALUES (${cols.map((_, i) => `?${i + 1}`).join(', ')}, ?${cols.length + 1})`)
    .bind(...cols.map((c) => fila[c]), fila.creado_en).run();
}

const una = (campo) => (db, v) => db.prepare(`SELECT * FROM suscripciones WHERE ${campo} = ?1`).bind(v).first();
export const porId = una('id');
export const porToken = una('token');
export const porLinkHash = una('link_token_hash');
export const porPreapproval = una('mp_preapproval_id');
// La suscripción de una reserva es la madre: la hija de la persona 1 que salió comparte su reserva_id.
export const porReserva = (db, reservaId) => db.prepare('SELECT * FROM suscripciones WHERE reserva_id = ?1 AND pareja_de IS NULL').bind(reservaId).first();
export const porPlan = una('mp_plan_id');

// Los datos de contacto de un reintento de pago: la fila debe coincidir con lo enviado a Mercado Pago.
export const actualizarContacto = (db, id, { nombre, email, dni, whatsapp, ahora }) => db.prepare(
  "UPDATE suscripciones SET nombre = ?2, email = ?3, dni = ?4, whatsapp = ?5, actualizado_en = ?6 WHERE id = ?1 AND estado = 'pendiente'",
).bind(id, nombre, email, dni ? normalDni(dni) : null, whatsapp, ahora.toISOString()).run();

export const guardarPreapproval = (db, id, mpId, ahora) => db.prepare(
  'UPDATE suscripciones SET mp_preapproval_id = ?2, actualizado_en = ?3 WHERE id = ?1',
).bind(id, mpId, ahora.toISOString()).run();

// Un reintento de pago suelta el preapproval guardado (/pagar solo reintenta si no está autorizado y lo
// cancela): el que cuente será el que salga del plan nuevo.
// Cada plan queda también en suscripcion_planes, para reconocer después los cobros de uno reemplazado.
export async function guardarPlan(db, id, planId, ahora) {
  const a = ahora.toISOString();
  await db.batch([
    db.prepare(
      'UPDATE suscripciones SET mp_plan_id = ?2, mp_preapproval_id = NULL, actualizado_en = ?3 WHERE id = ?1',
    ).bind(id, planId, a),
    db.prepare('INSERT INTO suscripcion_planes (plan_id, suscripcion_id, creado_en) VALUES (?1, ?2, ?3) ON CONFLICT (plan_id) DO NOTHING').bind(planId, id, a),
  ]);
}

export async function contarPlanes(db, id) {
  const f = await db.prepare('SELECT COUNT(*) AS n FROM suscripcion_planes WHERE suscripcion_id = ?1').bind(id).first();
  return f?.n ?? 0;
}

// La suscripción a la que perteneció un plan (vigente o reemplazado).
export const suscripcionDePlan = (db, planId) => db.prepare(
  'SELECT s.* FROM suscripcion_planes p JOIN suscripciones s ON s.id = p.suscripcion_id WHERE p.plan_id = ?1',
).bind(planId).first();

// Cuándo creó la web un plan (null si es anterior a suscripcion_planes o no es nuestro).
export async function planCreadoEn(db, planId) {
  const f = await db.prepare('SELECT creado_en FROM suscripcion_planes WHERE plan_id = ?1').bind(planId).first();
  return f?.creado_en ?? null;
}

// Para el respaldo diario: las suscripciones que Mercado Pago sigue cobrando.
export async function activasConPreapproval(db) {
  const r = await db.prepare("SELECT * FROM suscripciones WHERE estado = 'activa' AND mp_preapproval_id IS NOT NULL ORDER BY creado_en").all();
  return r.results ?? [];
}

export async function estadoDeCobro(db, mpPaymentId) {
  return (await db.prepare('SELECT estado FROM suscripcion_cobros WHERE mp_payment_id = ?1').bind(mpPaymentId).first())?.estado ?? null;
}
export const cobroAprobado = async (db, mpPaymentId) => (await estadoDeCobro(db, mpPaymentId)) === 'approved';

// Culqi: el intento no cobró y ya no puede cobrar. Lo que salga de su plan se sigue reconociendo por suscripcion_planes.
export const soltarIntento = (db, id, ahora) => db.prepare(
  `UPDATE suscripciones SET mp_plan_id = NULL, mp_preapproval_id = NULL, actualizado_en = ?2 WHERE id = ?1 AND estado = 'pendiente' AND cobros_aprobados = 0`,
).bind(id, ahora.toISOString()).run();

// Asocia el preapproval que salió del plan solo si la fila todavía no tiene uno: si llegan dos
// preapprovals del mismo plan a la vez, gana uno y el otro queda como anómalo.
export async function asociarPreapproval(db, id, mpId, ahora) {
  const r = await db.prepare('UPDATE suscripciones SET mp_preapproval_id = ?2, actualizado_en = ?3 WHERE id = ?1 AND mp_preapproval_id IS NULL')
    .bind(id, mpId, ahora.toISOString()).run();
  return r.meta.changes === 1;
}

// El link sirve una vez y solo vigente; quien lo toma escribe sus datos en la misma sentencia.
export async function usarLink(db, { hash, nombre, email, dni, whatsapp, condicionesVersion, ahora }) {
  const a = ahora.toISOString();
  const r = await db.prepare(
    `UPDATE suscripciones SET link_usado_en = ?2, nombre = ?3, email = ?4, dni = ?5, whatsapp = ?6, acepto_condiciones_version = ?7, actualizado_en = ?2
     WHERE link_token_hash = ?1 AND link_usado_en IS NULL AND vence_en > ?2 AND estado = 'pendiente'`,
  ).bind(hash, a, nombre, email, dni ? normalDni(dni) : null, whatsapp, condicionesVersion).run();
  return r.meta.changes === 1;
}

// ─── Culqi mensual ───
// Un link de Culqi se puede volver a abrir mientras no cobre: los datos se guardan sin gastarlo, y `link_usado_en` es la
// marca del cobro (la toma un solo pedido; se suelta si se sabe que no cobró).
export async function prepararLink(db, { id, email, dni, whatsapp, condicionesVersion, ahora }) {
  const r = await db.prepare(
    `UPDATE suscripciones SET email = ?2, dni = ?3, whatsapp = ?4, acepto_condiciones_version = ?5, actualizado_en = ?6
     WHERE id = ?1 AND link_usado_en IS NULL AND vence_en > ?6 AND estado = 'pendiente'`,
  ).bind(id, email, normalDni(dni), whatsapp, condicionesVersion, ahora.toISOString()).run();
  return r.meta.changes === 1;
}
export async function tomarLink(db, id, ahora) {
  const r = await db.prepare("UPDATE suscripciones SET link_usado_en = ?2, actualizado_en = ?2 WHERE id = ?1 AND link_usado_en IS NULL AND vence_en > ?2 AND estado = 'pendiente'")
    .bind(id, ahora.toISOString()).run();
  return r.meta.changes === 1;
}
export const soltarLink = (db, id) => db.prepare("UPDATE suscripciones SET link_usado_en = NULL WHERE id = ?1 AND estado = 'pendiente'").bind(id).run();

// Marcas de un solo dueño, en sync_estado.
export async function tomarMarca(db, clave, ahora) {
  return (await db.prepare('INSERT INTO sync_estado (clave, valor) VALUES (?1, ?2) ON CONFLICT (clave) DO NOTHING').bind(clave, ahora.toISOString()).run()).meta.changes === 1;
}
export const soltarMarca = (db, clave) => db.prepare('DELETE FROM sync_estado WHERE clave = ?1').bind(clave).run();
export const hayMarca = async (db, clave) => Boolean(await db.prepare('SELECT 1 FROM sync_estado WHERE clave = ?1').bind(clave).first());

const lista = async (consulta) => (await consulta.all()).results;
export const linksCulqiSinResolver = (db, antesDe, limite) => lista(db.prepare(
  `SELECT * FROM suscripciones WHERE pasarela = 'culqi' AND estado = 'pendiente' AND reserva_id IS NULL AND link_usado_en < ?1 ORDER BY actualizado_en LIMIT ?2`,
).bind(antesDe, limite));
export const penalidadesCulqiSinResolver = (db, antesDe, limite) => lista(db.prepare(
  `SELECT s.*, k.valor AS desde FROM sync_estado k JOIN suscripciones s ON k.clave = 'pen_cobro:' || s.id WHERE k.valor < ?1 ORDER BY k.valor DESC LIMIT ?2`,
).bind(antesDe, limite));
export const culqiPorCobrar = (db, ahora, limite) => lista(db.prepare(
  `SELECT s.* FROM suscripciones s LEFT JOIN sus_proximo p ON p.clave = 's:' || s.id
   WHERE s.pasarela = 'culqi' AND s.estado = 'activa' AND s.mp_preapproval_id IS NOT NULL AND (p.fecha IS NULL OR p.fecha <= ?1) ORDER BY p.actualizado_en LIMIT ?2`,
).bind(ahora, limite));

// Un cobro aprobado suma una sola vez aunque llegue repetido o por dos caminos a la vez:
// el UPDATE solo pasa si ese pago todavía no figura como aprobado, en el mismo batch.
// contar = false: un cobro que no corresponde (tras la baja o de otro preapproval) queda registrado,
// con numero 0, sin sumar a los cobros del plan. pagoNuevoAprobado dice si esta llamada lo dejó aprobado.
// preapprovalId: solo suma si es el preapproval guardado. reclamar: si la suscripción sigue sin ningún cobro
// aprobado, el primer cobro aprobado de ese preapproval se queda con ella (el paciente pagó con otra tarjeta
// y Mercado Pago creó otro preapproval del mismo plan). Todo en el mismo UPDATE: si dos cobros compiten, gana uno.
export async function registrarCobro(db, { suscripcionId, mpPaymentId, preapprovalId = null, reclamar = false, cobroAutorizadoId = null, estado, montoCentimos, netoCentimos = null, metodo = null, detalle = null, ahora, contar = true }) {
  const a = ahora.toISOString();
  const aprobado = estado === 'approved';
  // Si el cobro se registró antes de tener pago (fila `ap-<id>`), esa fila pasa a llevar el id real del pago.
  if (cobroAutorizadoId && !mpPaymentId.startsWith('ap-')) {
    await db.prepare("UPDATE suscripcion_cobros SET mp_payment_id = ?1 WHERE mp_payment_id = ?2 AND suscripcion_id = ?3 AND estado <> 'approved' AND NOT EXISTS (SELECT 1 FROM suscripcion_cobros WHERE mp_payment_id = ?1)")
      .bind(mpPaymentId, `ap-${cobroAutorizadoId}`, suscripcionId).run();
  }
  const sumar = db.prepare(
    `UPDATE suscripciones SET cobros_aprobados = cobros_aprobados + 1, ultimo_cobro_en = ?3, actualizado_en = ?3,
       estado = CASE WHEN estado = 'pendiente' THEN 'activa' ELSE estado END,
       mp_preapproval_id = COALESCE(?5, mp_preapproval_id)
     WHERE id = ?1 AND ?4 = 1 AND NOT EXISTS (SELECT 1 FROM suscripcion_cobros WHERE mp_payment_id = ?2 AND estado = 'approved')
       AND (?5 IS NULL OR mp_preapproval_id IS NULL OR mp_preapproval_id = ?5 OR (?6 = 1 AND estado = 'pendiente' AND cobros_aprobados = 0))`,
  ).bind(suscripcionId, mpPaymentId, a, aprobado && contar ? 1 : 0, preapprovalId, reclamar ? 1 : 0);
  // numero 0 para el cobro que no cuenta: el de un preapproval que no es (o ya no es) el guardado.
  const guardar = db.prepare(
    `INSERT INTO suscripcion_cobros (id, suscripcion_id, mp_payment_id, numero, estado, monto_centimos, neto_centimos, metodo, creado_en, detalle)
     VALUES (?1, ?2, ?3, CASE WHEN ?10 = 1 AND (?11 IS NULL OR (SELECT COALESCE(mp_preapproval_id, ?11) FROM suscripciones WHERE id = ?2) = ?11)
       THEN (SELECT cobros_aprobados + ?9 FROM suscripciones WHERE id = ?2) ELSE 0 END, ?4, ?5, ?6, ?7, ?8, ?12)
     ON CONFLICT (mp_payment_id) DO UPDATE SET estado = excluded.estado, numero = excluded.numero,
       neto_centimos = COALESCE(excluded.neto_centimos, suscripcion_cobros.neto_centimos),
       detalle = COALESCE(excluded.detalle, suscripcion_cobros.detalle)
     WHERE suscripcion_cobros.estado <> 'approved'`,
  ).bind(crypto.randomUUID(), suscripcionId, mpPaymentId, estado, montoCentimos, netoCentimos, metodo, a, aprobado ? 0 : 1, contar ? 1 : 0, preapprovalId, detalle);
  const [res, reg] = await db.batch([sumar, guardar]);
  const { numero } = await db.prepare('SELECT numero FROM suscripcion_cobros WHERE mp_payment_id = ?1').bind(mpPaymentId).first();
  return { nuevoAprobado: res.meta.changes === 1, pagoNuevoAprobado: aprobado && reg.meta.changes === 1, numero };
}

export async function marcarTerminada(db, id, ahora) {
  const r = await db.prepare("UPDATE suscripciones SET estado = 'terminada', actualizado_en = ?2 WHERE id = ?1 AND estado = 'activa'")
    .bind(id, ahora.toISOString()).run();
  return r.meta.changes === 1;
}

// La penalidad se calcula con los cobros de este momento. Una penalidad ya pagada no se toca.
// Si un cobro entra entre la lectura y el UPDATE, se relee y se reintenta.
export async function cancelar(db, { id, motivo, ahora }) {
  for (let intento = 0; intento < 3; intento++) {
    const s = await porId(db, id);
    if (!s) return { cambio: false, penalidad_centimos: 0, penalidad_estado: 'no_aplica' };
    if (!['pendiente', 'activa'].includes(s.estado)) return { cambio: false, penalidad_centimos: s.penalidad_centimos, penalidad_estado: s.penalidad_estado };
    const pen = penalidadAlCancelar(s);
    const r = await db.prepare(
      `UPDATE suscripciones SET estado = ?2, motivo_cancelacion = ?3, cancelada_en = ?4, actualizado_en = ?4,
         penalidad_centimos = CASE WHEN penalidad_estado = 'pagada' THEN penalidad_centimos ELSE ?5 END,
         penalidad_estado = CASE WHEN penalidad_estado = 'pagada' THEN 'pagada' WHEN ?5 > 0 THEN 'pendiente' ELSE 'no_aplica' END
       WHERE id = ?1 AND estado IN ('pendiente', 'activa') AND cobros_aprobados = ?6`,
    ).bind(id, motivo === 'cobro_fallido' ? 'cobro_fallido' : 'cancelada', motivo, ahora.toISOString(), pen, s.cobros_aprobados).run();
    if (r.meta.changes === 1) {
      const f = await porId(db, id);
      return { cambio: true, penalidad_centimos: f.penalidad_centimos, penalidad_estado: f.penalidad_estado };
    }
  }
  throw new Error('cancelar: conflicto de concurrencia');
}

// Plan Parejas (cobro mensual): la persona que sale queda en una fila hija de la madre (pareja_de).
// Nace cancelada, con la reserva de quien sale, los datos de quien paga (de la madre), valores por persona,
// su propio token y los cobros de la madre en ese momento, congelados. Con penalidad, queda pendiente en el
// documento de quien paga (deudaPorDni la ve) y se paga con el flujo pen-<id> de siempre.
// Solo entra si la madre sigue activa con las dos personas, con los mismos cobros que se usaron para la
// penalidad, y si esa persona no salió ya.
export const crearHija = (db, { madreId, id, token, reservaId, cobros, cuota, precioMes, precio3m, penalidad, ahora }) => db.prepare(
  `INSERT INTO suscripciones (id, token, reserva_id, nombre, email, dni, whatsapp, producto, duracion_meses, cuota_centimos, precio_mes_centimos,
     precio_3m_centimos, penalidad_centimos, estado, cobros_aprobados, cancelada_en, motivo_cancelacion, penalidad_estado, creado_por,
     acepto_condiciones_version, creado_en, actualizado_en, personas, pareja_de, pasarela)
   SELECT ?1, ?2, ?3, nombre, email, dni, whatsapp, producto, duracion_meses, ?4, ?5, ?6, ?7, 'cancelada', cobros_aprobados, ?8, 'paciente_boton',
     CASE WHEN ?7 > 0 THEN 'pendiente' ELSE 'no_aplica' END, creado_por, acepto_condiciones_version, ?8, ?8, 1, id, pasarela
   FROM suscripciones WHERE id = ?9 AND estado = 'activa' AND personas = 2 AND cobros_aprobados = ?10
     AND NOT EXISTS (SELECT 1 FROM suscripciones WHERE pareja_de = ?9 AND reserva_id = ?3)`,
).bind(id, token, reservaId, cuota, precioMes, precio3m, penalidad, ahora.toISOString(), madreId, cobros);

// La salida de una persona, en un solo batch: la hija y la madre a valores por persona (personas = 1). La
// madre solo cambia si la hija entró. Una penalidad cotizada antes en la madre (la de las dos) se borra, para
// que un pago viejo por ese monto no la dé por pagada. Devuelve false si no entró (otra salida o un cobro ganó).
// traspasoLimite: la salida va por traspaso (la otra persona pasa a una membresía propia): la madre queda además con
// traspaso_estado 'pendiente' y ese límite; traspasoExplicito: lo pidió quien paga (solo ese suma la penalidad de
// quien seguía si vence).
export async function salidaDeUno(db, h) {
  const [res] = await db.batch([
    crearHija(db, h),
    db.prepare(
      `UPDATE suscripciones SET cuota_centimos = ?2, precio_mes_centimos = ?3, precio_3m_centimos = ?4, personas = 1, actualizado_en = ?5,
         penalidad_centimos = CASE WHEN penalidad_estado = 'pagada' THEN penalidad_centimos ELSE 0 END,
         traspaso_estado = CASE WHEN ?7 IS NULL THEN traspaso_estado ELSE 'pendiente' END, traspaso_limite = COALESCE(?7, traspaso_limite),
         traspaso_explicito = CASE WHEN ?7 IS NULL THEN traspaso_explicito ELSE ?8 END
       WHERE id = ?1 AND personas = 2 AND EXISTS (SELECT 1 FROM suscripciones WHERE id = ?6 AND pareja_de = ?1)`,
    ).bind(h.madreId, h.cuota, h.precioMes, h.precio3m, h.ahora.toISOString(), h.id, h.traspasoLimite ?? null, h.traspasoExplicito ? 1 : 0),
  ]);
  return res.meta.changes === 1;
}

// «Traspaso hecho»: la persona que sigue ya autorizó su membresía nueva y la original se cancela sin penalidad.
export async function cerrarTraspaso(db, { id, por, ahora }) {
  const r = await db.prepare(
    `UPDATE suscripciones SET estado = 'cancelada', motivo_cancelacion = 'equipo', cancelada_en = ?2, actualizado_en = ?2,
       penalidad_centimos = CASE WHEN penalidad_estado = 'pagada' THEN penalidad_centimos ELSE 0 END,
       penalidad_estado = CASE WHEN penalidad_estado = 'pagada' THEN 'pagada' ELSE 'no_aplica' END,
       traspaso_estado = 'hecho', traspaso_marcado_por = ?3
     WHERE id = ?1 AND traspaso_estado = 'pendiente' AND estado = 'activa'`,
  ).bind(id, ahora.toISOString(), por).run();
  return r.meta.changes === 1;
}

// Traspaso vencido: la original se cancela con la penalidad de quien seguía (cotizada con los cobros de ahora) si el
// traspaso fue explícito, o con 0 si fue implícito (vencerTraspasos decide el monto). Se guarda como paciente_boton
// (el panel muestra «Traspaso vencido»). Solo una vez (traspaso_estado 'pendiente').
export async function vencerTraspaso(db, { id, penalidad, cobros, ahora }) {
  const r = await db.prepare(
    `UPDATE suscripciones SET estado = 'cancelada', motivo_cancelacion = 'paciente_boton', cancelada_en = ?2, actualizado_en = ?2,
       penalidad_centimos = CASE WHEN penalidad_estado = 'pagada' THEN penalidad_centimos ELSE ?3 END,
       penalidad_estado = CASE WHEN penalidad_estado = 'pagada' THEN 'pagada' WHEN ?3 > 0 THEN 'pendiente' ELSE 'no_aplica' END,
       traspaso_estado = 'vencido'
     WHERE id = ?1 AND traspaso_estado = 'pendiente' AND estado = 'activa' AND cobros_aprobados = ?4`,
  ).bind(id, ahora.toISOString(), penalidad, cobros).run();
  return r.meta.changes === 1;
}

export async function traspasosVencidos(db, ahora, limite = 3) {
  const { results } = await db.prepare(
    "SELECT * FROM suscripciones WHERE traspaso_estado = 'pendiente' AND estado = 'activa' AND traspaso_limite <= ?1 ORDER BY traspaso_limite LIMIT ?2",
  ).bind(ahora.toISOString(), limite).all();
  return results;
}

export async function hijasDe(db, madreId) {
  const { results } = await db.prepare('SELECT * FROM suscripciones WHERE pareja_de = ?1 ORDER BY creado_en').bind(madreId).all();
  return results;
}

export const cotizarPenalidad = (db, id, monto, ahora) => db.prepare(
  "UPDATE suscripciones SET penalidad_centimos = ?2, actualizado_en = ?3 WHERE id = ?1 AND penalidad_estado <> 'pagada'",
).bind(id, monto, ahora.toISOString()).run();

export async function marcarPenalidadPagada(db, { id, mpPaymentId = null, por = null, ahora }) {
  const r = await db.prepare(
    `UPDATE suscripciones SET penalidad_estado = 'pagada', penalidad_mp_payment_id = ?2, penalidad_marcada_por = ?3, actualizado_en = ?4
     WHERE id = ?1 AND penalidad_estado <> 'pagada'`,
  ).bind(id, mpPaymentId, por, ahora.toISOString()).run();
  return r.meta.changes === 1;
}

// Toma el turno del aviso de deuda: solo pasa si no se avisó en las últimas 24 h.
export async function tomarAvisoDeuda(db, id, ahora) {
  const r = await db.prepare(
    'UPDATE suscripciones SET aviso_deuda_en = ?2 WHERE id = ?1 AND (aviso_deuda_en IS NULL OR aviso_deuda_en <= ?3)',
  ).bind(id, ahora.toISOString(), new Date(ahora.getTime() - 24 * 3600000).toISOString()).run();
  return r.meta.changes === 1;
}

export const deudaPorDni = (db, dni) => db.prepare(
  "SELECT * FROM suscripciones WHERE dni = ?1 AND penalidad_estado = 'pendiente' ORDER BY cancelada_en DESC LIMIT 1",
).bind(normalDni(dni)).first();

const FILTROS = {
  // Las pendientes que ya autorizaron en Mercado Pago (tienen preapproval) sí se listan:
  // esperan el primer cobro y el equipo puede sincronizarlas.
  todas: "(estado <> 'pendiente' OR mp_preapproval_id IS NOT NULL)",
  activas: "estado = 'activa'",
  terminan: "estado = 'activa' AND duracion_meses > 1 AND cobros_aprobados = duracion_meses - 1",
  fallido: "estado = 'cobro_fallido'",
  penalidad: "penalidad_estado = 'pendiente'",
  traspaso: "estado = 'activa' AND traspaso_estado = 'pendiente'",
  canceladas: "estado IN ('cancelada', 'cobro_fallido')",
};
export const FILTROS_SUSCRIPCION = Object.keys(FILTROS);

export async function listar(db, { filtro }) {
  if (!Object.hasOwn(FILTROS, filtro)) throw new Error('filtro inválido');
  // Lo que nos dejó Mercado Pago en el último cobro aprobado, tras su comisión (2026-11-05).
  const ultimo = (campo) => `(SELECT c.${campo} FROM suscripcion_cobros c WHERE c.suscripcion_id = suscripciones.id AND c.estado = 'approved'
    ORDER BY c.creado_en DESC LIMIT 1)`;
  const { results } = await db.prepare(`SELECT suscripciones.*, ${ultimo('neto_centimos')} AS neto_ultimo_centimos, ${ultimo('monto_centimos')} AS cobrado_ultimo_centimos,
    (SELECT cl.nombre FROM reservas r JOIN clientes cl ON cl.id = r.cliente_id WHERE r.id = suscripciones.reserva_id AND suscripciones.pareja_de IS NOT NULL) AS persona_nombre
    FROM suscripciones WHERE ${FILTROS[filtro]} ORDER BY actualizado_en DESC LIMIT 200`).all();
  return results;
}

export async function conteos(db) {
  const fila = await db.prepare(`SELECT ${Object.entries(FILTROS).map(([k, w]) => `SUM(CASE WHEN ${w} THEN 1 ELSE 0 END) AS ${k}`).join(', ')} FROM suscripciones`).first();
  return Object.fromEntries(Object.keys(FILTROS).map((k) => [k, fila?.[k] ?? 0]));
}
