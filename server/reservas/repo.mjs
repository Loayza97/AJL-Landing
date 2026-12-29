// Acceso a D1. Las reglas que no pueden fallar por concurrencia las impone la
// propia base: índices únicos parciales (hora del consultorio y de cada
// nutricionista), el cruce de horarios (CRUCE) y el tope dentro de la misma
// sentencia que inserta. Los topes del día (del equipo y por nutricionista) son
// parámetros: los mismos que usa el motor, de resolverDia (config-disponibilidad.mjs).

import { fechaLima } from './tiempo.mjs';
import { RETENCION_MAX_MIN, RETENCION_TRANSFERENCIA_MIN, RETENCION_TRANSFERENCIA_TOPE_MIN } from './constantes.mjs';

const ACTIVOS = "('apartada', 'pagando', 'confirmada')";
const UNIQUE = /UNIQUE constraint failed/i;
const MIN = 60000;

// Minutos ya tomados ese día por citas activas (web y links): el tope diario se
// compara con esto dentro de la misma sentencia que escribe.
export const MINUTOS_DIA = (fecha, excluir = null) => `(SELECT COALESCE(SUM(COALESCE(duracion_min, 60)), 0) FROM reservas
  WHERE fecha_lima = ${fecha} AND estado IN ${ACTIVOS}${excluir ? ` AND id <> ${excluir}` : ''})`;

// Tope por nutricionista (2026-10-23): sus minutos activos de ese día más la cita
// nueva no pasan de `tope`, un parámetro (?N) con dia.topeNutriMin de esa fecha.
// El alias m deja referirse a la fila de afuera (reservas.*) en los UPDATE.
export const NUTRI_CON_CUPO = ({ fecha, nutri, dur, tope, excluir = null }) => `(SELECT COALESCE(SUM(COALESCE(m.duracion_min, 60)), 0) FROM reservas m
  WHERE m.fecha_lima = ${fecha} AND m.nutricionista_id = ${nutri} AND m.estado IN ${ACTIVOS}${excluir ? ` AND m.id <> ${excluir}` : ''})
  + ${dur} <= ${tope}`;

// Sin los topes del día no se escribe: un valor por defecto podría vender de más.
export function exigirTopes(a) {
  for (const clave of ['tope', 'topeNutri']) {
    if (!Number.isFinite(a[clave])) throw new Error(`${clave} del día requerido`);
  }
}

const FIN = (col) => `COALESCE(${col}.fin_utc, strftime('%Y-%m-%dT%H:%M:%SZ', ${col}.inicio_utc, '+60 minutes'))`;

// Otra cita activa que se cruza con [ini, fin): de la misma nutricionista o, si
// las dos son presenciales, en el único consultorio. Cada argumento es un
// parámetro (?N) o una columna. Va dentro de la misma sentencia que escribe:
// D1 corre las sentencias en serie, así que nadie se cuela entre medio.
// La cota «un día atrás» deja usar el índice reservas_cruce: una cita dura pocas
// horas, así que las de más de un día antes no pueden cruzarse.
// `pareja` (opcional): excluye también las filas de esa pareja (las dos citas del bloque no se cruzan entre sí).
export const CRUCE = ({ ini, fin, nutri, modalidad, excluir, pareja = null }) => `EXISTS (SELECT 1 FROM reservas o
  WHERE o.id <> ${excluir}${pareja ? ` AND (o.pareja_id IS NULL OR o.pareja_id <> ${pareja})` : ''} AND o.estado IN ${ACTIVOS}
    AND o.inicio_utc < ${fin} AND ${FIN('o')} > ${ini}
    AND o.inicio_utc > strftime('%Y-%m-%dT%H:%M:%SZ', ${ini}, '-1 day')
    AND (o.nutricionista_id = ${nutri} OR (${modalidad} = 'presencial' AND o.modalidad = 'presencial')))`;

// ¿Hay cruce para esta cita? Se pregunta solo cuando una escritura no entró,
// para distinguir «ocupada» de «tope».
export async function hayCruce(db, { id, nutri, inicio, modalidad, fin, pareja = null }) {
  const { c } = await db.prepare(`SELECT ${CRUCE({ ini: '?3', fin: '?5', nutri: '?2', modalidad: '?4', excluir: '?1', pareja: pareja ? '?6' : null })} AS c`)
    .bind(id, nutri, inicio, modalidad, fin, ...(pareja ? [pareja] : [])).first();
  return Boolean(c);
}

const finIso = (inicio, min) => new Date(Date.parse(inicio) + min * MIN).toISOString().replace('.000Z', 'Z');

export const expirar = (db, ahoraIso) => db.prepare(
  `UPDATE reservas SET estado = 'expirada', actualizado_en = ?1
   WHERE estado IN ('apartada', 'pagando') AND retencion_hasta < ?1`,
).bind(ahoraIso);

// link_plan y link_cita: el evento del calendario los muestra (evento-equipo.mjs).
const CON_CLIENTE = `SELECT r.*, c.nombre, c.whatsapp, c.email, c.dni, c.nombres, c.apellido_paterno, c.apellido_materno, c.fecha_nacimiento, c.tipo_documento,
  c.paciente_es_pagador, c.pagador_nombres, c.pagador_apellido_paterno, c.pagador_apellido_materno, c.pagador_tipo_documento,
  c.pagador_documento, c.pagador_email, c.pagador_whatsapp,
  l.plan AS link_plan, l.cita AS link_cita
  FROM reservas r LEFT JOIN clientes c ON c.id = r.cliente_id LEFT JOIN links_agenda l ON l.id = r.link_id`;

// Antiabuso: nadie aparta más de N horas a la vez sin pagar. Una pareja son dos
// filas con el mismo pareja_id y cuenta como una sola retención.
async function sobreElLimite(db, huella, ahoraIso, max = 2) {
  if (!huella) return false;
  const { n } = await db.prepare(
    `SELECT COUNT(DISTINCT COALESCE(pareja_id, id)) AS n FROM reservas
     WHERE huella = ?1 AND estado IN ('apartada', 'pagando') AND retencion_hasta >= ?2`,
  ).bind(huella, ahoraIso).first();
  return n >= (max ?? 2);
}

