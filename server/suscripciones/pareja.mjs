// Plan Parejas, cobro mensual: salida de una persona (spec 2026-12-02, «Cancelación y penalidad»).
// Una sola suscripción de Mercado Pago por la pareja (la madre, personas = 2). Si sale una persona, su
// penalidad (por persona) queda en una fila hija y el cobro baja a la mitad; la otra sigue en la madre,
// ya con los valores de una persona. Si salen las dos, o sale la que quedaba, se cancela la madre como
// en los planes individuales.
//
// Traspaso («me retiro y la otra persona paga lo suyo», y el respaldo si Mercado Pago no deja bajar el monto):
// no se toca el monto en Mercado Pago. Se crea la hija igual (la penalidad de quien sale) y la madre queda con
// valores por persona y traspaso_estado 'pendiente' hasta traspaso_limite (24 h antes del siguiente cobro).
// El equipo le manda a la persona que sigue una membresía propia (su cuota, los cobros que faltan, sin
// penalidad) y, cuando la autoriza, marca «Traspaso hecho»: la original se cancela sin penalidad. Si llega el
// límite sin eso, el cron cancela la original: con la penalidad de quien seguía, a cargo de quien paga, solo si el
// traspaso fue explícito («cuenta como salida de los dos»); si fue implícito, sin penalidad nueva (spec: «Si no
// autoriza, ese cobro se pierde»). La madre guarda cuál fue en traspaso_explicito.
// - Pedido explícito (traspaso: true): solo si quien paga es un paciente y es quien se retira.
// - Con MP_CAMBIO_MONTO distinto de '1' toda salida de una persona va por aquí, salga quien salga: si sale quien
//   no paga, la que sigue es quien paga, y la membresía nueva es para ella; si paga otra persona, la membresía
//   nueva es de la persona que sigue y la autoriza quien paga. El vencimiento es el mismo en los dos casos.
import * as sus from './repo.mjs';
import { reservasDePareja } from '../reservas/repo.mjs';
import { condicionesSuscripcion, penalidadAlCancelar, detallePenalidad } from './calculo.mjs';
import { correoSalidaUno, correoEquipoSalidaUno, correoTraspaso, correoTraspasoVencido, correoEquipoSuscripcion, correoEquipoTraspaso } from './correos.mjs';
import { alPaciente, urlCancelar, cancelarSiSigueVivo } from './procesar.mjs';
import { abrirPagoPenalidad } from './penalidad.mjs';
import { conPasarela } from '../pagos/pasarela.mjs';
import { esCulqi, nombrePasarela } from '../../src/data/pasarelas.js';
import { avisarFijas } from '../reservas/aviso-equipo.mjs';
import { correoEquipoAlerta } from '../reservas/correos.mjs';
import { randomToken } from '../tokens.mjs';

const primerNombre = (n) => String(n ?? '').trim().split(/\s+/)[0] || '';
const titulo = (s) => condicionesSuscripcion(s.producto, s.duracion_meses)?.titulo ?? s.producto;

// Los valores de una persona (cuota y referencias de la penalidad) del mismo plan.
function porPersona(s) {
  const c = condicionesSuscripcion(s.producto, s.duracion_meses, 1);
  return { cuota_centimos: c.cuota_centimos, precio_mes_centimos: c.precio_mes_centimos, precio_3m_centimos: c.precio_3m_centimos };
}

// Las dos personas de la madre, la 1 primero. sigue: está dentro de un plan vigente. hija: su fila si ya salió.
// paga: es la paciente o el paciente que paga (nadie, si paga otra persona).
export async function personasDe(db, s) {
  const [reservas, hijas] = await Promise.all([s.reserva_id ? reservasDePareja(db, s.reserva_id) : [], sus.hijasDe(db, s.id)]);
  const vigente = ['pendiente', 'activa'].includes(s.estado);
  return reservas.map((r) => {
    const hija = hijas.find((h) => h.reserva_id === r.id) ?? null;
    return { orden: r.pareja_orden, reserva_id: r.id, nombre: r.nombre ?? null, sigue: vigente && !hija, hija, paga: r.paciente_es_pagador === 1 };
  });
}

// Penalidad si sale una persona (con sus valores, por persona) o las dos (con los de la madre: los de las dos,
// o los de la que queda si ya salió una).
export function cotizarSalida(s, quien) {
  const x = quien === 'ambos' ? s : { ...s, ...porPersona(s) };
  return { penalidad_centimos: penalidadAlCancelar(x), detalle: detallePenalidad(x) };
}

