// Culqi mensual de mentira para las pruebas: guarda las suscripciones en memoria y se comporta como lo visto con sus
// llaves de prueba (el primer cobro sale solo; con la tarjeta rechazada, la suscripción queda viva).
// o: primero ('cobrado' | 'rechazado'), tarda (lecturas sin cobro), sinRespuesta (la crea pero no contesta), nuncaLlego,
// noCancela y tarjeta (la respuesta de guardarTarjeta, o un Error).
import { crearMensual } from './culqi-mensual.mjs';

export function culqiMensualFalso(o = {}) {
  o = { primero: 'cobrado', tarda: 0, ...o };
  const creadas = [];
  const pagos = {};
  const planes = {};
  const clientes = [];
  let n = 0;
  const nuevo = (x, estado) => {
    const id = `chr_test_${String(++n).padStart(8, '0')}`;
    x.cobros.push({ id, estado, error: estado === 'rechazado' ? 'Sin fondos' : null, montoCentimos: x.monto });
    pagos[id] = { id, status: estado === 'cobrado' ? 'approved' : 'rejected', status_detail: estado === 'cobrado' ? 'venta_exitosa' : 'insufficient_funds', transaction_amount: x.monto / 100,
      currency_id: 'PEN', external_reference: null, suscripcion_id: x.sus, payment_method_id: 'visa', transaction_details: { net_received_amount: x.monto / 100 - 15 } };
  };
  const buscar = (id) => { const x = creadas.find((y) => y.id === id); if (!x) throw new Error('Culqi 404'); return x; };
  const obtenerCargo = async (id) => { if (!pagos[id]) throw new Error('Culqi 404'); return pagos[id]; };
  // Las rutas de Culqi que usa el cliente de verdad: así la traducción (comoMp) también se prueba.
  const responder = (status, d) => ({ status, json: async () => d });
  const pedir = async (ruta, cuerpo, metodo = cuerpo ? 'POST' : 'GET') => {
    // Como Culqi: el mismo cliente no se puede crear dos veces.
    if (ruta.startsWith('/customers?')) return responder(200, { data: clientes });
    if (ruta === '/customers') {
      if (clientes.some((c) => c.email === cuerpo.email)) return responder(429, { object: 'error', code: 'CNP0389' });
      clientes.push({ id: 'cus_test_1', email: cuerpo.email });
      return responder(201, { id: 'cus_test_1' });
    }
    if (ruta === '/cards') {
      if (o.tarjeta instanceof Error) throw o.tarjeta;
      if (o.tarjeta?.tipo === '3ds') return responder(200, { action_code: 'REVIEW' });
      if (o.tarjeta?.tipo === 'rechazado') return responder(400, { object: 'error', type: 'card_error', user_message: o.tarjeta.mensaje });
      return responder(201, { id: 'crd_test_1' });
    }
    if (ruta === '/recurrent/plans/create') {
      // Como Culqi: solo letras, números y espacios, y ningún nombre repetido.
      if (![cuerpo.name, cuerpo.description].every((x) => /^[\p{L}\d ]{5,250}$/u.test(x)) || Object.values(planes).some((p) => p.name === cuerpo.name)) return responder(400, { object: 'error', param: 'name' });
      const id = `pln_test_${++n}`;
      planes[id] = cuerpo;
      return responder(201, { id });
    }
    if (ruta === '/recurrent/subscriptions/create') {
      if (o.nuncaLlego) throw new Error('red');
      const x = { id: `sxn_test_${++n}`, plan: cuerpo.plan_id, sus: cuerpo.metadata.suscripcion_id, monto: planes[cuerpo.plan_id].amount, viva: true, cobros: [], faltan: o.tarda };
      creadas.push(x);
      if (o.sinRespuesta) throw new Error('red');
      return responder(201, { id: x.id, status: 1 });
    }
    if (ruta.startsWith('/recurrent/subscriptions?')) {
      const plan = new URLSearchParams(ruta.split('?')[1]).get('plan_id');
      return responder(200, { data: creadas.filter((x) => x.plan === plan).map((x) => ({ id: x.id })) });
    }
    const x = buscar(ruta.split('/').at(-1));
    if (metodo === 'DELETE') {
      if (o.noCancela) return responder(500, {});
      const estaba = x.viva;
      x.viva = false;
      return estaba ? responder(200, { deleted: true }) : responder(400, { object: 'error' });
    }
    if (!x.cobros.length && x.viva && x.faltan-- <= 0) nuevo(x, o.primero);
    return responder(200, { id: x.id, status: x.viva ? 3 : 4, next_billing_date: Date.parse('2027-01-29T15:00:00Z') / 1000, plan: { plan_id: x.plan, amount: x.monto },
      periods: [{ charges: x.cobros.map((c) => ({ charge_id: c.id, charger_status: c.estado === 'cobrado' ? 1 : 2, error: c.error ?? '', amount: c.montoCentimos })) }] });
  };
  return { o, creadas, pagos, planes, obtenerCargo, vivas: () => creadas.filter((x) => x.viva), cortar: () => { creadas.at(-1).viva = false; }, cobrar: (estado) => nuevo(creadas.at(-1), estado),
    mensual: crearMensual({ pedir, obtenerCargo, telefono: (v) => v, datos3ds: (v) => v }) };
}