export async function crearRetencion(db, r) {
  exigirTopes(r);
  const ahoraIso = r.ahora.toISOString();
  const hasta = new Date(r.ahora.getTime() + (r.minutos ?? 15) * MIN).toISOString();
  const huella = r.huella ?? null;
  if (await sobreElLimite(db, huella, ahoraIso, r.maxRetenciones)) return { ok: false, motivo: 'limite' };
  const duracion = r.duracion_min ?? 60;
  const fin = finIso(r.inicio_utc, duracion);
  const insertar = db.prepare(
    `INSERT INTO reservas (id, token, producto, duracion_meses, monto_centimos, peso_tope, nutricionista_id,
       inicio_utc, fecha_lima, modalidad, estado, retencion_hasta, huella, creado_en, actualizado_en, variante, fin_utc, duracion_min, forma_pago, pasarela)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'apartada', ?11, ?14, ?12, ?12, ?15, ?16, ?17, ?18, ?20
     WHERE ${MINUTOS_DIA('?9')} + ?17 <= ?13
       AND ${NUTRI_CON_CUPO({ fecha: '?9', nutri: '?7', dur: '?17', tope: '?19' })}
       AND NOT ${CRUCE({ ini: '?8', fin: '?16', nutri: '?7', modalidad: '?10', excluir: '?1' })}`,
  ).bind(r.id, r.token, r.producto, r.duracion_meses, r.monto_centimos, r.peso_tope, r.nutricionista_id,
    r.inicio_utc, r.fecha_lima, r.modalidad, hasta, ahoraIso, r.tope, huella, r.variante ?? null, fin, duracion, r.forma_pago ?? 'completo',
    r.topeNutri, r.pasarela ?? 'mercadopago');
  try {
    const [, res] = await db.batch([expirar(db, ahoraIso), insertar]);
    if (res.meta.changes === 0) {
      const ocupada = await hayCruce(db, { id: r.id, nutri: r.nutricionista_id, inicio: r.inicio_utc, modalidad: r.modalidad, fin });
      return { ok: false, motivo: ocupada ? 'ocupada' : 'tope' };
    }
    return { ok: true, retencion_hasta: hasta };
  } catch (e) {
    if (UNIQUE.test(String(e?.message))) return { ok: false, motivo: 'ocupada' };
    throw e;
  }
}

// Plan Parejas: las dos citas seguidas del bloque se apartan enteras o ninguna.
// Un solo batch (una transacción en D1): expirar; insertar A solo si el bloque
// entero [a.inicio, a.inicio + minutosBloque) está libre y los topes del día
// aguantan minutosBloque; insertar B solo si A entró. A ya revisó el cruce y los
// topes de las dos horas, así que B no repite la guarda. Si aun así un índice
// único salta en B, el batch entero se deshace y se responde «ocupada».
// a y b: la forma de la r de crearRetencion, más pareja_id (= a.id) y pareja_orden.
export async function crearRetencionPareja(db, { a, b, huella = null, maxRetenciones, minutosBloque, ahora, tope, topeNutri, minutos }) {
  exigirTopes({ tope, topeNutri });
  if (!Number.isFinite(minutosBloque) || minutosBloque <= 0) throw new Error('minutosBloque requerido');
  const ahoraIso = ahora.toISOString();
  const hasta = new Date(ahora.getTime() + (minutos ?? 15) * MIN).toISOString();
  if (await sobreElLimite(db, huella, ahoraIso, maxRetenciones)) return { ok: false, motivo: 'limite' };
  const finBloque = finIso(a.inicio_utc, minutosBloque);
  const COLS = `(id, token, producto, duracion_meses, monto_centimos, peso_tope, nutricionista_id,
       inicio_utc, fecha_lima, modalidad, estado, retencion_hasta, huella, creado_en, actualizado_en, variante, fin_utc, duracion_min, forma_pago,
       pareja_id, pareja_orden, pasarela)`;
  const VALORES = `SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'apartada', ?11, ?12, ?13, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20`;
  const valores = (r) => {
    const duracion = r.duracion_min ?? 60;
    return [r.id, r.token, r.producto, r.duracion_meses, r.monto_centimos, r.peso_tope, r.nutricionista_id,
      r.inicio_utc, r.fecha_lima, r.modalidad, hasta, huella, ahoraIso, r.variante ?? null, finIso(r.inicio_utc, duracion), duracion,
      r.forma_pago ?? 'completo', r.pareja_id, r.pareja_orden, r.pasarela ?? 'mercadopago'];
  };
  const insertarA = db.prepare(
    `INSERT INTO reservas ${COLS}
     ${VALORES}
     WHERE ${MINUTOS_DIA('?9')} + ?21 <= ?22
       AND ${NUTRI_CON_CUPO({ fecha: '?9', nutri: '?7', dur: '?21', tope: '?23' })}
       AND NOT ${CRUCE({ ini: '?8', fin: '?24', nutri: '?7', modalidad: '?10', excluir: '?1' })}`,
  ).bind(...valores(a), minutosBloque, tope, topeNutri, finBloque);
  const insertarB = db.prepare(
    `INSERT INTO reservas ${COLS}
     ${VALORES}
     WHERE EXISTS (SELECT 1 FROM reservas WHERE id = ?21)`,
  ).bind(...valores(b), a.id);
  try {
    const [, resA, resB] = await db.batch([expirar(db, ahoraIso), insertarA, insertarB]);
    if (resA.meta.changes === 0) {
      const ocupada = await hayCruce(db, { id: a.id, nutri: a.nutricionista_id, inicio: a.inicio_utc, modalidad: a.modalidad, fin: finBloque });
      return { ok: false, motivo: ocupada ? 'ocupada' : 'tope' };
    }
    // A entró y B depende solo de que A exista: no debería quedar sin B. Si pasara, se suelta A.
    if (resB.meta.changes !== 1) {
      await db.prepare(`UPDATE reservas SET estado = 'expirada', huella = NULL, actualizado_en = ?2 WHERE id = ?1`).bind(a.id, ahoraIso).run();
      throw new Error('pareja: la reserva 2 no se insertó');
    }
    return { ok: true, retencion_hasta: hasta };
  } catch (e) {
    if (UNIQUE.test(String(e?.message))) return { ok: false, motivo: 'ocupada' };
    throw e;
  }
}

export async function reservasActivasEntre(db, desde, hasta, ahora) {
  const { results } = await db.prepare(
    `SELECT id, inicio_utc, fin_utc, duracion_min, fecha_lima, nutricionista_id, modalidad, peso_tope, estado FROM reservas
     WHERE fecha_lima >= ?1 AND fecha_lima < ?2
       AND (estado = 'confirmada' OR (estado IN ('apartada', 'pagando') AND retencion_hasta >= ?3))`,
  ).bind(desde, hasta, ahora.toISOString()).all();
  return results;
}

export const reservaPorToken = (db, token) => db.prepare(`${CON_CLIENTE} WHERE r.token = ?1`).bind(token).first();
export const reservaPorId = (db, id) => db.prepare(`${CON_CLIENTE} WHERE r.id = ?1`).bind(id).first();

