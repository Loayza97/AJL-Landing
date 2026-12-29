// Culqi, la otra pasarela de la web (spec 2026-12-29-culqi-design). Habla con su API y traduce un cobro
// («charge») a la forma de un pago de Mercado Pago, para que la confirmación de siempre (confirmar.mjs) lo
// lea igual. Ejemplos reales de sus respuestas, con llaves de prueba: ejemplos-culqi.json. La guía de Culqi
// muestra otros nombres (response_code, currency): se aceptan los dos.
import { culqiConYape } from '../../src/data/pasarelas.js';
import { crearMensual, suscripcionDeCobro } from './culqi-mensual.mjs';

const API = 'https://api.culqi.com/v2';
const ESPERA_MS = 20000;
export const MARGEN_BUSQUEDA_MS = 5 * 60000; // el reloj de Culqi puede ir distinto al nuestro
// Lo que entrega la ventana de Culqi: token de tarjeta o de Yape. Nunca se guarda ni se registra.
const ORIGEN = /^(tkn|ype)_(test|live)_[A-Za-z0-9]{8,64}$/;
export const esOrigenCulqi = (v) => typeof v === 'string' && ORIGEN.test(v);
const EXITOSA = 'venta_exitosa';
const MSJ_RECHAZO = 'No pudimos cobrar con esa tarjeta. Prueba con otra o escríbenos por WhatsApp.';

// Interruptor: apagado salvo que CULQI_ABIERTO sea exactamente "1" y estén las dos llaves.
export const culqiAbierto = (env) => env?.CULQI_ABIERTO === '1' && Boolean(env.CULQI_PUBLIC_KEY && env.CULQI_SECRET_KEY);

export const MSJ_CULQI_APAGADO = 'El pago con este link no está disponible por ahora. Escríbenos por WhatsApp.';
// Lo que la página necesita para abrir la ventana de Culqi. El cobro mensual es solo con tarjeta y sin cuotas.
export const ventanaCulqi = (env, { titulo, montoCentimos, email, nombres, apellidos, mensual = false }) => ({ llave: env.CULQI_PUBLIC_KEY,
  monto_centimos: montoCentimos, titulo, email, nombres, apellidos, yape: !mensual && culqiConYape(montoCentimos), ...(mensual ? { mensual: true } : {}) });

const resultadoDe = (c) => c?.outcome?.type ?? c?.response_code ?? null;

export function comoPago(c) {
  const deSuscripcion = suscripcionDeCobro(c.description);
  const exitoso = resultadoDe(c) === EXITOSA;
  const devuelto = exitoso && c.amount > 0 && Number(c.amount_refunded) >= c.amount;
  const yape = String(c.source?.id ?? '').startsWith('ype_');
  const marca = c.source?.iin?.card_brand;
  return {
    id: c.id,
    status: devuelto ? 'refunded' : exitoso ? 'approved' : 'rejected',
    status_detail: c.outcome?.decline_code ?? resultadoDe(c),
    transaction_amount: c.amount / 100,
    currency_id: c.currency_code ?? c.currency ?? null,
    external_reference: c.metadata?.reserva_id ?? null,
    ...(deSuscripcion ? { suscripcion_id: deSuscripcion } : {}),
    payment_method_id: yape ? 'yape' : marca ? String(marca).toLowerCase() : null,
    transaction_details: { net_received_amount: Number(c.net_amount ?? 0) / 100 },
  };
}

const CAMPOS_3DS = ['eci', 'xid', 'cavv', 'protocolVersion', 'directoryServerTransactionId'];
const datos3ds = (tds) => Object.fromEntries(CAMPOS_3DS.filter((k) => typeof tds[k] === 'string').map((k) => [k, tds[k].slice(0, 200)]));

// El celular peruano va sin el 51.
const telefono = (v) => String(v ?? '').replace(/[^\d]/g, '').replace(/^51(?=9\d{8}$)/, '');

