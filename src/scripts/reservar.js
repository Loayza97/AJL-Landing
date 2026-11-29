// Controlador del flujo /reservar/: P1 acompañamiento → P2 duración → P3 hora
// → P4 datos → Mercado Pago. Montos, disponibilidad y vencimientos los decide
// el servidor; esta página solo guía.
import { NOMBRE_MODALIDAD, nodoDonde } from './donde.js';
import { montarSelector } from './selector-horas.js';
import { formatoSoles, ordenDuraciones } from '../data/duraciones.js';
import { validarDatos, hoyEnLima, pideConsentimientoTutor } from '../data/validar-datos.js';
import { telefonoCompleto, placeholderTelefono } from '../data/telefono.js';
import { destinoLink } from '../data/links-reserva.js';
import { bfActivo, descuentoDe, precioMesBf } from '../data/blackfriday.js';

const catalogo = JSON.parse(document.getElementById('catalogo').textContent);
const $ = (s) => document.querySelector(s);
const soles = (c) => formatoSoles(Math.round(c / 100));
// ¿Está abierto el pago mensual? Lo decide el servidor (SUSCRIPCIONES_ABIERTAS); si no se puede saber, se asume que no.
const suscripcionesAbiertas = fetch('/api/reservas/opciones', { cache: 'no-store' })
  .then((r) => r.json()).then((d) => d?.suscripciones === true).catch(() => false);
const estado = { producto: null, duracion: null, forma: 'completo', reserva: null, reloj: null, selector: null };
const params = new URLSearchParams(location.search);

const h = (tag, cls, texto) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (texto != null) e.textContent = texto;
  return e;
};

function tarjetaDuracion(o, precioMes) {
  const b = h('button', 'rs-dur');
  b.type = 'button';
  b.dataset.duracion = String(o.meses);
  // Black Friday: insignia con el % y, en el mes suelto, el precio con descuento. Van los dos
  // precios (`bf` y `bf-no`) para que al vencer se vea el regular sin recargar.
  const oferta = bfActivo();
  const precioOferta = oferta && o.meses === 1 ? precioMesBf(estado.producto) : null;
  if (oferta) {
    const d = h('span', 'bf bf-dscto');
    d.append(h('small', null, 'Black Friday'), `−${descuentoDe(estado.producto, o.meses)}%`);
    b.append(d);
  }
  b.append(h('b', 'rs-dur-t', o.meses === 1 ? 'Mes a mes' : `${o.meses} meses`));
  const precio = h('span', 'rs-dur-p');
  if (o.ahorro) precio.append(h('s', null, formatoSoles(precioMes)));
  if (precioOferta) {
    precio.append(h('s', 'bf', formatoSoles(precioMes)), h('strong', 'bf', formatoSoles(precioOferta)),
      h('strong', 'bf-no', formatoSoles(o.porMes)), h('small', null, 'al mes'));
  } else precio.append(h('strong', null, formatoSoles(o.porMes)), h('small', null, 'al mes'));
  b.append(precio);
  if (o.meses === 1) {
    b.append(h('span', 'rs-dur-d', 'Pagas cada mes, sin compromiso'));
  } else {
    b.append(h('span', 'rs-dur-d', `${formatoSoles(o.total)} en total`));
    b.append(h('span', 'rs-dur-cuotas', 'Puedes pagarlo en cuotas'));
    b.append(h('span', 'rs-dur-d', `Si viajas, puedes congelarlo ${o.congelarSemanas} ${o.congelarSemanas === 1 ? 'semana' : 'semanas'}`));
    b.append(h('span', 'rs-ahorro', `Ahorras ${formatoSoles(o.ahorro)} (${o.ahorroPct}%)`));
  }
  b.append(h('span', 'rs-btn rs-dur-cta', 'Elegir'));
  return b;
}

function irA(paso) {
  document.querySelectorAll('.rs-paso').forEach((s) => { s.hidden = s.dataset.paso !== paso; });
  // Black Friday solo se ve en los pasos 1 y 2 (src/styles/blackfriday.css).
  if (document.body) document.body.dataset.rsPaso = paso;
  window.scrollTo(0, 0);
}

