// Controlador del flujo /reservar/: P1 plan y meses (ListaPlanes.astro) → P3 hora → P4 datos y forma de pago
// → Mercado Pago, o pantalla «Transfiere…» (pt) si paga por transferencia. Desde el 22-dic-2026 no hay pantalla de
// duración (p2) ni pantalla propia del Plan Parejas (pp), y «¿Cómo quieres pagar?» se pregunta en el paso 4.
// Montos, disponibilidad y vencimientos los decide el servidor; esta página solo guía.
import { NOMBRE_MODALIDAD, nodoDonde } from './donde.js';
import { montarSelector } from './selector-horas.js';
import { formatoSoles } from '../data/duraciones.js';
import { validarDatos, validarDatosPareja, validarPacientePareja, hoyEnLima, pideConsentimientoTutor } from '../data/validar-datos.js';
import { telefonoCompleto, placeholderTelefono, whatsappCompleto } from '../data/telefono.js';
import { destinoLink } from '../data/links-reserva.js';
import { resumenReserva, textoBotonPago, esMensual, esPareja, tituloPareja, lineasForma, reservaConForma } from '../data/resumen-reserva.js';
import { nodoResumen } from './resumen.js';
import { vigilarCampos } from './campos.js';
import { armarFecha } from '../data/fecha-nacimiento.js';
import { mejorarFechas } from './fecha-nacimiento.js';
import { datosParaQuien } from '../data/para-quien.js';
import { pagarConCulqi } from './pago-culqi.js';
import { culqiConYape, esCulqi, nombrePasarela } from '../data/pasarelas.js';
import { OPCIONES_PAREJA } from '../data/pago-parejas.js';
import { montarListaPlanes } from './lista-planes.js';
import { mejorarDesplegables } from './desplegable.js';
import { enlaceComprobante, horaLimite } from '../data/transferencia.js';

