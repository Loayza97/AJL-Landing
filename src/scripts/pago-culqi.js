// Pago con Culqi (spec 2026-12-29-culqi-design), en /reservar/, /suscribirse/ y la penalidad de /suscripcion/cancelar/: abre su ventana, recibe un token y se lo pasa a
// nuestro servidor, que es quien cobra. La tarjeta se escribe en la ventana de Culqi: aquí nunca se ve. Si el
// banco pide validar (3DS), se muestra y se manda el segundo pedido.
//
// Regla: si no se sabe si se cobró (sin red, respuesta ilegible), el resultado es «revisando», nunca «error».
// Con «error» la página deja pagar de nuevo.
const SCRIPTS = ['https://js.culqi.com/checkout-js', 'https://3ds.culqi.com'];
const MSJ_ABRIR = 'No pudimos abrir la ventana de pago. Revisa tu conexión e intenta de nuevo.';
const MSJ_3DS = 'Tu banco no terminó de validar el pago y no se cobró nada. Intenta de nuevo o usa otra tarjeta.';
const PAGADA = ['confirmada', 'pagada_sin_hora', 'activa', 'terminada', 'pagada']; // cita, plan mensual o penalidad

const cargar = (src) => new Promise((ok, mal) => {
  const s = Object.assign(document.createElement('script'), { src, async: true, onload: ok, onerror: () => mal(new Error(src)) });
  document.head.append(s);
});
async function cargarDeCulqi() {
  await Promise.all([window.CulqiCheckout ? null : cargar(SCRIPTS[0]), window.Culqi3DS ? null : cargar(SCRIPTS[1])]);
}
async function pedirCobro(cuerpo, ruta) {
  const r = await fetch(ruta, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
  return { status: r.status, cuerpo: await r.json().catch(() => null) };
}

// Abre la ventana y espera un token, o null si la persona la cierra. Un error de tarjeta lo muestra la misma
// ventana, que sigue abierta. Además del aviso de cierre se mira si sigue abierta: a veces se cierra sin avisar.
function pedirToken({ ventana, datos, cadaMs }) {
  return new Promise((listo) => {
    const metodos = { tarjeta: true, yape: datos.yape === true };
    const caja = new ventana.CulqiCheckout(datos.llave, {
      settings: { title: 'AJL Nutrición', currency: 'PEN', amount: datos.monto_centimos },
      client: { email: datos.email, firstName: datos.nombres, lastName: datos.apellidos },
      options: { lang: 'es', installments: !datos.mensual, modal: true, paymentMethods: metodos, paymentMethodsSort: Object.keys(metodos) },
      appearance: { theme: 'default', menuType: 'sliderTop', defaultStyle: { bannerColor: '#1a1a1a', buttonBackground: '#c9a227', buttonTextColor: '#1a1a1a' } },
    });
    let hecho = false;
    let reloj = null;
    const terminar = (token) => {
      if (hecho) return;
      hecho = true;
      clearTimeout(reloj);
      caja.close();
      listo(token);
    };
    caja.culqi = () => { if (caja.token) terminar(caja.token); };
    caja.closeCheckout = () => terminar(null);
    caja.open();
    let abierta = false;
    const mirar = () => {
      if (caja.isOpen) abierta = true;
      else if (abierta) { terminar(null); return; }
      reloj = setTimeout(mirar, cadaMs);
    };
    mirar();
  });
}

// La validación del banco. Devuelve sus datos, o null si falló, se cerró o no terminó a tiempo.
function validar3ds({ ventana, datos, token, esperaMs }) {
  return new Promise((listo) => {
    const lib = ventana.Culqi3DS;
    let reloj = null;
    const terminar = (r) => {
      clearTimeout(reloj);
      ventana.removeEventListener('message', oir);
      listo(r);
    };
    // La librería avisa con mensajes de la propia página; los de otro sitio no cuentan.
    const oir = (e) => {
      if (e.origin !== ventana.location.origin || !e.data || typeof e.data !== 'object') return;
      if (e.data.parameters3DS) terminar(e.data.parameters3DS);
      else if (e.data.error && 'parameters3DS' in e.data) terminar(null);
    };
    ventana.addEventListener('message', oir);
    reloj = setTimeout(() => terminar(null), esperaMs);
    lib.options = { showModal: true, showLoading: true, showIcon: true, closeModalAction: () => terminar(null) };
    lib.settings = { charge: { totalAmount: datos.monto_centimos, returnUrl: ventana.location.href }, card: { email: token.email || datos.email } };
    lib.initAuthentication(token.id);
  });
}

// La huella del dispositivo ayuda contra el fraude; si no llega pronto, se paga sin ella.
const huellaDe = (lib, ms) => Promise.race([
  Promise.resolve().then(() => lib.generateDevice()).then((x) => (typeof x === 'string' ? x : null)).catch(() => null),
  new Promise((ok) => setTimeout(() => ok(null), ms)),
]);

// cuerpo: lo que identifica qué se paga, para la ruta que cobra.
export async function pagarConCulqi({ cuerpo, datos, ruta = '/api/reservas/cobrar-culqi', ventana = window, cargarScripts = cargarDeCulqi, pedir = pedirCobro,
  cadaMs = 500, espera3dsMs = 10 * 60000, huellaMs = 4000 }) {
  let huella;
  let token;
  try {
    await cargarScripts();
    ventana.Culqi3DS.publicKey = datos.llave;
    huella = huellaDe(ventana.Culqi3DS, huellaMs);
    token = await pedirToken({ ventana, datos, cadaMs });
  } catch (e) {
    console.error('ventana de Culqi', e?.name);
    return { estado: 'error', mensaje: MSJ_ABRIR };
  }
  if (!token) return { estado: 'cerrada' };

  const cuotas = Number(token.metadata?.installments) || 0;
  const cobrar = async (tds) => {
    let r;
    try {
      r = await pedir({ ...cuerpo, origen: token.id, dispositivo: await huella, cuotas, ...(tds ? { tds } : {}) }, ruta);
    } catch {
      return { estado: 'revisando' };
    }
    const c = r.cuerpo;
    if (r.status === 200 && c?.requiere_3ds) return { estado: '3ds' };
    if (r.status === 200 && PAGADA.includes(c?.estado)) return { estado: c.estado };
    if (r.status === 402) return { estado: 'rechazada', mensaje: c?.error };
    if (r.status === 410) return { estado: 'vencida', mensaje: c?.error };
    // Rechazos de nuestro servidor antes de cobrar (datos, reserva inexistente, Culqi apagado).
    if ([400, 404, 503].includes(r.status) && c?.error) return { estado: 'error', mensaje: c.error };
    return { estado: 'revisando' };
  };

  let res = await cobrar(null);
  if (res.estado === '3ds') {
    let tds = null;
    try {
      tds = await validar3ds({ ventana, datos, token, esperaMs: espera3dsMs });
    } catch (e) {
      console.error('3DS de Culqi', e?.name);
    }
    res = tds ? await cobrar(tds) : { estado: 'error', mensaje: MSJ_3DS };
    if (res.estado === '3ds') res = { estado: 'error', mensaje: MSJ_3DS };
  }
  try { ventana.Culqi3DS.reset(); } catch { /* solo limpia su ventana */ }
  return res;
}