// La barra de direcciones lleva el producto y la duración elegidos, así el link se
// puede copiar y abre en el mismo paso (Joaquín, 2026-10-26). Los demás parámetros (utm…) quedan.
function marcarUrl(plan, meses, forma) {
  try {
    const u = new URL(location.href);
    if (plan) u.searchParams.set('plan', plan); else u.searchParams.delete('plan');
    if (meses) u.searchParams.set('meses', String(meses)); else u.searchParams.delete('meses');
    if (forma === 'mensual') u.searchParams.set('forma', 'mensual'); else u.searchParams.delete('forma');
    history.replaceState(history.state, '', u);
  } catch {}
}

function medir(evento, extra = {}) {
  try {
    if (typeof window.gtag === 'function') window.gtag('event', evento.ga, extra.ga || {});
    if (typeof window.fbq === 'function') window.fbq('track', evento.meta, extra.meta || {});
  } catch {}
}

function elegirProducto(id) {
  estado.producto = id;
  estado.forma = 'completo';
  $('#p2-forma').hidden = true;
  marcarUrl(id);
  const plan = catalogo[id];
  if (plan.mensual) {
    $('#p2-plan').textContent = `${plan.nombre}, con tu plan y tu seguimiento entre sesiones.`;
    const precioMes = plan.duraciones.find((o) => o.meses === 1).porMes;
    // De la más barata al mes a la más cara (Alejandro, 23-nov-2026).
    $('#p2-opciones').replaceChildren(...ordenDuraciones(plan.duraciones).map((o) => tarjetaDuracion(o, precioMes)));
    // Con el pago mensual abierto, los paquetes también se pueden pagar mes a mes (Alejandro, 29-nov-2026).
    suscripcionesAbiertas.then((abiertas) => {
      if (abiertas) document.querySelectorAll('.rs-dur-cuotas').forEach((e) => { e.textContent = 'Puedes pagarlo mes a mes o en cuotas'; });
    });
    const caja = $('#p2-consultas');
    const lista = h('ul', 'rs-incluye-lista');
    lista.append(...plan.incluye.map((t) => h('li', null, t)));
    caja.replaceChildren(h('b', null, 'Incluye:'), lista);
    irA('p2');
  } else {
    estado.duracion = 1;
    abrirP3();
  }
}

// «¿Cómo quieres pagar?»: pago mensual automático o pago completo (suscripciones, 2026-10-28).
function opcionesForma(d) {
  const s = d.sus;
  const caja = (titulo, precio, puntos) => {
    const frag = document.createDocumentFragment();
    frag.append(h('b', 'rs-forma-t', titulo), h('strong', 'rs-forma-p', precio));
    const ul = h('ul');
    ul.append(...puntos.map((t) => h('li', null, t)));
    frag.append(ul);
    return frag;
  };
  $('#p2-mensual').replaceChildren(caja('Pago mensual automático', `${soles(s.cuota_centimos)} cada mes`, s.cobros
    ? [`Son ${s.cobros} cobros y termina solo, sin renovación`, 'Se cobra solo con tarjeta de crédito o débito', 'Cancelas cuando quieras con un botón en cada recibo',
      'Si cancelas antes de terminar, pagas la diferencia de los meses usados con el precio mes a mes',
      // Congelamiento en pago mensual (Joaquín, 2026-10-29): manual; los cobros siguen y se suman días al final.
      `Si viajas, avísanos: tus cobros siguen en su fecha y te sumamos ${d.congelarSemanas} ${d.congelarSemanas === 1 ? 'semana' : 'semanas'} de servicio al final`]
    : ['Se cobra solo cada mes con tarjeta de crédito o débito', 'Cancelas cuando quieras, sin penalidad']));
  $('#p2-completo').replaceChildren(caja(d.meses === 1 ? 'Pagar este mes' : 'Pago completo', soles(d.total * 100),
    d.meses === 1 ? ['Una sola vez, con tarjeta o Yape', 'El próximo mes decides si sigues'] : ['Con tarjeta o Yape', 'Con tarjeta de crédito, hasta 12 cuotas']));
  document.querySelectorAll('[name=forma]').forEach((r) => { r.checked = false; });
  estado.forma = 'completo';
  $('#p2-seguir').disabled = true;
  $('#p2-forma').hidden = false;
  $('#p2-forma').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

function abrirP3(mensaje = '') {
  $('#p3-error').textContent = mensaje;
  irA('p3');
  if (estado.selector) { estado.selector.recargar(); return; }
  estado.selector = montarSelector($('#p3-selector'), { producto: estado.producto, duracion: estado.duracion, onElegir: apartar });
}

// La hora apartada se recuerda en el navegador hasta que vence su plazo, para
// soltarla si la persona elige otra (también si cerró la pestaña y volvió).
const CLAVE_APARTADA = 'ajl_reserva_apartada';
function horaApartada() {
  if (estado.reserva?.token) return estado.reserva.token;
  try {
    const g = JSON.parse(localStorage.getItem(CLAVE_APARTADA) || 'null');
    if (g && Date.parse(g.hasta) > Date.now()) return g.token;
    localStorage.removeItem(CLAVE_APARTADA);
    return null;
  } catch { return null; }
}

// Versión del botón de la portada que vio (prueba A/B), para medir reservas pagadas por versión.
function varianteHero() {
  try { const v = localStorage.getItem('ajl_ab_hero'); return v === 'a' || v === 'b' ? `hero_${v}` : null; } catch { return null; }
}

async function apartar(eleccion) {
  $('#p3-error').textContent = 'Apartando tu hora…';
  try {
    const r = await fetch('/api/reservas/apartar', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ producto: estado.producto, duracion: estado.duracion, forma: estado.forma, ...eleccion, liberar: horaApartada(), variante: varianteHero() }),
    });
    const d = await r.json();
    if (!r.ok) { $('#p3-error').textContent = d.error || 'Esa hora ya no está disponible.'; estado.selector.recargar(); return; }
    try {
      // 30 minutos: el plazo máximo para pagar una vez enviados los datos.
      localStorage.setItem(CLAVE_APARTADA, JSON.stringify({ token: d.token, hasta: new Date(Date.now() + 30 * 60000).toISOString() }));
    } catch {}
    abrirP4(d);
  } catch {
    $('#p3-error').textContent = 'No pudimos apartar la hora. Revisa tu conexión e intenta de nuevo.';
  }
}