const catalogo = JSON.parse(document.getElementById('catalogo').textContent);
const $ = (s) => document.querySelector(s);
const soles = (c) => formatoSoles(Math.round(c / 100));
// ¿Está abierto el pago mensual (SUSCRIPCIONES_ABIERTAS) y la venta web del Plan Parejas (PAREJAS_ABIERTAS)? Lo decide
// el servidor; si no se puede saber, se asume que no.
const opcionesServidor = fetch('/api/reservas/opciones', { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
const parejasAbiertas = opcionesServidor.then((d) => d?.parejas === true);
// pareja: la compra es del Plan Parejas (bloque de 2 h y formulario de dos). forma: la que se ve marcada en el paso 4;
// eligeForma: en el paso 4 hay dos formas para elegir (si no, la forma es la de la reserva); formaElegida: la que la
// persona marcó, para que siga marcada si cambia de hora.
const estado = { producto: null, duracion: null, forma: 'completo', eligeForma: false, formaElegida: null, pareja: false, reserva: null, reloj: null, selector: null };
// Plan Parejas: cada persona tiene su cita de 60 min, una tras otra; el bloque es de 2 h.
const BLOQUE_PAREJA_MIN = 120;
// Hora en Lima («5:00 p. m.») de un inicio en UTC, para el resumen del bloque.
const horaLima = (iso) => new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', hour: 'numeric', minute: '2-digit', hour12: true })
  .format(new Date(iso)).replace(/\s+/g, ' ');
const params = new URLSearchParams(location.search);
const menosMovimiento = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const h = (tag, cls, texto) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (texto != null) e.textContent = texto;
  return e;
};

function irA(paso) {
  document.querySelectorAll('.rs-paso').forEach((s) => { s.hidden = s.dataset.paso !== paso; });
  // El paso actual queda en <body data-rs-paso>: lo lee el botón de WhatsApp (WhatsAppDudas.astro).
  if (document.body) document.body.dataset.rsPaso = paso;
  window.scrollTo(0, 0);
  if (PASOS_CONTADOS[paso]) medirPaso(PASOS_CONTADOS[paso]);
}

// La barra de direcciones lleva el producto y la duración elegidos, así el link se
// puede copiar y abre en el mismo paso (Joaquín, 2026-10-26). Los demás parámetros (utm…) quedan.
function marcarUrl(plan, meses, opcion) {
  try {
    const u = new URL(location.href);
    if (plan) u.searchParams.set('plan', plan); else u.searchParams.delete('plan');
    if (meses) u.searchParams.set('meses', String(meses)); else u.searchParams.delete('meses');
    if (opcion) u.searchParams.set('opcion', opcion); else u.searchParams.delete('opcion'); // la opción del Plan Parejas
    u.searchParams.delete('forma'); // la forma de pago ya no viaja en el link: se elige en el paso 4
    history.replaceState(history.state, '', u);
  } catch {}
}

function medir(evento, extra = {}) {
  try {
    if (typeof window.gtag === 'function') window.gtag('event', evento.ga, extra.ga || {});
    if (typeof window.fbq === 'function') window.fbq('track', evento.meta, extra.meta || {});
  } catch {}
}

// ─── Medición anónima del paso 4 (29-nov-2026) ───────────────────────────────
// Hasta dónde llega cada hora apartada: llegó al formulario · escribió algo · dejó nombre y
// WhatsApp · tocó «Pagar» · datos aceptados. Sirve para decidir con datos si conviene pedir nombre
// y WhatsApp en una pantalla previa. Una vez por hora apartada (también si recarga la página).
// No viaja nada de lo escrito, solo que ocurrió; la cuenta vive en ab_eventos (server/handlers/ab.mjs).
const yaContados = new Set();
// Manda un conteo a /api/ab una sola vez por `clave` (en esta página y, con sessionStorage, en esta pestaña).
function contarUnaVez(clave, experimento, evento = 'vista') {
  if (yaContados.has(clave)) return;
  yaContados.add(clave);
  try {
    if (sessionStorage.getItem(clave)) return;
    sessionStorage.setItem(clave, '1');
  } catch {}
  let version = null;
  try { version = localStorage.getItem('ajl_ab_hero'); } catch {}
  const cuerpo = JSON.stringify({ experimento, evento, variante: version === 'a' || version === 'b' ? version : '-' });
  try {
    if (navigator.sendBeacon) navigator.sendBeacon('/api/ab', cuerpo);
    else fetch('/api/ab', { method: 'POST', body: cuerpo, keepalive: true }).catch(() => {});
  } catch {}
}
function medirPaso4(experimento, evento = 'vista') {
  const token = estado.reserva?.token;
  if (!token) return;
  contarUnaVez(`ajl_p4:${String(token).slice(0, 8)}:${experimento}:${evento}`, experimento, evento);
}
// Pasos de antes del 4 (20-dic-2026): llegó al paso 1 · llegó al calendario · tocó una hora. Una vez por
// pestaña, sin nada de lo elegido. Con el paso 4 arman el embudo de scripts/embudo-reserva.sql.
const PASOS_CONTADOS = { p1: 'reservar_p1', p3: 'reservar_p3' };
function medirPaso(experimento) {
  contarUnaVez(`ajl_paso:${experimento}`, experimento);
}

// La lista de planes del paso 1 (la misma de la portada). «Continuar» trae lo marcado: un plan con sus meses, o una
// opción del Plan Parejas (que ya dice sus meses).
const lista = montarListaPlanes(document.querySelector('[data-lp][data-modo="reserva"]'));
const PLAN_PAREJAS = 'parejas';
async function seguirConEleccion({ tipo, id, meses }) {
  if (tipo === 'pareja') {
    // Venta web de Parejas cerrada: se compra por WhatsApp (el enlace de dudas del grupo ya lleva el mensaje).
    if (!(await parejasAbiertas)) { document.querySelector('[data-lp][data-modo="reserva"] .lp-dudas')?.click(); return; }
    marcarUrl(PLAN_PAREJAS, null, id);
  } else {
    marcarUrl(id, meses);
  }
  estado.producto = id;
  estado.pareja = tipo === 'pareja';
  estado.duracion = Number(meses) || 1;
  abrirP3();
}
lista?.alSeguir(seguirConEleccion);

// Productos sin duración (la evaluación; «Una sola sesión» por un link viejo): directo al calendario.
function elegirProducto(id) {
  estado.producto = id;
  estado.pareja = false;
  estado.duracion = 1;
  marcarUrl(id);
  abrirP3();
}

function abrirP3(mensaje = '') {
  $('#p3-error').textContent = mensaje;
  // En pareja el título habla del bloque de los dos.
  $('#p3-titulo').textContent = estado.pareja ? 'Elige el bloque de los dos' : 'Elige tu primera sesión';
  $('#p3-pareja').hidden = !estado.pareja;
  irA('p3');
  const opciones = { producto: estado.producto, duracion: estado.duracion, bloqueMin: estado.pareja ? BLOQUE_PAREJA_MIN : null };
  if (estado.selector) { estado.selector.recargar(opciones); return; }
  estado.selector = montarSelector($('#p3-selector'), { ...opciones, onElegir: apartar, onMarcar: marcarHora });
}

// «Continuar» del horario (Alejandro, 22-dic-2026: al tocar la hora «de frente me está lanzando a la otra página»).
// Tocar una hora la marca y enciende «Continuar»; «Continuar» la aparta y abre los datos. Mientras aparta, un
// segundo toque no hace nada (antes lo cuidaba el selector: auditoría del 23-nov-2026, doble toque = dos horas).
let apartando = false;
function marcarHora(eleccion) {
  estado.horaMarcada = eleccion;
  if (eleccion) $('#p3-error').textContent = '';
  if (!apartando) $('#p3-continuar').disabled = !eleccion;
}
$('#p3-continuar').addEventListener('click', async () => {
  if (apartando || !estado.horaMarcada) return;
  apartando = true;
  $('#p3-continuar').disabled = true;
  try { await apartar(estado.horaMarcada); } finally {
    apartando = false;
    $('#p3-continuar').disabled = !estado.horaMarcada;
  }
});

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

// Origen del enlace con el que llegó esta pestaña (lo guarda el <head> del Layout), para pegarlo a la reserva.
function origenPestana() {
  try { const d = JSON.parse(sessionStorage.getItem('ajl_origen') || 'null'); return d?.o ? { origen: d.o, origen_en: d.en } : {}; } catch { return {}; }
}

// Un link de Culqi trae su código en la dirección. Se recuerda en la pestaña para cuando la persona vuelve a su
// reserva (/reservar/?r=…) y elige otra hora: sigue pagando con Culqi.
const CLAVE_LINK = 'ajl_link_k';
function codigoLink() {
  const k = params.get('k');
  try {
    if (k) { sessionStorage.setItem(CLAVE_LINK, k); return k; }
    return esCulqi(estado.reserva) ? sessionStorage.getItem(CLAVE_LINK) : null;
  } catch { return k; }
}

async function apartar(eleccion) {
  medirPaso('reservar_hora');
  $('#p3-error').textContent = 'Apartando tu hora…';
  try {
    const r = await fetch('/api/reservas/apartar', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      // Sin forma de pago: se elige en el paso 4 y el servidor la fija al pagar (22-dic-2026).
      body: JSON.stringify({ producto: estado.producto, duracion: estado.duracion, ...eleccion, liberar: horaApartada(), variante: varianteHero(), ...origenPestana(), k: codigoLink() ?? undefined }),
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

// Título del resumen: el del servidor; en el Plan Parejas, con sus sesiones («Plan Parejas · 7 sesiones · 3 meses»).
const tituloDe = (r) => (esPareja(r) && tituloPareja(r.producto ?? estado.producto, OPCIONES_PAREJA)) || r.titulo;

function abrirP4(reserva) {
  estado.reserva = reserva;
  // Una reserva de pareja: `pareja: true` al apartar, o la lista de las dos citas al retomarla (?r=).
  estado.pareja = esPareja(reserva);
  // ¿Se puede elegir cómo pagar? Solo si el servidor ofrece el cobro mensual para esta compra (3 y 6 meses, con el
  // cobro mensual abierto) y la forma todavía no quedó fija (queda fija al tocar «Pagar» por primera vez).
  estado.eligeForma = Boolean(reserva.formas?.mensual && reserva.formas?.completo && !reserva.forma_fija);
  // El cobro cada mes viene marcado (Alejandro, 22-dic-2026); si la persona ya había elegido, se respeta.
  estado.forma = estado.eligeForma ? (estado.formaElegida ?? 'mensual') : (esMensual(reserva) ? 'mensual' : 'completo');
  if (estado.pareja) {
    $('#p4-guardamos').textContent = 'Guardamos su horario por';
    $('#f-b3-final').append($('#p4-final'));
    abrirBloquePareja(primeroPendiente(), { mover: false });
  } else {
    $('#p4-guardamos').textContent = 'Guardamos tu horario por';
    $('#p4-form').append($('#p4-final'));
  }
  $('#f-individual').hidden = estado.pareja;
  $('#f-pareja').hidden = !estado.pareja;
  $('#p4-titulo').textContent = estado.pareja ? 'Datos de los dos' : 'Tus datos';
  $('#p4-forma').hidden = !estado.eligeForma;
  if (estado.eligeForma) {
    $('#p4-forma-t').textContent = estado.pareja ? '¿Cómo quieren pagar?' : '¿Cómo quieres pagar?';
    const lineas = lineasForma(reserva.formas, { pareja: estado.pareja });
    const linea = (l) => [h('b', null, l.titulo), h('small', null, l.detalle)];
    $('#p4-mensual').replaceChildren(...linea(lineas.mensual));
    $('#p4-completo').replaceChildren(...linea(lineas.completo));
    document.querySelectorAll('#p4-forma [name=forma]').forEach((r) => { r.checked = r.value === estado.forma; });
  }
  $('#f-acepto-sus').checked = false;
  pintarPago();
  // Al entrar al paso 4, «Pagar» siempre activo: tras un 410 (hora vencida) quedaba
  // desactivado y no respondía hasta recargar (auditoría 23-nov-2026).
  $('#p4-pagar').disabled = false;
  $('#p4-transferir').disabled = false;
  $('#p4-error').textContent = '';
  clearInterval(estado.reloj);
  const tick = () => {
    const resta = Date.parse(reserva.retencion_hasta) - Date.now();
    // Con la ventana de Culqi abierta o cobrando, decide el servidor (responde «vencida» sin cobrar).
    if (resta <= 0 && estado.cobrando) return;
    if (resta <= 0) { clearInterval(estado.reloj); abrirP3('Se venció el tiempo para apartar tu hora. Elige otra.'); return; }
    const m = Math.floor(resta / 60000);
    const s = String(Math.floor((resta % 60000) / 1000)).padStart(2, '0');
    $('#p4-reloj').textContent = `${m}:${s}`;
  };
  tick();
  estado.reloj = setInterval(tick, 1000);
  irA('p4');
  medirPaso4('reservar_p4');
  const vista = reservaVista();
  medir({ ga: 'begin_checkout', meta: 'InitiateCheckout' }, {
    ga: { currency: 'PEN', value: vista.monto_centimos / 100, items: [{ item_name: vista.titulo }] },
    meta: { currency: 'PEN', value: vista.monto_centimos / 100, content_name: vista.titulo },
  });
}

// La reserva tal como se va a pagar: con la forma marcada en el paso 4 y el monto que el servidor cotizó para ella.
const reservaVista = () => (estado.eligeForma ? reservaConForma(estado.reserva, estado.forma) : estado.reserva);

// Todo lo del paso 4 que depende de la forma de pago: el resumen de arriba, la casilla de los cobros mensuales, los
// avisos de tarjeta y Yape, el texto del botón y el botón de transferencia. Se repinta al cambiar la forma.
function pintarPago() {
  const reserva = reservaVista();
  const mensual = esMensual(reserva);
  // Arriba, el resumen: plan y duración, día y hora, nutricionista y precio (todo del servidor).
  const segunda = estado.pareja ? reserva.inicio_segunda ?? reserva.pareja?.find((x) => x.orden === 2)?.inicio : null;
  $('#p4-resumen').replaceChildren(nodoResumen(resumenReserva(reserva, { segundaHora: segunda ? horaLima(segunda) : '', titulo: tituloDe(reserva) })));
  if (estado.pareja && segunda) $('#p4-resumen').append(h('p', 'rs-nota', 'Primero va tu sesión y después la de tu pareja.'));
  $('#p4-resumen').append(nodoDonde(reserva.modalidad));
  // Pago mensual: solo tarjeta, así que la nota de Yape no va (en pareja la cuota es de los dos).
  // Con Culqi, si el monto pasa el límite de Yape ni se ofrece.
  $('#p4-yape').hidden = mensual || reserva.monto_centimos <= 50000 || (esCulqi(reserva) && !culqiConYape(reserva.monto_centimos));
  document.querySelectorAll('[data-pasarela]').forEach((x) => { x.textContent = nombrePasarela(reserva); });
  $('#l-acepto-sus').hidden = !mensual;
  // Pago mensual: solo tarjeta (Yape no permite cobros automáticos). Si arriba está «¿Cómo quieres pagar?», su
  // fila ya dice «solo con tarjeta» y el aviso sobra.
  $('#p4-solo-tarjeta').hidden = !mensual || estado.eligeForma;
  if (mensual) {
    $('#t-acepto-sus').textContent = reserva.cobros
      ? `Acepto ${reserva.cobros} cobros mensuales automáticos de ${soles(reserva.monto_centimos)} y que, si cancelo antes del último, pago la diferencia de los meses usados con el precio mes a mes${reserva.cobros === 6 ? ' (o con el paquete de 3 meses si ya usé 3)' : ''}.`
      : `Acepto el cobro mensual automático de ${soles(reserva.monto_centimos)} hasta que cancele.`;
    // En pareja la cuota es de los dos y la penalidad es por persona que sale (condiciones, Plan Parejas).
    if (estado.pareja) {
      const cuota = soles(reserva.monto_centimos);
      const suya = soles(reserva.monto_centimos / 2);
      $('#t-acepto-sus').textContent = `Acepto ${reserva.cobros ?? 3} cobros mensuales automáticos de ${cuota} por los dos. Si cancelo el plan de una persona o el de las dos antes del último cobro, asumo la penalidad de cada persona que salga: la diferencia entre su cuota (${suya}) y el mes suelto (S/420) por cada mes pagado.`;
    }
  }
  // El botón dice cuánto se paga ahora (lo cotiza el servidor; aquí solo se muestra). En pareja es el total de los dos.
  $('#p4-pagar').textContent = textoBotonPago(reserva);
  // Pagar por transferencia: solo en pago completo (el cobro mensual es solo con tarjeta).
  $('#p4-transferir').hidden = mensual;
}

for (const pre of ['#f', '#f-p1', '#f-p2', '#f-pg']) {
  $(`${pre}-pais`).addEventListener('change', () => {
    $(`${pre}-whatsapp`).placeholder = placeholderTelefono($(`${pre}-pais`).value);
  });
}

// Medición del paso 4: «escribió algo» y «dejó nombre y WhatsApp». `change` cubre el autocompletado
// de los navegadores que no avisan con `input`.
function alEscribirP4(e) {
  if (e.target.matches('input[type="text"], input[type="tel"], input[type="email"]')) medirPaso4('reservar_p4_escribe');
  if ($('#f-nombres').value.trim().length >= 2 && whatsappCompleto($('#f-pais').value, $('#f-whatsapp').value)) medirPaso4('reservar_p4_contacto');
}
// El ✓ verde de los campos válidos (no cuenta ni manda nada: solo pinta).
vigilarCampos($('#p4-form'));
$('#p4-form').addEventListener('input', alEscribirP4);
// Al corregir, el aviso de error se va (individual: el del campo y el del botón).
for (const t of ['input', 'change']) $('#p4-form').addEventListener(t, () => { if (!estado.pareja) borrarErroresP4(); });
$('#p4-form').addEventListener('change', alEscribirP4);

// AAAA-MM-DD a partir de la caja «DD / MM / AAAA» (FechaNacimiento.astro); vacío si falta una parte (el
// validador lo rechaza, y también un 31 de febrero). El mismo formato que mandaban las tres listas.
function fechaNacimiento(pre = '#f-nac') {
  return armarFecha(...['dia', 'mes', 'anio'].map((s) => $(`${pre}-${s}`).value));
}
// La caja de la fecha y su teclado de números, y las listas de documento y país: nacen desde el clic.
mejorarFechas($('#p4-form'));
mejorarDesplegables($('#p4-form'));

for (const [tipo, doc] of [['#f-tipo-doc', '#f-doc'], ['#f-pac-tipo-doc', '#f-pac-doc'], ...['p1', 'p2', 'pg'].map((x) => [`#f-${x}-tipo-doc`, `#f-${x}-doc`])]) {
  $(tipo).addEventListener('change', () => {
    const dni = $(tipo).value === 'dni';
    $(doc).inputMode = dni ? 'numeric' : 'text';
    $(doc).maxLength = dni ? 8 : 12;
  });
}

// «¿Para quién es la sesión?»: 'yo', 'otra' o null si todavía no eligió (ninguno viene marcado).
const paraQuien = () => ($('#f-para-yo').checked ? 'yo' : $('#f-para-otra').checked ? 'otra' : null);

// Paciente menor de 14: la casilla del padre, madre o tutor reemplaza a la de «Tengo la autorización de esta
// persona». Las dos están dentro de los datos del paciente, que con «Para mí» quedan cerrados.
function sincronizarTutor() {
  const menor = pideConsentimientoTutor(fechaNacimiento('#f-pac-nac'), hoyEnLima(new Date()));
  $('#l-tutor').hidden = !menor;
  $('#l-autorizo-paciente').hidden = menor;
}
for (const s of ['dia', 'mes', 'anio']) $(`#f-pac-nac-${s}`).addEventListener('input', sincronizarTutor);

// Plan Parejas: casilla del tutor de cada paciente menor de 14, y los datos de quien paga solo con «Otra persona».
function sincronizarPareja() {
  for (const n of [1, 2]) $(`#l-p${n}-tutor`).hidden = !pideConsentimientoTutor(fechaNacimiento(`#f-p${n}-nac`), hoyEnLima(new Date()));
  marcarSelector($('#f-paga-seg'), quienPaga());
  abrirBloque($('#f-pagador'), quienPaga() === 'otro');
}
const quienPaga = () => ($('#f-paga-p2').checked ? 'p2' : $('#f-paga-otro').checked ? 'otro' : 'p1');
for (const n of [1, 2]) for (const s of ['dia', 'mes', 'anio']) $(`#f-p${n}-nac-${s}`).addEventListener('input', sincronizarPareja);
for (const q of ['p1', 'p2', 'otro']) $(`#f-paga-${q}`).addEventListener('change', () => { sincronizarPareja(); $('#p4-error').textContent = ''; });
sincronizarPareja();
window.addEventListener('pageshow', sincronizarPareja);

// Bloques que se abren con suavidad (.rs-pac): cerrados quedan `inert`, sin foco ni lector de pantalla. Al terminar
// de abrirse (420 ms) llevan `rs-pac--libre`, que deja salir las listas y el teclado de la fecha.
function abrirBloque(caja, abierto) {
  if (caja.inert === !abierto) return;
  caja.inert = !abierto;
  caja.classList.toggle('rs-pac--abierto', abierto);
  if (abierto) setTimeout(() => { if (!caja.inert) caja.classList.add('rs-pac--libre'); }, 440);
  else caja.classList.remove('rs-pac--libre');
}

// El fondo azul de un selector (.rs-seg) va a lo elegido; la primera elección aparece en su sitio, sin deslizarse.
function marcarSelector(seg, valor) {
  if (!valor || seg.dataset.sel === valor) return;
  seg.classList.toggle('rs-seg--primera', !seg.dataset.sel);
  seg.dataset.sel = valor;
}

// Con «Para otra persona» se abren los datos del paciente. Sin mover el foco: con las flechas se recorre la pregunta.
function sincronizarParaQuien() {
  const e = paraQuien();
  marcarSelector($('#f-para-seg'), e);
  abrirBloque($('#f-otro'), e === 'otra');
  if (e) $('#f-para-error').textContent = '';
  sincronizarTutor();
}

for (const id of ['#f-para-yo', '#f-para-otra']) $(id).addEventListener('change', sincronizarParaQuien);
// El navegador puede restaurar la elección al recargar o volver: los campos la siguen.
sincronizarParaQuien();
window.addEventListener('pageshow', sincronizarParaQuien);

// Datos de una persona del formulario de pareja: `pre` es '#f-p1', '#f-p2' o '#f-pg' (quien paga, sin casilla de tutor).
function datosPersona(pre) {
  const pais = $(`${pre}-pais`).value;
  const d = {
    nombres: $(`${pre}-nombres`).value, apellido_paterno: $(`${pre}-paterno`).value, apellido_materno: $(`${pre}-materno`).value,
    tipo_documento: $(`${pre}-tipo-doc`).value, documento: $(`${pre}-doc`).value,
  };
  Object.assign(d, { fecha_nacimiento: fechaNacimiento(`${pre}-nac`), pais, whatsapp: telefonoCompleto(pais, $(`${pre}-whatsapp`).value), email: $(`${pre}-email`).value });
  if (pre !== '#f-pg') d.consentimiento_tutor = !$(`${pre}-tutor`.replace('#f-', '#l-')).hidden && $(`${pre}-tutor`).checked;
  return d;
}

// ─── Paso 4 del Plan Parejas: tres bloques, uno abierto a la vez (21-dic-2026) ───────────────
// 1 «Tus datos» · 2 «Los datos de tu pareja» · 3 «¿Quién paga?». Un bloque se da por terminado cuando sus datos
// son válidos (validarPacientePareja) y solo entonces deja pasar al siguiente. Un terminado se puede reabrir.
const bloques = { abierto: 1, listos: { 1: false, 2: false } };
const primeroPendiente = () => [1, 2].find((n) => !bloques.listos[n]) ?? 3;
const errorDeBloque = (n) => $(n === 3 ? '#p4-error' : `#f-b${n}-error`);

function abrirBloquePareja(abierto, { mover = true } = {}) {
  bloques.abierto = abierto;
  for (const n of [1, 2, 3]) {
    const act = n === abierto;
    const ok = !act && bloques.listos[n] === true;
    const espera = !act && !ok && n > primeroPendiente(); // falta terminar uno de antes
    const caja = $(`#f-b${n}`);
    caja.classList.toggle('rs-per--act', act);
    caja.classList.toggle('rs-per--ok', ok);
    caja.classList.toggle('rs-per--espera', espera);
    const cab = $(`#f-b${n}-cab`);
    cab.disabled = espera;
    cab.setAttribute('aria-expanded', String(act));
    cab.querySelector('.rs-per-n').textContent = ok ? '✓' : String(n);
    if (n < 3) $(`#f-b${n}-nombre`).textContent = ok ? `${$(`#f-p${n}-nombres`).value} ${$(`#f-p${n}-paterno`).value}`.replace(/\s+/g, ' ').trim() : '';
    abrirBloque($(`#f-b${n}-panel`), act);
  }
  if (!mover) return;
  // El botón tocado queda en un bloque cerrado: el foco pasa a la cabecera del que se abrió, y la página lo sigue
  // cuando termina de abrirse.
  $(`#f-b${abierto}-cab`).focus({ preventScroll: true });
  setTimeout(() => {
    if (bloques.abierto === abierto) $(`#f-b${abierto}`).scrollIntoView({ behavior: menosMovimiento() ? 'auto' : 'smooth', block: 'start' });
  }, menosMovimiento() ? 0 : 450);
}

// Revisa los datos del bloque 1 o 2 y anota si quedó listo. Con `avisar`, muestra el error y lleva el foco al campo.
function revisarBloque(n, { avisar = true } = {}) {
  const v = validarPacientePareja(`p${n}`, datosPareja(), hoyEnLima(new Date()));
  bloques.listos[n] = v.ok;
  errorDeBloque(n).textContent = v.ok || !avisar ? '' : v.error;
  if (!v.ok && avisar) enfocarCampo(v.campo);
  return v.ok;
}
function seguirBloque(n) {
  if (revisarBloque(n)) abrirBloquePareja(primeroPendiente());
}
// Tocar una cabecera: hacia adelante solo con los datos de este bloque en orden; hacia atrás, siempre.
function irABloque(n) {
  const desde = bloques.abierto;
  if (n === desde) return;
  if (desde < 3 && !revisarBloque(desde, { avisar: n > desde }) && n > desde) return;
  abrirBloquePareja(n);
}

// Campo del error de pareja (`p1.documento`, `p2.whatsapp`, `pagador.email`, `quien_paga`, `autorizo_p2`…) → lo que
// recibe el foco. Los desplegables propios dejan el <select> oculto: el foco va a su botón.
const SUFIJO_CAMPO = { nombres: 'nombres', apellido_paterno: 'paterno', apellido_materno: 'materno', tipo_documento: 'tipo-doc-boton', documento: 'doc',
  fecha_nacimiento: 'nac-dia', whatsapp: 'whatsapp', email: 'email', consentimiento_tutor: 'tutor' };
function bloqueDeCampo(campo) {
  const quien = String(campo ?? '').split('.')[0];
  return quien === 'p1' ? 1 : quien === 'p2' || quien === 'autorizo_p2' ? 2 : 3;
}
function enfocarCampo(campo, { mover = true } = {}) {
  const [quien, dato] = String(campo ?? '').split('.');
  const pre = { p1: 'p1', p2: 'p2', pagador: 'pg' }[quien];
  const id = quien === 'quien_paga' ? `#f-paga-${quienPaga()}`
    : quien === 'autorizo_p2' ? '#f-autorizo-p2'
    : pre ? `#f-${pre}-${SUFIJO_CAMPO[dato] ?? 'nombres'}` : null;
  if (!id) return;
  $(id).focus({ preventScroll: true });
  if (mover) $(id).scrollIntoView({ behavior: 'auto', block: 'center' });
}

// Compra de una persona: el error va debajo del campo que hay que corregir y el foco, a ese campo (antes salía solo junto
// al botón de pagar y no se borraba al corregir; auditoría del 21-dic-2026). Sin campo conocido, junto al botón.
function campoDelError(error, dato) {
  if (!dato) return null;
  const pac = /paciente/i.test(error) && !$('#f-otro').inert;
  const id = dato === 'consentimiento_tutor' ? '#f-tutor' : `#f-${pac ? 'pac-' : ''}${SUFIJO_CAMPO[dato] ?? dato}`;
  return $(id);
}
function errorJuntoAlCampo(error, dato) {
  borrarErroresP4();
  const input = campoDelError(error, dato);
  const caja = input?.closest('.rs-campo, .rs-fn, fieldset, .rs-check');
  if (!caja) { $('#p4-error').textContent = error; return; }
  const p = h('p', 'rs-error rs-error--campo', error);
  p.setAttribute('role', 'alert');
  caja.after(p);
  input.focus({ preventScroll: true });
  input.scrollIntoView({ behavior: 'auto', block: 'center' });
}
function borrarErroresP4() {
  $('#p4-error').textContent = '';
  document.querySelectorAll('#p4-form .rs-error--campo').forEach((e) => e.remove());
}

// Un error al pagar, del navegador o del servidor. En pareja se abre el bloque que hay que corregir.
function mostrarError({ error, campo, dato }) {
  if (!estado.pareja) { errorJuntoAlCampo(error, dato); return; }
  const n = bloqueDeCampo(campo);
  if (n < 3) bloques.listos[n] = false;
  const cambia = bloques.abierto !== n;
  if (cambia) abrirBloquePareja(n, { mover: false });
  errorDeBloque(n).textContent = error;
  enfocarCampo(campo, { mover: !cambia });
  if (cambia) setTimeout(() => enfocarCampo(campo), menosMovimiento() ? 0 : 450); // cuando terminó de abrirse
}

function datosPareja() {
  const quien = quienPaga();
  const datos = {
    token: estado.reserva.token, p1: datosPersona('#f-p1'), p2: datosPersona('#f-p2'), quien_paga: quien,
    autorizo_p2: $('#f-autorizo-p2').checked,
    acepto: $('#f-acepto').checked, novedades: $('#f-novedades').checked, acepto_suscripcion: $('#f-acepto-sus').checked,
    dispositivo: typeof window.MP_DEVICE_SESSION_ID === 'string' ? window.MP_DEVICE_SESSION_ID : null,
  };
  if (quien === 'otro') datos.pagador = datosPersona('#f-pg');
  return datos;
}

// El paciente cuando la sesión es para otra persona. Con «Para mí» estos campos ni se mandan.
function datosPaciente() {
  return {
    paciente_nombres: $('#f-pac-nombres').value, paciente_apellidos: $('#f-pac-apellidos').value,
    paciente_tipo_documento: $('#f-pac-tipo-doc').value, paciente_documento: $('#f-pac-doc').value,
    paciente_fecha_nacimiento: fechaNacimiento('#f-pac-nac'),
    paciente_email: $('#f-pac-email').value, // opcional y siempre a la vista desde el 21-dic-2026 (ya no hay caja que se cierre)
    autorizo_paciente: !$('#l-autorizo-paciente').hidden && $('#f-autorizo-paciente').checked,
    consentimiento_tutor: !$('#l-tutor').hidden && $('#f-tutor').checked,
  };
}

// transferencia: el botón «Pagar por transferencia» (21-dic-2026). Mismos datos y mismas validaciones que
// Mercado Pago; cambia solo a dónde se mandan y qué pasa después.
async function pagar(e, { transferencia = false } = {}) {
  e.preventDefault();
  const boton = transferencia ? $('#p4-transferir') : $('#p4-pagar');
  boton.disabled = true;
  $('#p4-error').textContent = '';
  medirPaso4('reservar_p4', 'click');
  if (estado.pareja) {
    // Enter en un campo de los bloques 1 o 2 no paga: hace lo mismo que su botón «Seguir…».
    if (bloques.abierto !== 3) { boton.disabled = false; seguirBloque(bloques.abierto); return; }
    return enviarPago(datosPareja(), validarDatosPareja, { boton, transferencia });
  }
  // Sin elegir para quién es la sesión no se paga: el aviso va junto a la pregunta.
  const quien = datosParaQuien(paraQuien());
  if (!quien.ok) {
    $('#f-para-error').textContent = quien.error;
    boton.disabled = false;
    $('#f-para-quien').scrollIntoView?.({ behavior: 'auto', block: 'center' });
    $('#f-para-yo').focus?.();
    return;
  }
  const datos = {
    token: estado.reserva.token, nombres: $('#f-nombres').value, apellido_paterno: $('#f-paterno').value,
    apellido_materno: $('#f-materno').value, whatsapp: telefonoCompleto($('#f-pais').value, $('#f-whatsapp').value), email: $('#f-email').value,
    fecha_nacimiento: fechaNacimiento(), tipo_documento: $('#f-tipo-doc').value, documento: $('#f-doc').value,
    para_mi: quien.para_mi, ...(quien.para_mi ? {} : datosPaciente()),
    acepto: $('#f-acepto').checked, novedades: $('#f-novedades').checked,
    acepto_suscripcion: $('#f-acepto-sus').checked,
    // Device ID del script de seguridad de Mercado Pago (si cargó).
    dispositivo: typeof window.MP_DEVICE_SESSION_ID === 'string' ? window.MP_DEVICE_SESSION_ID : null,
  };
  return enviarPago(datos, validarDatos, { boton, transferencia });
}

// Valida en el navegador (para avisar antes; decide el servidor) y abre Mercado Pago o, con `transferencia`,
// guarda los datos y muestra la cuenta para transferir.
async function enviarPago(datos, validar, { boton = $('#p4-pagar'), transferencia = false } = {}) {
  const previa = validar(datos, hoyEnLima(new Date()));
  if (!previa.ok) { boton.disabled = false; mostrarError(previa); return; }
  // La forma marcada viaja con el pago: el servidor fija ahí la forma y el monto (por transferencia, siempre completo).
  if (estado.eligeForma) datos = { ...datos, forma: transferencia ? 'completo' : estado.forma };
  if (estado.forma === 'mensual' && !transferencia && !datos.acepto_suscripcion) {
    $('#p4-error').textContent = 'Para continuar, acepta los cobros mensuales automáticos.';
    boton.disabled = false;
    return;
  }
  try {
    const r = await fetch(transferencia ? '/api/reservas/transferencia' : '/api/reservas/pagar', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(datos),
    });
    const d = await r.json();
    if (r.status === 410) { abrirP3(d.error); return; }
    // Con penalidad pendiente el servidor no da link: el aviso va por correo.
    if (r.status === 409 && d.motivo === 'penalidad') { $('#p4-error').textContent = d.error; boton.disabled = false; return; }
    if (!r.ok) { boton.disabled = false; mostrarError({ error: d.error || 'Revisa tus datos.', campo: d.campo }); return; }
    if (transferencia) {
      medirPaso4('reservar_p4_transferencia');
      mostrarTransferencia({ ...d, token: estado.reserva.token }, nombreDeQuienPaga(datos));
      return;
    }
    medirPaso4('reservar_p4_enviado');
    if (d.culqi) { await cobrarConCulqi(d.culqi, boton); return; }
    location.href = d.url;
  } catch {
    $('#p4-error').textContent = transferencia ? 'No pudimos guardar tus datos. Revisa tu conexión e intenta de nuevo.'
      : 'No pudimos conectar con el pago. Intenta de nuevo.';
    boton.disabled = false;
  }
}

// Pago con Culqi, sin salir de la página. Pagado o sin saber si se cobró: a la página final, que confirma o espera;
// el botón queda apagado para no pagar dos veces.
async function cobrarConCulqi(datos, boton) {
  const token = estado.reserva.token;
  // El primer cobro mensual tarda unos segundos: que se note que sigue en camino.
  const texto = boton.textContent;
  boton.textContent = 'Procesando tu pago…';
  estado.cobrando = true;
  const r = await pagarConCulqi({ cuerpo: { token }, datos });
  estado.cobrando = false;
  if (['confirmada', 'pagada_sin_hora', 'revisando'].includes(r.estado)) {
    location.href = `/reservar/listo/?r=${encodeURIComponent(token)}`;
    return;
  }
  if (r.estado === 'vencida') { boton.textContent = texto; abrirP3(r.mensaje || 'Se venció el tiempo para pagar. Elige tu hora de nuevo.'); return; }
  boton.textContent = texto;
  boton.disabled = false;
  if (r.estado !== 'cerrada') $('#p4-error').textContent = r.mensaje || 'No pudimos cobrar. Intenta de nuevo.';
}

// Nombre y apellido de quien paga, para el mensaje del comprobante. En pareja, el de quien paga.
function nombreDeQuienPaga(datos) {
  const p = datos.quien_paga ? (datos.quien_paga === 'otro' ? datos.pagador : datos[datos.quien_paga]) : datos;
  return [p?.nombres, p?.apellido_paterno].map((x) => String(x ?? '').trim()).filter(Boolean).join(' ');
}

// Pantalla «Transfiere S/…» (21-dic-2026): monto, cuenta (en la página), hasta qué hora guardamos el horario
// y el botón de WhatsApp con el mensaje ya escrito. `d` es la vista de la reserva que da el servidor.
export function mostrarTransferencia(d, nombre = '') {
  clearInterval(estado.reloj); // el reloj del paso 4 ya no corre: ahora manda el plazo de la transferencia
  const monto = soles(d.monto_centimos);
  const segunda = d.pareja?.find((x) => x.orden === 2)?.inicio;
  const cuando = segunda ? `${d.etiqueta} (y ${horaLima(segunda)})` : d.etiqueta;
  $('#pt-monto').textContent = monto;
  const titulo = tituloDe(d);
  $('#pt-resumen').textContent = [titulo, cuando].filter(Boolean).join(' · ');
  $('#pt-hasta').textContent = horaLimite(d.retencion_hasta);
  $('#pt-codigo').textContent = d.codigo;
  $('#pt-wa').href = enlaceComprobante({ monto, codigo: d.codigo, plan: titulo, cuando, nombre: nombre || d.nombre });
  try {
    // Si elige otra hora, se suelta esta; si recarga, vuelve a esta pantalla.
    localStorage.setItem(CLAVE_APARTADA, JSON.stringify({ token: d.token, hasta: d.retencion_hasta }));
    sessionStorage.setItem('ajl_reserva_r', d.token);
  } catch {}
  irA('pt');
}

// «Copiar» de la cuenta, el CCI y el titular. Si el navegador no deja copiar, el dato sigue a la vista.
async function copiarDato(b) {
  const texto = b.textContent;
  try {
    await navigator.clipboard.writeText(b.dataset.copiar);
    b.textContent = 'Copiado';
  } catch {
    b.textContent = 'Cópialo a mano';
  }
  setTimeout(() => { b.textContent = texto; }, 2000);
}

document.addEventListener('click', (e) => {
  const abrir = e.target.closest('[data-ventana]');
  if (abrir) { e.preventDefault(); document.getElementById(`ventana-${abrir.dataset.ventana}`).showModal(); return; }
  const cerrar = e.target.closest('[data-cerrar]');
  if (cerrar) { cerrar.closest('dialog').close(); return; }
  const seguir = e.target.closest('[data-seguir]');
  if (seguir) { seguirBloque(Number(seguir.dataset.seguir)); return; }
  const cabecera = e.target.closest('[data-bloque]');
  if (cabecera) { irABloque(Number(cabecera.dataset.bloque)); return; }
  const copiar = e.target.closest('[data-copiar]');
  if (copiar) { copiarDato(copiar); return; }
  const b = e.target.closest('button[data-producto],button[data-volver]');
  if (!b) return;
  if (b.dataset.producto) elegirProducto(b.dataset.producto);
  else if (b.dataset.volver) {
    if (b.dataset.volver === 'p1') marcarUrl(null);
    irA(b.dataset.volver);
  }
});
$('#p4-form').addEventListener('submit', pagar);
$('#p4-transferir').addEventListener('click', (e) => pagar(e, { transferencia: true }));
// «¿Cómo quieres pagar?» del paso 4: al cambiar, se repinta lo que depende de la forma.
document.addEventListener('change', (e) => {
  if (e.target.name !== 'forma' || !estado.eligeForma) return;
  estado.forma = e.target.value === 'mensual' ? 'mensual' : 'completo';
  estado.formaElegida = estado.forma;
  $('#f-acepto-sus').checked = false;
  $('#p4-error').textContent = '';
  pintarPago();
});

// Retomar una reserva apartada (volver desde Mercado Pago tras un rechazo).
async function retomar(token) {
  try {
    const r = await fetch(`/api/reservas/estado?r=${encodeURIComponent(token)}`);
    const d = await r.json();
    // Un cobro de Culqi sin resolver: a la página que espera la respuesta, no a pagar de nuevo.
    if (r.ok && d.cobro_en_curso) { location.href = `/reservar/listo/?r=${encodeURIComponent(token)}`; return true; }
    // Ya eligió transferencia: vuelve a la cuenta y al botón del comprobante.
    if (r.ok && d.estado === 'pagando' && d.forma_pago === 'transferencia') {
      estado.producto = d.producto;
      estado.duracion = d.duracion_meses;
      estado.reserva = { ...d, token };
      mostrarTransferencia({ ...d, token });
      return true;
    }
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
  // ?plan=constancia abre el paso 1 con ese plan marcado; con &meses=3, directo al calendario. Una opción del Plan
  // Parejas (?plan=parejas&opcion=…), directo a su calendario; ?plan=parejas solo, el paso 1 con Parejas abierto.
  const d = destinoLink(params.get('plan'), params.get('meses'), params.get('forma'), params.get('opcion'));
  if (d.paso === 'p3' && d.pareja) {
    lista?.elegir({ plan: d.plan }); // si vuelve al paso 1, encuentra su opción marcada
    if (await parejasAbiertas) { seguirConEleccion({ tipo: 'pareja', id: d.plan, meses: d.meses }); return; }
    irA('p1'); // venta cerrada: queda en el paso 1, con la opción a la vista
    return;
  }
  if (d.paso === 'p3' && catalogo[d.plan]) {
    if (d.meses) { lista?.elegir({ plan: d.plan, meses: d.meses }); seguirConEleccion({ tipo: 'individual', id: d.plan, meses: d.meses }); } else elegirProducto(d.plan);
    return;
  }
  lista?.elegir({ plan: d.plan, parejas: d.parejas === true });
  irA('p1');
})();