// Hasta cuándo se guarda la hora al pasar a «pagando». Mercado Pago: 30 min desde que se apartó (o
// lo que quedaba de una transferencia empezada, que no se acorta). Transferencia (21-dic-2026): 2 horas
// desde ahora, con tope desde que se apartó; si ya la había elegido, el plazo no se renueva.
export function plazoDePago(reserva, ahora, transferencia = false) {
  const creado = Date.parse(reserva.creado_en);
  const yaTransferencia = reserva.forma_pago === 'transferencia' && reserva.retencion_hasta;
  if (transferencia) {
    if (yaTransferencia) return reserva.retencion_hasta;
    return new Date(Math.min(ahora.getTime() + RETENCION_TRANSFERENCIA_MIN * MIN, creado + RETENCION_TRANSFERENCIA_TOPE_MIN * MIN)).toISOString();
  }
  const previa = yaTransferencia ? Date.parse(reserva.retencion_hasta) : 0;
  return new Date(Math.max(creado + RETENCION_MAX_MIN * MIN, previa)).toISOString();
}

// forma_pago al pasar a «pagando»: la transferencia la marca; pagar con Mercado Pago después de elegir
// transferencia la devuelve a 'completo'; el mensual no cambia. ?F es 1 si es transferencia.
const FORMA_AL_PAGAR = (f) => `forma_pago = CASE WHEN ${f} = 1 THEN 'transferencia' WHEN forma_pago = 'transferencia' THEN 'completo' ELSE forma_pago END`;
// La transferencia es solo del pago completo: una reserva mensual no pasa.
const NO_MENSUAL_SI_TRANSF = (f, col = 'forma_pago') => `(${f} = 0 OR COALESCE(${col}, 'completo') <> 'mensual')`;

// La forma de pago se elige al pagar (Alejandro, 22-dic-2026): mientras la reserva sigue solo apartada se
// puede cambiar entre 'completo' y 'mensual', con su monto. ids: la reserva, o las dos de una pareja (cada
// fila con su mitad); cambian todas o ninguna. Con el pago ya empezado («pagando») no cambia nada: una
// preferencia o una suscripción de Mercado Pago abierta con el monto anterior podría pagarse después.
// Devuelve si cambió.
export async function fijarForma(db, { ids, forma, montoCentimos, ahora }) {
  if (!Array.isArray(ids) || !ids.length || !['completo', 'mensual'].includes(forma) || !Number.isInteger(montoCentimos) || montoCentimos <= 0) {
    throw new Error('fijarForma: reservas, forma o monto inválidos');
  }
  const marcas = ids.map((_, i) => `?${i + 4}`).join(', ');
  const res = await db.prepare(
    `UPDATE reservas SET forma_pago = ?1, monto_centimos = ?2, actualizado_en = ?3
     WHERE id IN (${marcas})
       AND (SELECT COUNT(*) FROM reservas WHERE id IN (${marcas}) AND estado = 'apartada' AND retencion_hasta >= ?3) = ${ids.length}`,
  ).bind(forma, montoCentimos, ahora.toISOString(), ...ids).run();
  return res.meta.changes === ids.length;
}

// pagador: quien paga (va a Mercado Pago); paraMi: es el mismo paciente. Sin pagador (llamadas viejas), quien paga es el paciente.
// transferencia: en vez de Mercado Pago, paga por transferencia y manda el comprobante (forma_pago 'transferencia').
export async function guardarDatosYPagar(db, { reserva, cliente, pagador = null, paraMi = true, condicionesVersion, novedades, ahora, transferencia = false }) {
  const ahoraIso = ahora.toISOString();
  const hasta = plazoDePago(reserva, ahora, transferencia);
  const clienteId = reserva.cliente_id || crypto.randomUUID();
  const c = cliente;
  const g = pagador ?? { nombres: c.nombres, apellido_paterno: c.apellido_paterno, apellido_materno: c.apellido_materno,
    tipo_documento: c.tipo_documento, documento: c.dni, email: c.email, whatsapp: c.whatsapp, fecha_nacimiento: c.fecha_nacimiento };
  const campos = [c.nombre ?? null, c.whatsapp ?? null, c.email ?? null, c.dni ?? null, c.nombres ?? null, c.apellido_paterno ?? null, c.apellido_materno ?? null,
    c.fecha_nacimiento ?? null, c.tipo_documento ?? null];
  const deQuienPaga = [paraMi ? 1 : 0, g.nombres ?? null, g.apellido_paterno ?? null, g.apellido_materno ?? null, g.tipo_documento ?? null,
    g.documento ?? null, g.email ?? null, g.whatsapp ?? null, g.fecha_nacimiento ?? null];
  // La ficha solo se escribe si la reserva todavía se puede pagar (la misma
  // condición que el UPDATE de abajo): con el token de una cita confirmada o
  // vencida no se reescriben los datos del paciente.
  const pagable = `EXISTS (SELECT 1 FROM reservas WHERE id = ?12 AND estado IN ('apartada', 'pagando') AND retencion_hasta >= ?11 AND cobro_en IS NULL)`;
  const guardarCliente = reserva.cliente_id
    ? db.prepare(`UPDATE clientes SET nombre = ?2, whatsapp = ?3, email = ?4, dni = ?5, nombres = ?6,
        apellido_paterno = ?7, apellido_materno = ?8, fecha_nacimiento = ?9, tipo_documento = ?10, paciente_es_pagador = ?13,
        pagador_nombres = ?14, pagador_apellido_paterno = ?15, pagador_apellido_materno = ?16, pagador_tipo_documento = ?17,
        pagador_documento = ?18, pagador_email = ?19, pagador_whatsapp = ?20, pagador_fecha_nacimiento = ?21 WHERE id = ?1 AND ${pagable}`)
      .bind(clienteId, ...campos, ahoraIso, reserva.id, ...deQuienPaga)
    : db.prepare(`INSERT INTO clientes (id, nombre, whatsapp, email, dni, nombres, apellido_paterno, apellido_materno,
        fecha_nacimiento, tipo_documento, creado_en, paciente_es_pagador, pagador_nombres, pagador_apellido_paterno,
        pagador_apellido_materno, pagador_tipo_documento, pagador_documento, pagador_email, pagador_whatsapp, pagador_fecha_nacimiento)
        SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21 WHERE ${pagable}`)
      .bind(clienteId, ...campos, ahoraIso, reserva.id, ...deQuienPaga);
  const actualizar = db.prepare(
    `UPDATE reservas SET cliente_id = ?1, estado = 'pagando', retencion_hasta = ?2,
       acepto_condiciones_version = ?3, novedades_optin = ?4, actualizado_en = ?5, ${FORMA_AL_PAGAR('?7')}
     WHERE id = ?6 AND estado IN ('apartada', 'pagando') AND retencion_hasta >= ?5 AND cobro_en IS NULL AND ${NO_MENSUAL_SI_TRANSF('?7')}`,
  ).bind(clienteId, hasta, condicionesVersion, novedades ? 1 : 0, ahoraIso, reserva.id, transferencia ? 1 : 0);
  const [, res] = await db.batch([guardarCliente, actualizar]);
  if (res.meta.changes === 0) return { ok: false, motivo: 'vencida' };
  return { ok: true, retencion_hasta: hasta };
}