function abrirP4(reserva) {
  estado.reserva = reserva;
  $('#p4-resumen').innerHTML = '';
  const linea = (t) => { const p = document.createElement('div'); p.textContent = t; $('#p4-resumen').append(p); };
  const mensual = (reserva.forma ?? reserva.forma_pago) === 'mensual';
  estado.forma = mensual ? 'mensual' : 'completo';
  linea(`${reserva.titulo} · ${soles(reserva.monto_centimos)}${mensual ? ' al mes' : ''}`);
  linea(`${reserva.etiqueta} · ${NOMBRE_MODALIDAD[reserva.modalidad]} · con ${reserva.nutricionista?.nombre ?? 'el equipo'}`);
  $('#p4-resumen').append(nodoDonde(reserva.modalidad));
  $('#p4-yape').hidden = reserva.monto_centimos <= 50000;
  $('.rs-cuotas').hidden = mensual;
  $('#l-acepto-sus').hidden = !mensual;
  // Pago mensual: solo tarjeta (Yape no permite cobros automáticos).
  $('#p4-consejo-yape').hidden = mensual;
  $('#p4-solo-tarjeta').hidden = !mensual;
  $('#f-acepto-sus').checked = false;
  if (mensual) {
    $('#t-acepto-sus').textContent = reserva.cobros
      ? `Acepto ${reserva.cobros} cobros mensuales automáticos de ${soles(reserva.monto_centimos)} y que, si cancelo antes del último, pago la diferencia de los meses usados con el precio mes a mes${reserva.cobros === 6 ? ' (o con el paquete de 3 meses si ya usé 3)' : ''}.`
      : `Acepto el cobro mensual automático de ${soles(reserva.monto_centimos)} hasta que cancele.`;
  }
  $('#p4-pagar').textContent = mensual ? 'Suscribirme con Mercado Pago' : `Pagar ${soles(reserva.monto_centimos)}`;
  // Al entrar al paso 4, «Pagar» siempre activo: tras un 410 (hora vencida) quedaba
  // desactivado y no respondía hasta recargar (auditoría 23-nov-2026).
  $('#p4-pagar').disabled = false;
  $('#p4-error').textContent = '';
  clearInterval(estado.reloj);
  const tick = () => {
    const resta = Date.parse(reserva.retencion_hasta) - Date.now();
    if (resta <= 0) { clearInterval(estado.reloj); abrirP3('Se venció el tiempo para apartar tu hora. Elige otra.'); return; }
    const m = Math.floor(resta / 60000);
    const s = String(Math.floor((resta % 60000) / 1000)).padStart(2, '0');
    $('#p4-reloj').textContent = `${m}:${s}`;
  };
  tick();
  estado.reloj = setInterval(tick, 1000);
  irA('p4');
  medir({ ga: 'begin_checkout', meta: 'InitiateCheckout' }, {
    ga: { currency: 'PEN', value: reserva.monto_centimos / 100, items: [{ item_name: reserva.titulo }] },
    meta: { currency: 'PEN', value: reserva.monto_centimos / 100, content_name: reserva.titulo },
  });
}