const MSJ_MP = 'Mercado Pago no nos dejó bajar tu cobro mensual y no cambiamos nada. Intenta de nuevo en unos minutos o escríbenos por WhatsApp.';
const MSJ_BASE = 'No pudimos registrar la salida. Intenta de nuevo en unos minutos o escríbenos por WhatsApp.';
const MSJ_YA_SALIO = 'Esa persona ya dejó el plan.';
const MSJ_PRIMER_COBRO = 'Antes del primer cobro solo se puede cancelar el plan de las dos personas.';
const MSJ_SIN_DOS = 'En este plan ya no figuran las dos personas, así que solo se puede cancelar el plan completo. Si crees que es un error, escríbenos por WhatsApp.';
const MSJ_SIN_COBRO = 'No encontramos el cobro mensual de este plan. Escríbenos por WhatsApp y lo vemos contigo.';
const MSJ_TRASPASO = 'Esta opción es solo para quien paga el plan, cuando es quien se retira.';
const MSJ_TARDE = 'Tu siguiente cobro es en menos de un día y no alcanza el tiempo para el cambio. Escríbenos por WhatsApp y lo vemos contigo.';

const DIA = 86400000;
const menosUnDia = (ms) => new Date(ms - DIA).toISOString();

// Hasta cuándo puede autorizar su membresía nueva la persona que sigue: 24 h antes del siguiente cobro. La fecha
// sale de Mercado Pago; si no responde, de la última que guardó la revisión de 15 min (sus_proximo); si tampoco
// hay, del último cobro + 1 mes.
export async function limiteTraspaso(deps, s) {
  if (s.mp_preapproval_id) {
    try {
      const ms = Date.parse((await conPasarela(deps, s).mp.obtenerSuscripcion(s.mp_preapproval_id))?.next_payment_date);
      if (ms) return menosUnDia(ms);
    } catch (e) {
      console.error('siguiente cobro en Mercado Pago', s.id, e);
    }
  }
  const p = await deps.db.prepare('SELECT fecha FROM sus_proximo WHERE clave = ?1').bind(`s:${s.id}`).first();
  if (Date.parse(p?.fecha)) return menosUnDia(Date.parse(p.fecha));
  const f = s.ultimo_cobro_en ? new Date(s.ultimo_cobro_en) : deps.ahora();
  f.setUTCMonth(f.getUTCMonth() + 1);
  return menosUnDia(f.getTime());
}

// Se puede sacar a una persona y que la otra siga (si no, solo se cancela el plan de las dos).
export const salidaPorPersona = (s) => s.estado === 'activa' && s.personas === 2 && Boolean(s.mp_preapproval_id);
// La salida de una persona va por traspaso: pedido explícito, o Mercado Pago no deja bajar el monto.
// Con Culqi, siempre: no permite cambiar el monto de un plan.
export const porTraspaso = (env, traspaso, s) => traspaso || esCulqi(s) || env.MP_CAMBIO_MONTO !== '1';