// Las dos reservas de una pareja (con su cliente), la 1 primero.
export async function reservasDePareja(db, parejaId) {
  const { results } = await db.prepare(`${CON_CLIENTE} WHERE r.pareja_id = ?1 ORDER BY r.pareja_orden`).bind(parejaId).all();
  return results;
}

// Plan Parejas: datos de los dos pacientes y paso a «pagando», en un solo batch. a y b: las filas de
// las reservas 1 y 2; pacientes: [cliente1, cliente2] (la forma de validarDatos). Cada cliente lleva
// los datos de quien paga; paciente_es_pagador solo en la fila del paciente que paga (ninguna si paga
// otra persona). Las dos reservas quedan con el mismo retencion_hasta (así B no vence mientras se paga
// A), y novedades_optin solo en la reserva de quien paga, si es paciente. Todo se escribe solo si las
// dos siguen pagables; si no, nada, y devuelve false.
// transferencia: como en guardarDatosYPagar, las dos quedan con forma_pago 'transferencia' y el plazo de 2 horas.
export async function guardarDatosPareja(db, { a, b, pacientes, pagador, quienPaga, condicionesVersion, novedades, ahora, transferencia = false }) {
  const ahoraIso = ahora.toISOString();
  const hasta = plazoDePago(a, ahora, transferencia);
  const g = pagador;
  const ids = [a.cliente_id || crypto.randomUUID(), b.cliente_id || crypto.randomUUID()];
  // ?1 a.id, ?2 b.id, ?3 ahora: las dos en ('apartada', 'pagando') y sin vencer.
  const pagables = `(SELECT COUNT(*) FROM reservas WHERE id IN (?1, ?2) AND estado IN ('apartada', 'pagando') AND retencion_hasta >= ?3 AND cobro_en IS NULL) = 2`;
  const guardarCliente = (reserva, clienteId, c, esPagador) => {
    const valores = [a.id, b.id, ahoraIso, clienteId, c.nombre ?? null, c.whatsapp ?? null, c.email ?? null, c.dni ?? null, c.nombres ?? null,
      c.apellido_paterno ?? null, c.apellido_materno ?? null, c.fecha_nacimiento ?? null, c.tipo_documento ?? null, esPagador ? 1 : 0,
      g.nombres ?? null, g.apellido_paterno ?? null, g.apellido_materno ?? null, g.tipo_documento ?? null, g.documento ?? null,
      g.email ?? null, g.whatsapp ?? null, g.fecha_nacimiento ?? null];
    return (reserva.cliente_id
      ? db.prepare(`UPDATE clientes SET nombre = ?5, whatsapp = ?6, email = ?7, dni = ?8, nombres = ?9, apellido_paterno = ?10,
          apellido_materno = ?11, fecha_nacimiento = ?12, tipo_documento = ?13, paciente_es_pagador = ?14, pagador_nombres = ?15,
          pagador_apellido_paterno = ?16, pagador_apellido_materno = ?17, pagador_tipo_documento = ?18, pagador_documento = ?19,
          pagador_email = ?20, pagador_whatsapp = ?21, pagador_fecha_nacimiento = ?22 WHERE id = ?4 AND ${pagables}`)
      : db.prepare(`INSERT INTO clientes (id, nombre, whatsapp, email, dni, nombres, apellido_paterno, apellido_materno,
          fecha_nacimiento, tipo_documento, creado_en, paciente_es_pagador, pagador_nombres, pagador_apellido_paterno,
          pagador_apellido_materno, pagador_tipo_documento, pagador_documento, pagador_email, pagador_whatsapp, pagador_fecha_nacimiento)
          SELECT ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?3, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22 WHERE ${pagables}`)
    ).bind(...valores);
  };
  const novedadesA = novedades && quienPaga === 'p1' ? 1 : 0;
  const novedadesB = novedades && quienPaga === 'p2' ? 1 : 0;
  const actualizar = db.prepare(
    `UPDATE reservas SET cliente_id = CASE id WHEN ?1 THEN ?4 ELSE ?5 END, estado = 'pagando', retencion_hasta = ?6,
       acepto_condiciones_version = ?7, novedades_optin = CASE id WHEN ?1 THEN ?8 ELSE ?9 END, actualizado_en = ?3, ${FORMA_AL_PAGAR('?10')}
     WHERE id IN (?1, ?2) AND ${pagables} AND ${NO_MENSUAL_SI_TRANSF('?10')}`,
  ).bind(a.id, b.id, ahoraIso, ids[0], ids[1], hasta, condicionesVersion, novedadesA, novedadesB, transferencia ? 1 : 0);
  const [, , res] = await db.batch([
    guardarCliente(a, ids[0], pacientes[0], quienPaga === 'p1'),
    guardarCliente(b, ids[1], pacientes[1], quienPaga === 'p2'),
    actualizar,
  ]);
  return res.meta.changes === 2;
}

// Culqi: antes de cobrar, la reserva se marca en un solo paso. Solo un pedido se la lleva; false si otro ya está
// cobrando, si la hora venció o si ya no se paga así. En una pareja se marca la reserva 1.
export async function marcarCobro(db, id, ahora) {
  const r = await db.prepare(
    `UPDATE reservas SET cobro_en = ?2, cobro_avisado_en = NULL, actualizado_en = ?2 WHERE id = ?1 AND pasarela = 'culqi' AND estado = 'pagando'
       AND forma_pago IN ('completo', 'mensual') AND retencion_hasta >= ?2 AND cobro_en IS NULL`,
  ).bind(id, ahora.toISOString()).run();
  return r.meta.changes === 1;
}
// Solo cuando Culqi dijo que no cobró (rechazo o falta el 3DS).
export const soltarCobro = (db, id) => db.prepare('UPDATE reservas SET cobro_en = NULL WHERE id = ?1').bind(id).run();

export const marcarCobroAvisado = (db, id, ahora) => db.prepare('UPDATE reservas SET cobro_avisado_en = ?2 WHERE id = ?1').bind(id, ahora.toISOString()).run();
// ¿La reserva r tiene un cobro de Culqi sin resolver? 1 o 0. En una pareja la marca está en la reserva 1 y vale para las dos.
export const COBRO_POR_REVISAR = `EXISTS (SELECT 1 FROM reservas x WHERE x.cobro_en IS NOT NULL
  AND x.estado IN ('pagando', 'expirada') AND (x.id = r.id OR x.pareja_id = r.pareja_id))`;

// Cobros de Culqi marcados y sin confirmar (los usa la revisión periódica).
export async function cobrosSinResolver(db, { antesDe, desde }) {
  const { results } = await db.prepare(
    `SELECT id FROM reservas WHERE cobro_en < ?1 AND cobro_en >= ?2 AND estado IN ('pagando', 'expirada') ORDER BY cobro_en LIMIT 10`,
  ).bind(antesDe.toISOString(), desde.toISOString()).all();
  return results;
}