$('#f-pais').addEventListener('change', () => {
  $('#f-whatsapp').placeholder = placeholderTelefono($('#f-pais').value);
});

// AAAA-MM-DD a partir de las tres listas; vacío si falta alguna (el validador
// lo rechaza, y también un 31 de febrero).
function fechaNacimiento(pre = '#f-nac') {
  const [d, m, a] = ['dia', 'mes', 'anio'].map((s) => $(`${pre}-${s}`).value);
  return d && m && a ? `${a}-${m}-${d}` : '';
}

for (const [tipo, doc] of [['#f-tipo-doc', '#f-doc'], ['#f-pac-tipo-doc', '#f-pac-doc']]) {
  $(tipo).addEventListener('change', () => {
    const dni = $(tipo).value === 'dni';
    $(doc).inputMode = dni ? 'numeric' : 'text';
    $(doc).maxLength = dni ? 8 : 12;
  });
}

// Paciente menor de 14 (solo como «otra persona»): casilla del padre, madre o tutor.
function sincronizarTutor() {
  $('#l-tutor').hidden = $('#f-para-mi').checked || !pideConsentimientoTutor(fechaNacimiento('#f-pac-nac'), hoyEnLima(new Date()));
}
for (const s of ['dia', 'mes', 'anio']) $(`#f-pac-nac-${s}`).addEventListener('change', sincronizarTutor);

// «La sesión es para mí»: desmarcada, se despliegan los datos del paciente (spec 2026-11-10).
function sincronizarParaMi() {
  const paraMi = $('#f-para-mi').checked;
  $('#f-yo').hidden = !paraMi;
  $('#f-otro').hidden = paraMi;
  sincronizarTutor();
  return paraMi;
}
$('#f-para-mi').addEventListener('change', () => { if (!sincronizarParaMi()) $('#f-pac-nombres').focus(); });
// El navegador puede restaurar la casilla al recargar o volver: los campos visibles la siguen.
sincronizarParaMi();
window.addEventListener('pageshow', sincronizarParaMi);

async function pagar(e) {
  e.preventDefault();
  const boton = $('#p4-pagar');
  boton.disabled = true;
  $('#p4-error').textContent = '';
  const datos = {
    token: estado.reserva.token, nombres: $('#f-nombres').value, apellido_paterno: $('#f-paterno').value,
    apellido_materno: $('#f-materno').value, whatsapp: telefonoCompleto($('#f-pais').value, $('#f-whatsapp').value), email: $('#f-email').value,
    fecha_nacimiento: fechaNacimiento(), tipo_documento: $('#f-tipo-doc').value, documento: $('#f-doc').value,
    para_mi: $('#f-para-mi').checked,
    paciente_nombres: $('#f-pac-nombres').value, paciente_apellido_paterno: $('#f-pac-paterno').value,
    paciente_apellido_materno: $('#f-pac-materno').value, paciente_fecha_nacimiento: fechaNacimiento('#f-pac-nac'),
    paciente_tipo_documento: $('#f-pac-tipo-doc').value, paciente_documento: $('#f-pac-doc').value, paciente_email: $('#f-pac-email').value,
    consentimiento_tutor: !$('#l-tutor').hidden && $('#f-tutor').checked,
    acepto: $('#f-acepto').checked, novedades: $('#f-novedades').checked,
    acepto_suscripcion: $('#f-acepto-sus').checked,
    // Device ID del script de seguridad de Mercado Pago (si cargó).
    dispositivo: typeof window.MP_DEVICE_SESSION_ID === 'string' ? window.MP_DEVICE_SESSION_ID : null,
  };
  const previa = validarDatos(datos, hoyEnLima(new Date()));
  if (!previa.ok) { $('#p4-error').textContent = previa.error; boton.disabled = false; return; }
  if (estado.forma === 'mensual' && !datos.acepto_suscripcion) {
    $('#p4-error').textContent = 'Para continuar, acepta los cobros mensuales automáticos.';
    boton.disabled = false;
    return;
  }
  try {
    const r = await fetch('/api/reservas/pagar', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(datos),
    });
    const d = await r.json();
    if (r.status === 410) { abrirP3(d.error); return; }
    // Con penalidad pendiente el servidor no da link: el aviso va por correo.
    if (r.status === 409 && d.motivo === 'penalidad') { $('#p4-error').textContent = d.error; boton.disabled = false; return; }
    if (!r.ok) { $('#p4-error').textContent = d.error || 'Revisa tus datos.'; boton.disabled = false; return; }
    location.href = d.url;
  } catch {
    $('#p4-error').textContent = 'No pudimos conectar con Mercado Pago. Intenta de nuevo.';
    boton.disabled = false;
  }
}