// Sale la persona `orden` y la otra sigue. En este orden: (1) baja el monto en Mercado Pago, y si no se puede,
// nada cambia (con traspaso no se toca: se calcula el límite); (2) en un batch, la hija y la madre a valores por
// persona (y el traspaso pendiente); (3) si pide pagar y hay penalidad, el pago de la hija; (4) correo a quien
// paga y aviso al equipo.
export async function salirUno(deps, env, s, { orden, pagar = false, traspaso = false }) {
  const personas = await personasDe(deps.db, s);
  const p = personas.find((x) => x.orden === orden);
  if (!p) return { ok: false, status: 400, error: 'No encontramos a esa persona en el plan.' };
  if (!p.sigue) return { ok: false, status: 409, error: MSJ_YA_SALIO };
  if (s.estado === 'pendiente') return { ok: false, status: 409, error: MSJ_PRIMER_COBRO };
  if (s.estado !== 'activa' || s.personas !== 2) return { ok: false, status: 409, error: MSJ_SIN_DOS };
  if (!s.mp_preapproval_id) return { ok: false, status: 409, error: MSJ_SIN_COBRO };
  if (traspaso && personas.find((x) => x.paga)?.orden !== orden) return { ok: false, status: 409, error: MSJ_TRASPASO };
  const conTraspaso = porTraspaso(env, traspaso, s);

  let limite = null;
  if (conTraspaso) {
    limite = await limiteTraspaso(deps, s);
    if (Date.parse(limite) <= deps.ahora().getTime()) return { ok: false, status: 409, error: MSJ_TARDE };
  } else {
    try {
      await deps.mp.actualizarMonto(s.mp_preapproval_id, s.cuota_centimos / 2);
    } catch (e) {
      console.error('bajar el cobro de la pareja', s.id, e);
      return { ok: false, status: 502, error: MSJ_MP };
    }
  }

  const uno = porPersona(s);
  const ahora = deps.ahora();
  let madre = s;
  let hija = null;
  try {
    // Si un cobro entra entre la lectura y el batch, cambia la penalidad: se relee y se reintenta.
    for (let intento = 0; intento < 3 && !hija; intento++) {
      const id = crypto.randomUUID();
      const penalidad = cotizarSalida(madre, orden).penalidad_centimos;
      if (await sus.salidaDeUno(deps.db, { madreId: s.id, id, token: randomToken(), reservaId: p.reserva_id, cobros: madre.cobros_aprobados,
        cuota: uno.cuota_centimos, precioMes: uno.precio_mes_centimos, precio3m: uno.precio_3m_centimos, penalidad, ahora, traspasoLimite: limite,
        traspasoExplicito: Boolean(traspaso) })) {
        hija = await sus.porId(deps.db, id);
        break;
      }
      madre = await sus.porId(deps.db, s.id);
      const sigue = (await personasDe(deps.db, madre)).find((x) => x.orden === orden)?.sigue;
      // Otra salida ganó (la misma persona o la otra): el monto que se pidió ya es el que corresponde.
      if (!sigue || madre.estado !== 'activa' || madre.personas !== 2) return { ok: false, status: 409, error: MSJ_YA_SALIO };
    }
    if (!hija) throw new Error('salirUno: conflicto de concurrencia');
  } catch (e) {
    console.error('salida de una persona (base)', s.id, e);
    if (conTraspaso) return { ok: false, status: 503, error: MSJ_BASE }; // Mercado Pago no se tocó
    return restaurarMonto(deps, env, s, orden);
  }

  let pago = {};
  if (pagar && hija.penalidad_centimos > 0) {
    try {
      pago = await abrirPagoPenalidad(env, deps, hija);
    } catch (e) {
      // La salida ya vale; la penalidad queda pendiente y se puede pagar desde el link del correo.
      console.error('pago de la penalidad de la hija', hija.id, e);
    }
  }

  const nueva = await sus.porId(deps.db, s.id);
  const otra = personas.find((x) => x.orden !== orden);
  const sale = primerNombre(p.nombre);
  const sigue = primerNombre(otra?.nombre);
  const datos = { nombre: primerNombre(nueva.nombre), titulo: titulo(nueva), sale, sigue, saleQuienPaga: p.paga, penalidad: hija.penalidad_centimos,
    urlPagar: urlCancelar(env, hija) };
  await Promise.all(conTraspaso
    ? [alPaciente(deps, env, nueva, correoTraspaso({ ...datos, sigueQuienPaga: Boolean(otra?.paga), explicito: Boolean(traspaso),
        segunda: traspaso ? cotizarSalida(nueva, 'ambos').penalidad_centimos : 0, limite })),
      avisarFijas(deps, env, correoEquipoTraspaso(nueva, { sale, sigue, cuota: nueva.cuota_centimos,
        faltan: Math.max(0, nueva.duracion_meses - nueva.cobros_aprobados), limite, penalidad: hija.penalidad_centimos, explicito: Boolean(traspaso) }))]
    : [alPaciente(deps, env, nueva, correoSalidaUno({ ...datos, cuota: nueva.cuota_centimos })),
      avisarFijas(deps, env, correoEquipoSalidaUno(nueva, { sale, sigue, penalidad: hija.penalidad_centimos }))]);
  return { ok: true, hija, pago, ...(conTraspaso ? { traspaso_limite: limite } : {}) };
}

