// Cobro mensual con Culqi: Culqi guarda la tarjeta, cobra cada mes y corta al llegar a los cobros del plan (spec
// 2026-12-29-culqi-design). Lo que se comprobó con llaves de prueba está en esa spec. Lo monta culqi.mjs.
// Solo `crear` puede cobrar: el primer cobro sale segundos después. Lo anterior (cliente, tarjeta, plan) no mueve plata.
const MES = 3; // interval_unit_time
const CANCELADA = 4;
const COBRADO = 1;
const RUTA = '/recurrent/subscriptions';
const MSJ_TARJETA = 'No pudimos registrar esa tarjeta. Prueba con otra o escríbenos por WhatsApp.';
// Los nombres de un plan: solo letras, números y espacios. Los de una persona: letras latinas, de 2 a 50.
const deplan = (v) => String(v).replace(/[^\p{L}\d]+/gu, ' ').trim();
const deGente = (v) => { const x = String(v ?? '').normalize('NFKC').replace(/[^\p{Script=Latin}'. -]+/gu, '').trim().slice(0, 50); return x.length > 1 ? x : ''; };
const iso = (s) => (Number(s) > 0 ? new Date(Number(s) * 1000).toISOString() : null);

// El id de nuestra suscripción viaja en el short_name del plan, y Culqi lo repite en la descripción de cada cobro.
export const suscripcionDeCobro = (descripcion) => String(descripcion ?? '').match(/^Subs ([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})-\d+$/)?.[1] ?? null;

export function crearMensual({ pedir, obtenerCargo, telefono, datos3ds }) {
  async function json(ruta, opciones) {
    const r = await pedir(ruta, opciones?.cuerpo, opciones?.metodo);
    return { status: r.status, d: await r.json().catch(() => null) };
  }
  async function exigir(ruta, opciones) {
    const { status, d } = await json(ruta, opciones);
    if (status < 200 || status > 299) throw new Error(`Culqi ${status} en ${ruta.split('?')[0]}: ${d?.param ?? d?.type ?? ''}`);
    return d;
  }

  // Culqi admite un solo cliente por correo y bloquea un rato el pedido repetido (429): primero se busca, y solo si no
  // está se crea. Pide una dirección y la web no la tiene.
  async function buscarCliente(email) {
    const { data } = await exigir(`/customers?${new URLSearchParams({ email, limit: '10' })}`);
    return data?.find((c) => c.email?.toLowerCase() === email.toLowerCase())?.id ?? null;
  }
  async function cliente({ email, nombre, whatsapp }) {
    const ya = await buscarCliente(email);
    if (ya) return ya;
    const [primero, ...resto] = String(nombre ?? '').trim().split(/\s+/);
    const first = deGente(primero) || 'Paciente';
    const { status, d } = await json('/customers', { cuerpo: { first_name: first, last_name: deGente(resto.join(' ')) || first, email,
      address: 'Sin dirección', address_city: 'Lima', country_code: 'PE', phone_number: telefono(whatsapp) } });
    if (status === 201 && d?.id) return d.id;
    // Otro pedido pudo crearlo entre la búsqueda y ahora.
    const creado = status === 429 || d?.param === 'email' ? await buscarCliente(email) : null;
    if (creado) return creado;
    throw new Error(`Culqi ${status} al crear el cliente: ${d?.param ?? d?.type ?? ''}`);
  }

  // Lanza si Culqi no responde: todavía no se cobró nada, se puede intentar de nuevo.
  async function guardarTarjeta({ email, nombre, whatsapp, origen, tds = null }) {
    const { status, d } = await json('/cards', { cuerpo: { customer_id: await cliente({ email, nombre, whatsapp }), token_id: origen,
      ...(tds ? { authentication_3DS: datos3ds(tds) } : {}) } });
    if (status === 200 && d?.action_code === 'REVIEW') return { tipo: '3ds' };
    if (status === 201 && d?.id) return { tipo: 'lista', tarjetaId: d.id };
    if (status >= 400 && status < 500 && status !== 429) {
      console.error('culqi tarjeta: rechazada', status, d?.type, d?.code);
      return { tipo: 'rechazado', mensaje: (d?.type === 'card_error' && d.user_message) || MSJ_TARJETA };
    }
    throw new Error(`Culqi ${status} al guardar la tarjeta`);
  }

  // Un plan por intento, como con Mercado Pago: así una suscripción sin respuesta se encuentra por su plan. Culqi no
  // admite dos planes con el mismo nombre, así que el nombre termina con la suscripción y el intento (un entero).
  async function crearPlan({ suscripcionId, intento, titulo, cuotaCentimos, cobros }) {
    const d = await exigir('/recurrent/plans/create', { cuerpo: { name: `${deplan(`AJL ${titulo}`).slice(0, 30).trim()} ${suscripcionId.slice(0, 8)} ${intento}`, short_name: `${suscripcionId}-${intento}`,
      description: deplan(`AJL Nutrición ${titulo}`).slice(0, 250), amount: cuotaCentimos, currency: 'PEN', interval_unit_time: MES, interval_count: cobros ?? 0,
      initial_cycles: { count: 0, has_initial_charge: false, amount: 0, interval_unit_time: 1 }, metadata: { suscripcion_id: suscripcionId } } });
    if (!d?.id) throw new Error('Culqi: plan sin id');
    return d.id;
  }

  // Nunca lanza. «incierto»: puede haber quedado creada y cobrando; se busca por su plan y jamás se repite a ciegas.
  async function crear({ tarjetaId, planId, suscripcionId }) {
    let r;
    try {
      r = await json(`${RUTA}/create`, { cuerpo: { card_id: tarjetaId, plan_id: planId, tyc: true, metadata: { suscripcion_id: suscripcionId } } });
    } catch (e) {
      console.error('culqi suscribir: sin respuesta', e?.name);
      return { tipo: 'incierto' };
    }
    if (r.status === 201 && r.d?.id) return { tipo: 'creada', id: r.d.id };
    console.error('culqi suscribir', r.status, r.d?.type, r.d?.param);
    return { tipo: r.status >= 400 && r.status < 500 && r.status !== 429 && r.d?.object === 'error' ? 'rechazado' : 'incierto' };
  }

  async function leer(id) {
    const d = await exigir(`${RUTA}/${encodeURIComponent(id)}`);
    return { id: d.id, planId: d.plan?.plan_id ?? null, viva: d.status !== CANCELADA, proximo: iso(d.next_billing_date), montoCentimos: d.plan?.amount ?? null,
      cobros: (d.periods ?? []).flatMap((p) => p.charges ?? []).filter((c) => c?.charge_id).map((c) => ({ id: c.charge_id,
        estado: c.charger_status === COBRADO ? 'cobrado' : 'rechazado', error: c.error || null, montoCentimos: c.amount })) };
  }
  const porPlan = async (planId) => (await exigir(`${RUTA}?${new URLSearchParams({ plan_id: planId, limit: '10' })}`)).data?.[0]?.id ?? null;

  // Lanza si no quedó cancelada. Una ya cancelada, o que terminó sus cobros, da error en Culqi: también vale.
  async function cancelar(id) {
    let status = 0;
    let d = null;
    try {
      ({ status, d } = await json(`${RUTA}/${encodeURIComponent(id)}`, { metodo: 'DELETE' }));
    } catch (e) {
      console.error('culqi cancelar: sin respuesta', e?.name);
    }
    if (status === 200 || /cancelada o finalizada/i.test(d?.merchant_message ?? '')) return;
    if ((await leer(id)).viva) throw new Error(`Culqi ${status} al cancelar`);
  }

  // La parte del cliente de Mercado Pago que usan procesar.mjs, las bajas y el traspaso, hablando con Culqi.
  const comoCobro = (susId, c) => ({ id: `${susId}:${c.id}`, preapproval_id: susId, payment: { id: c.id }, transaction_amount: c.montoCentimos / 100, status: 'processed' });
  const comoMp = {
    obtenerPago: obtenerCargo,
    cancelarSuscripcion: cancelar,
    obtenerSuscripcion: async (id) => {
      const s = await leer(id);
      return { id: s.id, status: s.viva ? 'authorized' : 'cancelled', next_payment_date: s.proximo, preapproval_plan_id: s.planId };
    },
    buscarCobrosSuscripcion: async (id) => (await leer(id)).cobros.map((c) => comoCobro(id, c)),
    obtenerCobroSuscripcion: async (id) => {
      const [susId, cargoId] = String(id).split(':');
      const c = (await leer(susId)).cobros.find((x) => x.id === cargoId);
      return c ? comoCobro(susId, c) : null;
    },
    desactivarPlan: async () => {}, // cada plan es de un solo intento y nadie más puede pagarlo
    actualizarMonto: async () => { throw new Error('Culqi no permite cambiar el monto de un plan'); },
  };

  return { guardarTarjeta, crearPlan, crear, leer, porPlan, cancelar, comoMp };
}