export const guardarPreferencia = (db, id, pref, ahora) => db.prepare(
  'UPDATE reservas SET mp_preference_id = ?2, actualizado_en = ?3 WHERE id = ?1',
).bind(id, pref, ahora.toISOString()).run();

export const registrarPago = (db, p) => db.prepare(
  `INSERT INTO pagos (id, reserva_id, mp_payment_id, estado, monto_centimos, metodo, creado_en, neto_centimos, detalle)
   VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
   ON CONFLICT (mp_payment_id) DO UPDATE SET estado = excluded.estado,
     neto_centimos = COALESCE(excluded.neto_centimos, pagos.neto_centimos), detalle = COALESCE(excluded.detalle, pagos.detalle)`,
).bind(crypto.randomUUID(), p.reserva_id, p.mp_payment_id, p.estado, p.monto_centimos, p.metodo, p.ahora.toISOString(), p.neto_centimos ?? null,
  p.detalle ?? null).run();

export const ultimoPago = (db, reservaId) => db.prepare(
  // Solo el pago único: un primer cobro mensual rechazado no se muestra como rechazo, porque Mercado Pago lo
  // sigue reintentando con la misma tarjeta; ofrecer otro medio arriesga cobrar dos veces (revisión 10-nov-2026).
  'SELECT estado, detalle, mp_payment_id FROM pagos WHERE reserva_id = ?1 ORDER BY creado_en DESC LIMIT 1',
).bind(reservaId).first();

export const otroPagoAprobado = (db, reservaId, mpPaymentId) => db.prepare(
  `SELECT mp_payment_id FROM pagos WHERE reserva_id = ?1 AND estado = 'approved' AND mp_payment_id <> ?2`,
).bind(reservaId, mpPaymentId).first();

// tope y topeNutri solo cuentan si la retención ya venció (pagó tarde).
export async function confirmarReserva(db, { id, fecha_lima, tope, topeNutri, ahora }) {
  exigirTopes({ tope, topeNutri });
  const ahoraIso = ahora.toISOString();
  try {
    // Expirar primero, en la misma transacción: si otra retención de esa hora
    // ya venció pero nadie la marcó todavía, no puede seguir bloqueando el
    // índice único ni contando para el tope del día.
    const [, res] = await db.batch([expirar(db, ahoraIso), db.prepare(
      `UPDATE reservas SET estado = 'confirmada', retencion_hasta = NULL, actualizado_en = ?2
       WHERE id = ?1 AND NOT ${CRUCE({ ini: 'reservas.inicio_utc', fin: FIN('reservas'), nutri: 'reservas.nutricionista_id', modalidad: 'reservas.modalidad', excluir: 'reservas.id' })}
         AND (
         estado IN ('apartada', 'pagando')
         OR (estado = 'expirada' AND ${MINUTOS_DIA('?3', '?1')} + COALESCE(duracion_min, 60) <= ?4
           AND ${NUTRI_CON_CUPO({ fecha: '?3', nutri: 'reservas.nutricionista_id', dur: 'COALESCE(reservas.duracion_min, 60)', tope: '?5', excluir: '?1' })}))`,
    ).bind(id, ahoraIso, fecha_lima, tope, topeNutri)]);
    if (res.meta.changes === 1) return { ok: true };
    const actual = await reservaPorId(db, id);
    if (actual?.estado === 'confirmada') return { ok: false, motivo: 'ya_confirmada' };
    if (actual && await hayCruce(db, { id, nutri: actual.nutricionista_id, inicio: actual.inicio_utc, modalidad: actual.modalidad,
      fin: actual.fin_utc ?? finIso(actual.inicio_utc, 60) })) return { ok: false, motivo: 'ocupada' };
    return { ok: false, motivo: 'tope' };
  } catch (e) {
    if (UNIQUE.test(String(e?.message))) return { ok: false, motivo: 'ocupada' };
    throw e;
  }
}

// Plan Parejas: las dos citas pasan a «confirmada» en un solo batch, o ninguna. A entra solo si B
// también se puede confirmar, y B solo si A ya quedó confirmada; el segundo que llega con el mismo
// pago no cambia nada y recibe 'ya_confirmada' (solo el que recibe 'ok' manda correos y eventos).
// El bloque entero [inicio de A, fin de B) se revisa contra otras citas siempre; si la retención
// venció (pagó tarde), además los topes del día con los minutos de las dos.
// La fecha va como parámetro (?8): MINUTOS_DIA lee `reservas` sin alias, así que una columna
// reservas.fecha_lima dentro apuntaría a la propia fila de adentro y sumaría todas las fechas.
// Devuelve 'ok' | 'ya_confirmada' | 'ocupada' | 'tope'.
export async function confirmarPareja(db, { aId, ahora, tope, topeNutri }) {
  exigirTopes({ tope, topeNutri });
  const ahoraIso = ahora.toISOString();
  const [a, b] = await reservasDePareja(db, aId);
  if (!a || !b || a.id !== aId) throw new Error(`pareja ${aId}: no están las dos reservas`);
  const minutosBloque = (a.duracion_min ?? 60) + (b.duracion_min ?? 60);
  const finBloque = b.fin_utc ?? finIso(b.inicio_utc, b.duracion_min ?? 60);
  const confirmables = "('apartada', 'pagando', 'expirada')";
  try {
    const [, resA, resB] = await db.batch([expirar(db, ahoraIso),
      db.prepare(
        `UPDATE reservas SET estado = 'confirmada', retencion_hasta = NULL, actualizado_en = ?2
         WHERE id = ?1 AND EXISTS (SELECT 1 FROM reservas b WHERE b.id = ?3 AND b.estado IN ${confirmables})
           AND NOT ${CRUCE({ ini: 'reservas.inicio_utc', fin: '?4', nutri: 'reservas.nutricionista_id', modalidad: 'reservas.modalidad', excluir: 'reservas.id', pareja: '?1' })}
           AND (
           estado IN ('apartada', 'pagando')
           OR (estado = 'expirada' AND ${MINUTOS_DIA('?8', '?1')} + ?5 <= ?6
             AND ${NUTRI_CON_CUPO({ fecha: '?8', nutri: 'reservas.nutricionista_id', dur: '?5', tope: '?7', excluir: '?1' })}))`,
      ).bind(aId, ahoraIso, b.id, finBloque, minutosBloque, tope, topeNutri, a.fecha_lima),
      db.prepare(
        `UPDATE reservas SET estado = 'confirmada', retencion_hasta = NULL, actualizado_en = ?2
         WHERE id = ?3 AND estado IN ${confirmables} AND EXISTS (SELECT 1 FROM reservas WHERE id = ?1 AND estado = 'confirmada' AND actualizado_en = ?2)`,
      ).bind(aId, ahoraIso, b.id)]);
    if (resA.meta.changes === 1 && resB.meta.changes === 1) return 'ok';
    if (resA.meta.changes === 1) throw new Error(`pareja ${aId}: se confirmó la reserva 1 sin la 2`);
    const actual = await reservaPorId(db, aId);
    if (actual?.estado === 'confirmada') return 'ya_confirmada';
    const ocupada = await hayCruce(db, { id: aId, nutri: a.nutricionista_id, inicio: a.inicio_utc, modalidad: a.modalidad, fin: finBloque, pareja: aId });
    return ocupada ? 'ocupada' : 'tope';
  } catch (e) {
    if (UNIQUE.test(String(e?.message))) return 'ocupada';
    throw e;
  }
}

