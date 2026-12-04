// Plan Parejas, cobro mensual: salida de una persona (spec 2026-12-02, «Cancelación y penalidad»).
// Una sola suscripción de Mercado Pago por la pareja (la madre, personas = 2). Si sale una persona, su
// penalidad (por persona) queda en una fila hija y el cobro baja a la mitad; la otra sigue en la madre,
// ya con los valores de una persona. Si salen las dos, o sale la que quedaba, se cancela la madre como
// en los planes individuales.
import * as sus from './repo.mjs';
import { reservasDePareja } from '../reservas/repo.mjs';
import { condicionesSuscripcion, penalidadAlCancelar, detallePenalidad } from './calculo.mjs';
import { correoSalidaUno, correoEquipoSalidaUno } from './correos.mjs';
import { alPaciente, urlCancelar } from './procesar.mjs';
import { urlPagoPenalidad } from './penalidad.mjs';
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
// El traspaso (y la salida sin cambio de monto, con MP_CAMBIO_MONTO apagado) es la tarea 8.
const MSJ_SIN_TRASPASO = 'Por ahora esta opción no está disponible en la web. Escríbenos por WhatsApp y lo vemos contigo.';

// Sale la persona `orden` y la otra sigue. En este orden: (1) baja el monto en Mercado Pago, y si no se puede,
// nada cambia; (2) en un batch, la hija y la madre a valores por persona; (3) si pide pagar y hay penalidad,
// el pago de la hija; (4) correo a quien paga y aviso al equipo.
export async function salirUno(deps, env, s, { orden, pagar = false, traspaso = false }) {
  const personas = await personasDe(deps.db, s);
  const p = personas.find((x) => x.orden === orden);
  if (!p) return { ok: false, status: 400, error: 'No encontramos a esa persona en el plan.' };
  if (!p.sigue) return { ok: false, status: 409, error: 'Esa persona ya dejó el plan.' };
  if (s.estado !== 'activa' || s.personas !== 2 || !s.mp_preapproval_id) {
    return { ok: false, status: 409, error: 'Antes del primer cobro solo se puede cancelar el plan de las dos personas.' };
  }
  if (traspaso || env.MP_CAMBIO_MONTO !== '1') return { ok: false, status: 503, error: MSJ_SIN_TRASPASO };

  try {
    await deps.mp.actualizarMonto(s.mp_preapproval_id, s.cuota_centimos / 2);
  } catch (e) {
    console.error('bajar el cobro de la pareja', s.id, e);
    return { ok: false, status: 502, error: MSJ_MP };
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
        cuota: uno.cuota_centimos, precioMes: uno.precio_mes_centimos, precio3m: uno.precio_3m_centimos, penalidad, ahora })) {
        hija = await sus.porId(deps.db, id);
        break;
      }
      madre = await sus.porId(deps.db, s.id);
      const sigue = (await personasDe(deps.db, madre)).find((x) => x.orden === orden)?.sigue;
      // Otra salida ganó (la misma persona o la otra): el monto que se pidió ya es el que corresponde.
      if (!sigue || madre.estado !== 'activa' || madre.personas !== 2) return { ok: false, status: 409, error: 'Esa persona ya dejó el plan.' };
    }
    if (!hija) throw new Error('salirUno: conflicto de concurrencia');
  } catch (e) {
    console.error('salida de una persona (base)', s.id, e);
    // Mercado Pago ya cobra la mitad y la base no cambió: se intenta volver al monto de las dos.
    try {
      await deps.mp.actualizarMonto(s.mp_preapproval_id, s.cuota_centimos);
    } catch (e2) {
      console.error('restaurar el cobro de la pareja', s.id, e2);
      await avisarFijas(deps, env, correoEquipoAlerta({ asunto: 'Revisar cobro de una pareja',
        detalle: `${s.nombre}: se bajó su cobro mensual en Mercado Pago (${s.mp_preapproval_id}) a la mitad, pero no se pudo registrar la salida en la web ni volver al monto anterior. Revísalo a mano.` }));
    }
    return { ok: false, status: 503, error: MSJ_BASE };
  }

  let url;
  if (pagar && hija.penalidad_centimos > 0) {
    try {
      url = await urlPagoPenalidad(env, deps, hija);
    } catch (e) {
      // La salida ya vale; la penalidad queda pendiente y se puede pagar desde el link del correo.
      console.error('pago de la penalidad de la hija', hija.id, e);
    }
  }

  const nueva = await sus.porId(deps.db, s.id);
  const otra = personas.find((x) => x.orden !== orden);
  const sale = primerNombre(p.nombre);
  const sigue = primerNombre(otra?.nombre);
  await Promise.all([
    alPaciente(deps, env, nueva, correoSalidaUno({ nombre: primerNombre(nueva.nombre), titulo: titulo(nueva), sale, sigue, saleQuienPaga: p.paga,
      cuota: nueva.cuota_centimos, penalidad: hija.penalidad_centimos, urlPagar: urlCancelar(env, hija) })),
    avisarFijas(deps, env, correoEquipoSalidaUno(nueva, { sale, sigue, penalidad: hija.penalidad_centimos })),
  ]);
  return { ok: true, hija, ...(url ? { url } : {}) };
}