export function crearCulqi(env, fetchImpl = fetch) {
  const pedir = (ruta, cuerpo, metodo = cuerpo ? 'POST' : 'GET') => fetchImpl(`${API}${ruta}`, {
    method: metodo, signal: AbortSignal.timeout(ESPERA_MS),
    headers: { Authorization: `Bearer ${env.CULQI_SECRET_KEY}`, 'Content-Type': 'application/json' },
    ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}),
  });

  // Nunca lanza. «incierto»: no se sabe si se cobró (sin respuesta, error de Culqi o algo que no se entiende);
  // quien llama busca el cobro y jamás lo repite a ciegas. En los registros, solo el estado y el código.
  async function cobrar({ reservaId, montoCentimos, titulo, email, pagador = {}, origen, dispositivo = null, tds = null, cuotas = 0 }) {
    const tel = telefono(pagador.whatsapp);
    const cuerpo = {
      amount: montoCentimos, currency_code: 'PEN', capture: true, email, source_id: origen, description: String(titulo).slice(0, 80),
      installments: cuotas, metadata: { reserva_id: reservaId },
      antifraud_details: { ...(pagador.nombres?.length > 1 ? { first_name: pagador.nombres } : {}), ...(pagador.apellidos?.length > 1 ? { last_name: pagador.apellidos } : {}),
        ...(tel ? { phone_number: tel } : {}), ...(dispositivo ? { device_finger_print_id: dispositivo } : {}) },
      ...(tds ? { authentication_3DS: datos3ds(tds) } : {}),
    };
    let status = 0;
    let d;
    try {
      const r = await pedir('/charges', cuerpo);
      status = r.status;
      d = await r.json();
    } catch (e) {
      console.error('culqi cobrar: sin respuesta clara', status, e?.name);
      return { tipo: 'incierto' };
    }
    if (status === 200 && d?.action_code === 'REVIEW') return { tipo: '3ds' };
    if (status === 201 && d?.object === 'charge' && d.id && resultadoDe(d)) {
      if (resultadoDe(d) === EXITOSA) return { tipo: 'aprobado', pago: comoPago(d) };
      // Solo es rechazo si lo dice con todas sus letras: con un resultado desconocido pudo haber cobrado.
      if (!d.outcome?.decline_code && !/denegad|rechazad/i.test(resultadoDe(d))) {
        console.error('culqi cobrar: resultado desconocido', resultadoDe(d));
        return { tipo: 'incierto' };
      }
      return { tipo: 'rechazado', cargoId: d.id, codigo: comoPago(d).status_detail, mensaje: d.outcome?.user_message || MSJ_RECHAZO };
    }
    if (status >= 400 && status < 500 && status !== 429 && d?.object === 'error') {
      console.error('culqi cobrar: rechazado', status, d.type, d.code);
      // Sin cobro de por medio (un dato mal enviado, una llave mala), su mensaje no es para el paciente.
      return { tipo: 'rechazado', cargoId: d.charge_id ?? null, codigo: d.decline_code ?? d.code ?? d.type ?? null,
        mensaje: (d.charge_id && d.user_message) || MSJ_RECHAZO };
    }
    console.error('culqi cobrar: respuesta que no se entiende', status);
    return { tipo: 'incierto' };
  }

  async function leer(ruta) {
    const r = await pedir(ruta);
    if (!r.ok) throw new Error(`Culqi ${r.status} al consultar`);
    return r.json();
  }

  const obtenerCargo = async (id) => comoPago(await leer(`/charges/${encodeURIComponent(id)}`));

  // El cobro exitoso de una reserva, o null. La lista de Culqi se filtra por correo, monto y fecha; el id de
  // la reserva se compara aquí. Lanza si no se pudo consultar: «no pude ver» no es «no hay cobro».
  async function buscarCargo({ reservaId, email, montoCentimos, desde }) {
    const q = new URLSearchParams({ email, amount: String(montoCentimos), creation_date_from: String(desde.getTime()),
      creation_date_to: String(Date.now() + 60000), limit: '50' });
    const d = await leer(`/charges?${q}`);
    const c = (d.data ?? []).find((x) => x.metadata?.reserva_id === reservaId && resultadoDe(x) === EXITOSA);
    return c ? comoPago(c) : null;
  }

  return { cobrar, obtenerCargo, buscarCargo, mensual: crearMensual({ pedir, obtenerCargo, telefono, datos3ds }) };
}