// Las dos reservas de la pareja a «pagada sin hora». Solo quien las cambia avisa.
export const marcarSinHoraPareja = (db, aId, ahora) => db.prepare(
  `UPDATE reservas SET estado = 'pagada_sin_hora', retencion_hasta = NULL, actualizado_en = ?2
   WHERE pareja_id = ?1 AND estado IN ('apartada', 'pagando', 'expirada')`,
).bind(aId, ahora.toISOString()).run();

export const marcarSinHora = (db, id, ahora) => db.prepare(
  `UPDATE reservas SET estado = 'pagada_sin_hora', retencion_hasta = NULL, actualizado_en = ?2
   WHERE id = ?1 AND estado IN ('apartada', 'pagando', 'expirada')`,
).bind(id, ahora.toISOString()).run();

export const guardarEvento = (db, id, eventId, meetUrl, ahora) => db.prepare(
  `UPDATE reservas SET google_event_id = ?2, meet_url = ?3, calendario_pendiente = 0, actualizado_en = ?4
   WHERE id = ?1`,
).bind(id, eventId, meetUrl, ahora.toISOString()).run();

export const marcarCalendarioPendiente = (db, id, ahora) => db.prepare(
  'UPDATE reservas SET calendario_pendiente = 1, actualizado_en = ?2 WHERE id = ?1',
).bind(id, ahora.toISOString()).run();

export async function reubicar(db, r) {
  exigirTopes(r);
  const ahoraIso = r.ahora.toISOString();
  try {
    // Mismo cuidado que en confirmarReserva: expirar antes de comprobar la
    // hora de destino, para que un cupo vencido sin marcar no la bloquee.
    const fin = `strftime('%Y-%m-%dT%H:%M:%SZ', ?3, '+' || reservas.duracion_min || ' minutes')`;
    const [, res] = await db.batch([expirar(db, ahoraIso), db.prepare(
      `UPDATE reservas SET nutricionista_id = ?2, inicio_utc = ?3, fecha_lima = ?4, modalidad = ?5, fin_utc = ${fin},
         estado = 'confirmada', google_event_id = NULL, meet_url = NULL, actualizado_en = ?6
       WHERE id = ?1 AND estado = 'pagada_sin_hora'
         AND NOT ${CRUCE({ ini: '?3', fin, nutri: '?2', modalidad: '?5', excluir: '?1' })}
         AND ${MINUTOS_DIA('?4', '?1')} + COALESCE(duracion_min, 60) <= ?7
         AND ${NUTRI_CON_CUPO({ fecha: '?4', nutri: '?2', dur: 'COALESCE(reservas.duracion_min, 60)', tope: '?8', excluir: '?1' })}`,
    ).bind(r.id, r.nutricionista_id, r.inicio_utc, r.fecha_lima, r.modalidad, ahoraIso, r.tope, r.topeNutri)]);
    if (res.meta.changes === 1) return { ok: true };
    const actual = await reservaPorId(db, r.id);
    const ocupada = await hayCruce(db, { id: r.id, nutri: r.nutricionista_id, inicio: r.inicio_utc, modalidad: r.modalidad,
      fin: finIso(r.inicio_utc, actual?.duracion_min ?? 60) });
    return { ok: false, motivo: ocupada ? 'ocupada' : 'tope' };
  } catch (e) {
    if (UNIQUE.test(String(e?.message))) return { ok: false, motivo: 'ocupada' };
    throw e;
  }
}

// Plan Parejas: pagó y perdió el bloque; elige otro entero. Las dos pasan de «pagada_sin_hora» a
// «confirmada» en un batch: A al inicio nuevo, B justo después, misma nutricionista y modalidad. El
// bloque entero se revisa contra otras citas y cuenta completo en los topes del día.
// Devuelve 'ok' | 'ocupada' | 'tope'.
export async function reubicarPareja(db, { aId, inicio, nutricionista_id, modalidad, ahora, tope, topeNutri }) {
  exigirTopes({ tope, topeNutri });
  const ahoraIso = ahora.toISOString();
  const [a, b] = await reservasDePareja(db, aId);
  if (!a || !b || a.id !== aId) throw new Error(`pareja ${aId}: no están las dos reservas`);
  const durA = a.duracion_min ?? 60;
  const durB = b.duracion_min ?? 60;
  const inicioB = finIso(inicio, durA);
  const finB = finIso(inicioB, durB);
  const fecha = fechaLima(new Date(inicio));
  // ?1 a ?8 en las dos; ?9 a ?13, solo en la guarda de A.
  const mover = (id, ini, fin, guarda, extra = []) => db.prepare(
    `UPDATE reservas SET nutricionista_id = ?2, inicio_utc = ?3, fecha_lima = ?4, modalidad = ?5, fin_utc = ?6,
       estado = 'confirmada', google_event_id = NULL, meet_url = NULL, actualizado_en = ?7
     WHERE id = ?1 AND estado = 'pagada_sin_hora' AND ${guarda}`,
  ).bind(id, nutricionista_id, ini, fecha, modalidad, fin, ahoraIso, aId, ...extra);
  try {
    const [, resA, resB] = await db.batch([expirar(db, ahoraIso),
      mover(aId, inicio, inicioB, `EXISTS (SELECT 1 FROM reservas b WHERE b.id = ?9 AND b.estado = 'pagada_sin_hora')
         AND NOT ${CRUCE({ ini: '?3', fin: '?10', nutri: '?2', modalidad: '?5', excluir: '?1', pareja: '?8' })}
         AND ${MINUTOS_DIA('?4')} + ?11 <= ?12
         AND ${NUTRI_CON_CUPO({ fecha: '?4', nutri: '?2', dur: '?11', tope: '?13' })}`, [b.id, finB, durA + durB, tope, topeNutri]),
      mover(b.id, inicioB, finB, `EXISTS (SELECT 1 FROM reservas WHERE id = ?8 AND estado = 'confirmada' AND actualizado_en = ?7)`)]);
    if (resA.meta.changes === 1 && resB.meta.changes === 1) return 'ok';
    if (resA.meta.changes === 1) throw new Error(`pareja ${aId}: se reubicó la reserva 1 sin la 2`);
    const ocupada = await hayCruce(db, { id: aId, nutri: nutricionista_id, inicio, modalidad, fin: finB, pareja: aId });
    return ocupada ? 'ocupada' : 'tope';
  } catch (e) {
    if (UNIQUE.test(String(e?.message))) return 'ocupada';
    throw e;
  }
}