// El batch falló después de bajar el monto. Mercado Pago vuelve al de las dos solo si la madre sigue con las dos
// personas: si otra salida ganó (o el batch se escribió y falló la respuesta), la mitad ya es lo que corresponde.
async function restaurarMonto(deps, env, s, orden) {
  let madre = null;
  try {
    madre = await sus.porId(deps.db, s.id);
  } catch (e) {
    console.error('releer la madre tras la salida', s.id, e);
  }
  if (madre && madre.personas !== 2) {
    const sigue = (await personasDe(deps.db, madre)).find((x) => x.orden === orden)?.sigue;
    return sigue ? { ok: false, status: 503, error: MSJ_BASE } : { ok: false, status: 409, error: MSJ_YA_SALIO };
  }
  try {
    if (!madre) throw new Error('no se pudo releer la madre');
    await deps.mp.actualizarMonto(s.mp_preapproval_id, s.cuota_centimos);
  } catch (e2) {
    console.error('restaurar el cobro de la pareja', s.id, e2);
    await avisarFijas(deps, env, correoEquipoAlerta({ asunto: 'Revisar cobro de una pareja',
      detalle: `${s.nombre}: se bajó su cobro mensual en Mercado Pago (${s.mp_preapproval_id}) a la mitad, pero no se pudo registrar la salida en la web ni volver al monto anterior. Revísalo a mano.` }));
  }
  return { ok: false, status: 503, error: MSJ_BASE };
}

// «Traspaso hecho» (lo marca el equipo): la persona que sigue ya autorizó su membresía nueva. Primero D1 (con la
// guarda del traspaso pendiente), sin penalidad; después se cancela la original en Mercado Pago. En ese orden, un
// aviso «cancelled» de Mercado Pago que llegue antes de la respuesta encuentra la fila ya cancelada y no cobra
// penalidad. Si Mercado Pago falla, cancelarSiSigueVivo avisa al equipo para cancelarla a mano.
export async function traspasoHecho(deps, env, s, { por }) {
  const sinPendiente = { ok: false, status: 409, error: 'Esa suscripción no tiene un traspaso pendiente.' };
  if (s.traspaso_estado !== 'pendiente' || s.estado !== 'activa') return sinPendiente;
  if (!(await sus.cerrarTraspaso(deps.db, { id: s.id, por, ahora: deps.ahora() }))) return sinPendiente;
  if (s.mp_preapproval_id) await cancelarSiSigueVivo(deps, env, s);
  return { ok: true };
}

// Cron de 15 min: los traspasos con el límite pasado. La original se cancela; si el traspaso fue explícito, con la
// penalidad de quien seguía, a cargo de quien paga (en su documento, como la de quien salió); si fue implícito, sin
// penalidad nueva. Idempotente: el UPDATE solo pasa con el traspaso pendiente, y quien lo gana cancela en Mercado
// Pago y avisa. Devuelve cuántas canceló.
export async function vencerTraspasos(deps, env, ahora) {
  let n = 0;
  for (const s of await sus.traspasosVencidos(deps.db, ahora)) {
    try {
      const explicito = s.traspaso_explicito === 1;
      const penalidad = explicito ? penalidadAlCancelar(s) : 0;
      if (!(await sus.vencerTraspaso(deps.db, { id: s.id, penalidad, cobros: s.cobros_aprobados, ahora }))) continue;
      n += 1;
      const f = await sus.porId(deps.db, s.id);
      if (f.mp_preapproval_id) await cancelarSiSigueVivo(deps, env, f);
      const hijas = await sus.hijasDe(deps.db, s.id);
      const sigue = primerNombre((await personasDe(deps.db, f)).find((x) => !hijas.some((h) => h.reserva_id === x.reserva_id))?.nombre) || 'la otra persona';
      // La penalidad de quien salió solo se nombra («además de la que ya tenías») si sigue pendiente.
      const previa = hijas.some((h) => h.penalidad_estado === 'pendiente' && h.penalidad_centimos > 0);
      const nueva = f.penalidad_estado === 'pendiente' ? f.penalidad_centimos : 0;
      await Promise.all([
        alPaciente(deps, env, f, correoTraspasoVencido({ nombre: primerNombre(f.nombre), titulo: titulo(f), sigue, penalidad: nueva, previa,
          urlPagar: urlCancelar(env, f) })),
        avisarFijas(deps, env, correoEquipoSuscripcion('traspaso_vencido', f, { sigue, penalidad: nueva,
          texto: `${sigue} no autorizó su membresía nueva antes del límite. La web canceló la suscripción original${nueva > 0
            ? ' y la penalidad de su salida quedó pendiente en el documento de quien paga'
            : explicito ? '' : `, sin penalidad: el traspaso fue porque ${nombrePasarela(f)} no deja bajar el monto, no un pedido de quien paga`}.` })),
      ]);
    } catch (e) {
      console.error('vencer traspaso', s.id, e);
    }
  }
  return n;
}