document.addEventListener('click', (e) => {
  const abrir = e.target.closest('[data-ventana]');
  if (abrir) { e.preventDefault(); document.getElementById(`ventana-${abrir.dataset.ventana}`).showModal(); return; }
  const cerrar = e.target.closest('[data-cerrar]');
  if (cerrar) { cerrar.closest('dialog').close(); return; }
  const b = e.target.closest('[data-producto],[data-duracion],[data-volver],[data-ver]');
  if (!b) return;
  if (b.dataset.producto) elegirProducto(b.dataset.producto);
  else if (b.dataset.duracion) {
    estado.duracion = Number(b.dataset.duracion);
    document.querySelectorAll('[data-duracion]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    const d = catalogo[estado.producto].duraciones.find((x) => x.meses === estado.duracion);
    suscripcionesAbiertas.then((abiertas) => {
      if (estado.duracion !== d.meses) return; // eligió otra mientras tanto
      // El mes a mes se paga una sola vez, sin cobro automático (Alejandro, 2026-11-06).
      if (abiertas && d.meses > 1) opcionesForma(d);
      else { estado.forma = 'completo'; marcarUrl(estado.producto, estado.duracion, 'completo'); abrirP3(); }
    });
  }
  // Detalle del Plan Parejas: la barra de direcciones queda con ?plan=parejas, para poder compartirlo.
  else if (b.dataset.ver) { marcarUrl(b.dataset.plan); irA(b.dataset.ver); }
  else if (b.dataset.volver) {
    if (b.dataset.volver === 'p1') marcarUrl(null);
    irA(b.dataset.volver);
  }
});
$('#p4-form').addEventListener('submit', pagar);
document.addEventListener('change', (e) => {
  if (e.target.name !== 'forma') return;
  estado.forma = e.target.value;
  $('#p2-seguir').disabled = false;
});
$('#p2-seguir').addEventListener('click', () => { marcarUrl(estado.producto, estado.duracion, estado.forma); abrirP3(); });

// Retomar una reserva apartada (volver desde Mercado Pago tras un rechazo).
async function retomar(token) {
  try {
    const r = await fetch(`/api/reservas/estado?r=${encodeURIComponent(token)}`);
    const d = await r.json();
    if (r.ok && ['apartada', 'pagando'].includes(d.estado)) {
      estado.producto = d.producto;
      estado.duracion = d.duracion_meses;
      abrirP4({ ...d, token });
      return true;
    }
  } catch {}
  return false;
}

function leerGuardado(clave) {
  try { return sessionStorage.getItem(clave); } catch { return null; }
}

(async () => {
  const token = params.get('r') || leerGuardado('ajl_reserva_r');
  if (token && await retomar(token)) return;
  // ?plan=constancia abre las duraciones; con &meses=3, directo al calendario.
  const d = destinoLink(params.get('plan'), params.get('meses'), params.get('forma'));
  if (d.forma === 'mensual' && !(await suscripcionesAbiertas)) d.forma = 'completo'; // apagado: se ignora &forma=mensual
  if (d.paso === 'pp') { irA('pp'); return; }
  if (!d.plan || !catalogo[d.plan]) { irA('p1'); return; }
  elegirProducto(d.plan);
  if (d.meses) { estado.duracion = d.meses; estado.forma = d.forma ?? 'completo'; marcarUrl(d.plan, d.meses, estado.forma); abrirP3(); }
})();