export const purgarNoPagadas = (db, ahora, dias = 30) => {
  const limite = new Date(ahora.getTime() - dias * 86400000).toISOString();
  const sinHuella = db.prepare(
    `UPDATE reservas SET huella = NULL
     WHERE huella IS NOT NULL AND (estado NOT IN ('apartada', 'pagando') OR retencion_hasta < ?1)`,
  ).bind(ahora.toISOString());
  return db.batch([sinHuella, db.prepare(
    `UPDATE clientes SET nombre = NULL, whatsapp = NULL, email = NULL, dni = NULL, nombres = NULL,
       apellido_paterno = NULL, apellido_materno = NULL, fecha_nacimiento = NULL, tipo_documento = NULL,
       pagador_nombres = NULL, pagador_apellido_paterno = NULL, pagador_apellido_materno = NULL, pagador_tipo_documento = NULL,
       pagador_documento = NULL, pagador_email = NULL, pagador_whatsapp = NULL, pagador_fecha_nacimiento = NULL
     WHERE nombre IS NOT NULL
       AND id IN (SELECT cliente_id FROM reservas WHERE cliente_id IS NOT NULL AND (
             (estado IN ('expirada', 'cancelada') AND actualizado_en < ?1)
             OR (estado IN ('apartada', 'pagando') AND retencion_hasta < ?1)))
       AND id NOT IN (SELECT cliente_id FROM reservas
             WHERE cliente_id IS NOT NULL AND (estado IN ('confirmada', 'pagada_sin_hora') OR cancelada_en_panel IS NOT NULL))`,
  ).bind(limite),
  // Los datos copiados en una suscripción que nunca cobró (ni dejó deuda) siguen el mismo plazo.
  db.prepare(
    `UPDATE suscripciones SET nombre = NULL, email = NULL, dni = NULL, whatsapp = NULL, actualizado_en = ?2
     WHERE estado = 'pendiente' AND cobros_aprobados = 0 AND penalidad_estado <> 'pendiente'
       AND COALESCE(link_usado_en, creado_en) < ?1
       AND (nombre IS NOT NULL OR email IS NOT NULL OR dni IS NOT NULL OR whatsapp IS NOT NULL)`,
  ).bind(limite, ahora.toISOString())]);
};

// Quienes dejaron sus datos y no pagaron: su plazo para pagar venció dentro de
// la ventana y esa persona (por correo) no tiene ninguna reserva pagada. Con un cobro de Culqi por revisar no
// sale: puede haber pagado, y este correo pide escribirle para que pague.
export async function noPagadasEntre(db, desdeIso, hastaIso) {
  const { results } = await db.prepare(
    `SELECT r.id, r.producto, r.duracion_meses, r.inicio_utc, r.modalidad, r.nutricionista_id, c.nombre, c.whatsapp, c.email
     FROM reservas r JOIN clientes c ON c.id = r.cliente_id
     WHERE c.nombre IS NOT NULL AND r.estado IN ('apartada', 'pagando', 'expirada')
       AND r.retencion_hasta >= ?1 AND r.retencion_hasta < ?2 AND NOT ${COBRO_POR_REVISAR}
       AND NOT EXISTS (SELECT 1 FROM reservas r2 JOIN clientes c2 ON c2.id = r2.cliente_id
                       WHERE c2.email = c.email AND r2.estado IN ('confirmada', 'pagada_sin_hora'))
     ORDER BY r.retencion_hasta`,
  ).bind(desdeIso, hastaIso).all();
  return results;
}

export async function marcarResumen(db, fecha, ahora) {
  const r = await db.prepare('INSERT INTO resumenes_enviados (fecha, enviado_en) VALUES (?1, ?2) ON CONFLICT (fecha) DO NOTHING')
    .bind(fecha, ahora.toISOString()).run();
  return r.meta.changes === 1;
}

export const desmarcarResumen = (db, fecha) => db.prepare('DELETE FROM resumenes_enviados WHERE fecha = ?1').bind(fecha).run();

// Suelta la hora que la misma persona tenía apartada (quien tiene el token es
// su dueño) para que cambiar de hora no gaste el límite de retenciones. Si es
// de una pareja, suelta también la otra reserva del bloque.
export async function liberarRetencion(db, token, ahora) {
  const r = await db.prepare(
    `UPDATE reservas SET estado = 'expirada', huella = NULL, actualizado_en = ?2
     WHERE estado IN ('apartada', 'pagando')
       AND (token = ?1 OR pareja_id = (SELECT pareja_id FROM reservas WHERE token = ?1 AND pareja_id IS NOT NULL))`,
  ).bind(token, ahora.toISOString()).run();
  return r.meta.changes > 0;
}

// «Liberar horario» del panel (21-dic-2026): no llegó el comprobante de la transferencia. La reserva (y, en
// pareja, las dos) pasa a «cancelada» y la hora queda libre. Solo una transferencia que todavía no se confirmó.
export async function liberarTransferencia(db, { id, por, ahora }) {
  const ahoraIso = ahora.toISOString();
  const r = await db.prepare(
    `UPDATE reservas SET estado = 'cancelada', huella = NULL, editada_en = ?2, editada_por = ?3,
       edicion_cambios = 'Liberada: no llegó la transferencia', actualizado_en = ?2
     WHERE forma_pago = 'transferencia' AND estado IN ('pagando', 'expirada')
       AND (id = ?1 OR pareja_id = (SELECT pareja_id FROM reservas WHERE id = ?1 AND pareja_id IS NOT NULL))`,
  ).bind(id, ahoraIso, por).run();
  return r.meta.changes > 0;
}

// Momento del último resumen enviado: el siguiente mira desde ahí, así ningún
// día se pierde aunque el cron no corra o el correo falle.
export async function ultimoResumen(db) {
  const r = await db.prepare('SELECT MAX(enviado_en) AS en FROM resumenes_enviados').first();
  return r?.en ?? null;
}

// ─── Sincronización con Google Calendar (spec 2026-10-19-sincronizar-calendario) ───

export const leerSync = async (db, clave) =>
  (await db.prepare('SELECT valor FROM sync_estado WHERE clave = ?1').bind(clave).first())?.valor ?? null;

export const guardarSync = (db, clave, valor) => db.prepare(
  'INSERT INTO sync_estado (clave, valor) VALUES (?1, ?2) ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor',
).bind(clave, valor).run();

// Todas las reservas candidatas de un lote de eventos en UNA consulta (D1 limita las
// consultas por invocación). Un evento borrado puede llegar de Google sin el id
// privado: por eso se busca también por el id del evento que guardamos al crearlo.
// Las listas van como un solo parámetro JSON.
export async function reservasPorEventos(db, { eventoIds = [], reservaIds = [] }) {
  if (!eventoIds.length && !reservaIds.length) return [];
  const { results } = await db.prepare(
    `SELECT id, estado, inicio_utc, fin_utc, duracion_min, fecha_lima, modalidad, nutricionista_id, calendario_revisar, google_event_id
     FROM reservas WHERE google_event_id IN (SELECT value FROM json_each(?1)) OR id IN (SELECT value FROM json_each(?2))`,
  ).bind(JSON.stringify(eventoIds), JSON.stringify(reservaIds)).all();
  return results;
}

// El cruce se comprueba dentro del mismo UPDATE (CRUCE): entre mirar y escribir
// nadie se cuela. Si no cambió nada, se lee el estado para saber por qué.
export async function aplicarCambioCalendario(db, { id, inicio, fin, duracion, fecha, modalidad, cambios, ahora }) {
  const ahoraIso = ahora.toISOString();
  try {
    const r = await db.prepare(
      `UPDATE reservas SET inicio_utc = ?2, fin_utc = ?3, duracion_min = ?4, fecha_lima = ?5, modalidad = ?6,
         calendario_cambios = ?7, calendario_editado_en = ?8, calendario_revisar = NULL, actualizado_en = ?8
       WHERE id = ?1 AND estado = 'confirmada'
         AND NOT ${CRUCE({ ini: '?2', fin: '?3', nutri: 'reservas.nutricionista_id', modalidad: '?6', excluir: 'reservas.id' })}`,
    ).bind(id, inicio, fin, duracion, fecha, modalidad, cambios, ahoraIso).run();
    if (r.meta.changes === 1) return { ok: true };
    const fila = await db.prepare('SELECT estado FROM reservas WHERE id = ?1').bind(id).first();
    return { ok: false, motivo: fila?.estado === 'confirmada' ? 'cruce' : 'no_confirmada' };
  } catch (e) {
    if (UNIQUE.test(String(e?.message))) return { ok: false, motivo: 'cruce' };
    throw e;
  }
}

export const marcarRevisar = (db, { id, motivo, cambios = null, ahora }) => db.prepare(
  `UPDATE reservas SET calendario_revisar = ?2, calendario_cambios = COALESCE(?3, calendario_cambios), calendario_editado_en = ?4
   WHERE id = ?1`,
).bind(id, motivo, cambios, ahora.toISOString()).run();

export const quitarBorrado = (db, id) => db.prepare(
  `UPDATE reservas SET calendario_revisar = NULL WHERE id = ?1 AND calendario_revisar = 'borrado'`,
).bind(id).run();

// Botones del panel. Cancelar libera la hora (deja de ser activa para los índices
// y el motor) pero la reserva sigue visible en rojo (cancelada_en_panel).
export async function resolverRevision(db, { id, accion, ahora }) {
  const ahoraIso = ahora.toISOString();
  const r = accion === 'cancelar'
    ? await db.prepare(
      `UPDATE reservas SET estado = 'cancelada', cancelada_en_panel = ?2, calendario_revisar = NULL, actualizado_en = ?2
       WHERE id = ?1 AND estado = 'confirmada' AND calendario_revisar IS NOT NULL`,
    ).bind(id, ahoraIso).run()
    : await db.prepare(
      `UPDATE reservas SET calendario_revisar = NULL WHERE id = ?1 AND calendario_revisar IS NOT NULL`,
    ).bind(id).run();
  return r.meta.changes === 1;
}

// Editar desde el panel (2026-10-22): misma duración, sin tope, nunca encima de
// otra cita. La propia cita se excluye del cruce, así puede moverse media hora.
// Desde 2026-10-26 también una cita pasada (no vino), pero siempre a una hora futura.
export async function editarReserva(db, r) {
  const ahoraIso = r.ahora.toISOString();
  const fin = `strftime('%Y-%m-%dT%H:%M:%SZ', ?3, '+' || COALESCE(reservas.duracion_min, 60) || ' minutes')`;
  try {
    // Expirar antes de comprobar el destino, como reubicar: un cupo vencido sin marcar no debe bloquear.
    const [, res] = await db.batch([expirar(db, ahoraIso), db.prepare(
      `UPDATE reservas SET nutricionista_id = ?2, inicio_utc = ?3, fecha_lima = ?4, modalidad = ?5, fin_utc = ${fin},
         editada_en = ?6, editada_por = ?7, edicion_cambios = ?8, actualizado_en = ?6
       WHERE id = ?1 AND estado = 'confirmada' AND ?3 > strftime('%Y-%m-%dT%H:%M:%SZ', ?6)
         AND NOT ${CRUCE({ ini: '?3', fin, nutri: '?2', modalidad: '?5', excluir: '?1' })}`,
    ).bind(r.id, r.nutricionista_id, r.inicio_utc, r.fecha_lima, r.modalidad, ahoraIso, r.editadaPor, r.cambios)]);
    if (res.meta.changes === 1) return { ok: true };
  } catch (e) {
    if (!UNIQUE.test(String(e?.message))) throw e;
    return { ok: false, motivo: 'ocupada' };
  }
  const actual = await reservaPorId(db, r.id);
  if (!actual || actual.estado !== 'confirmada') return { ok: false, motivo: 'estado' };
  return { ok: false, motivo: 'ocupada' };
}

// Cancelar desde el panel (2026-10-22): solo citas confirmadas que no pasaron.
// La fila sigue en el panel (cancelada_en_panel) y la hora queda libre.
// También la usa la devolución total de un pago único (13-nov-2026), con otro texto en `cambios`.
export async function cancelarCita(db, { id, por, ahora, cambios = 'Cancelada' }) {
  const ahoraIso = ahora.toISOString();
  const r = await db.prepare(
    `UPDATE reservas SET estado = 'cancelada', cancelada_en_panel = ?2, editada_en = ?2, editada_por = ?3,
       edicion_cambios = ?4, calendario_revisar = NULL, actualizado_en = ?2
     WHERE id = ?1 AND estado = 'confirmada' AND inicio_utc > strftime('%Y-%m-%dT%H:%M:%SZ', ?2)`,
  ).bind(id, ahoraIso, por, cambios).run();
  return r.meta.changes === 1;
}

// Origen del enlace con el que llegó quien apartó la hora (rastreo del origen,
// 2026-12-09). Va aparte del INSERT, después de apartar: si falla (la migración
// 0028 todavía no está, la base no responde), la hora queda apartada igual.
export async function guardarOrigenReserva(db, ids, origen, origenEn) {
  if (!origen || !ids?.length) return;
  try {
    for (const id of ids) {
      await db.prepare('UPDATE reservas SET origen = ?1, origen_en = ?2 WHERE id = ?3').bind(origen, origenEn, id).run();
    }
  } catch (e) {
    console.error('origen de la reserva', e?.message);
  }
}
