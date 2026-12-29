// /suscripcion/cancelar/?s=…: pagar la penalidad y cancelar, o seguir con el plan.
// Darse de baja nunca depende de pagar (spec 2026-10-27).
import { formatoSoles } from '../data/duraciones.js';
import { nombrePasarela } from '../data/pasarelas.js';
import { pagarConCulqi } from './pago-culqi.js';
import { opcionesCancelarPareja, fechaLimite, introCancelarPareja } from '../data/cancelar-pareja.js';

const $ = (s) => document.querySelector(s);
const soles = (c) => formatoSoles(Math.round(c / 100));
const q = new URLSearchParams(location.search);
const s = q.get('s') || '';
const raiz = $('#cp');
const h = (tag, texto, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; if (texto != null) e.textContent = texto; return e; };
const boton = (texto, cls, alClic) => { const b = h('button', texto, cls); b.type = 'button'; b.addEventListener('click', alClic); return b; };

// La penalidad en la ventana de Culqi, sin salir de la página. En la salida de una persona de la pareja, la salida ya
// quedó hecha: si no paga ahora, la penalidad queda pendiente y tiene el link en su correo.
async function pagarPenalidad(d, b, alListo) {
  const r = await pagarConCulqi({ cuerpo: { s: d.s, que: 'penalidad' }, datos: d.culqi, ruta: '/api/suscripciones/cobrar-culqi' });
  if (r.estado === 'pagada' || r.estado === 'revisando') {
    if (d.salio && alListo && r.estado === 'pagada') { alListo({ ...d, penalidad_centimos: 0 }); return; }
    raiz.replaceChildren(...(r.estado === 'pagada'
      ? [h('h1', 'Listo, recibimos tu pago'), h('p', 'Tu plan quedó cancelado y no tienes nada pendiente. Te enviamos la confirmación a tu correo.', 'rs-lead')]
      : [h('h1', 'Estamos revisando tu pago'), h('p', 'No pagues de nuevo: te escribimos apenas se confirme.', 'rs-lead')]));
    return;
  }
  if (d.salio && alListo) { alListo(d); return; }
  b.disabled = false;
  if (r.estado !== 'cerrada') $('#cp-error').textContent = r.mensaje || 'No pudimos cobrar. Intenta de nuevo.';
}

// extra (pareja): { quien, traspaso? }; alListo(respuesta) pinta la pantalla final de la salida de una persona.
async function enviar(pagar, b, extra = {}, alListo = null) {
  b.disabled = true;
  $('#cp-error').textContent = '';
  try {
    const r = await fetch('/api/suscripciones/cancelar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ s, pagar, ...extra }) });
    const d = await r.json();
    if (!r.ok) { $('#cp-error').textContent = d.error || 'No pudimos procesarlo. Intenta de nuevo.'; b.disabled = false; return; }
    if (d.url) { location.href = d.url; return; }
    if (d.culqi) { await pagarPenalidad(d, b, alListo); return; }
    if (d.salio && alListo) { alListo(d); return; }
    raiz.replaceChildren(h('h1', 'Tu plan quedó cancelado'), h('p', d.penalidad_centimos > 0
      ? `Ya no se te cobra nada más. Los ${soles(d.penalidad_centimos)} de la penalidad quedan pendientes y se pagan si vuelves a reservar.`
      : 'Ya no se te cobra nada más. Te enviamos la confirmación a tu correo.', 'rs-lead'));
  } catch {
    $('#cp-error').textContent = 'Revisa tu conexión e intenta de nuevo.';
    b.disabled = false;
  }
}

// Plan Parejas: primero se elige quién deja el plan; luego se confirma viendo la penalidad.
function pintarPareja(d, resumen) {
  const ops = opcionesCancelarPareja(d);
  const nombre = (orden) => d.pareja.personas.find((x) => x.orden === orden)?.nombre ?? '';
  const otraDe = (orden) => d.pareja.personas.find((x) => x.orden !== orden)?.nombre ?? 'la otra persona';
  const dos = d.pareja.personas.filter((x) => x.sigue).length === 2;
  const lista = ops.map((op) => boton(op.titulo, 'rs-btn rs-btn--ghost', () => confirmarPareja(d, op, resumen)));
  const intro = introCancelarPareja(d);
  const seguir = h('a', 'Prefiero seguir con el plan', 'rs-link');
  seguir.href = '/';
  raiz.replaceChildren(h('h1', 'Cancelar el plan'), resumen, h('p', intro, 'rs-lead'), ...lista, seguir);

  function confirmarPareja(dd, op, res) {
    $('#cp-error').textContent = '';
    const uno = op.quien !== 'ambos' && dos;
    const hijos = [h('h1', op.titulo), res];
    if (uno && !op.traspaso && !op.aviso) {
      hijos.push(h('p', `${otraDe(op.quien)} sigue con su plan. Desde el siguiente cobro pagas ${soles(dd.cuota_centimos / 2)} al mes.`, 'rs-lead'));
    }
    if (op.penalidad_centimos > 0) {
      hijos.push(h('p', `${op.quien === 'ambos' || !dos ? 'Cancelar' : 'Esta salida'} antes del último cobro tiene una penalidad de ${soles(op.penalidad_centimos)}. La asume quien paga el plan.`, 'rs-aviso'));
    } else {
      hijos.push(h('p', 'No hay penalidad.', 'rs-lead'));
    }
    if (op.aviso) hijos.push(h('p', op.aviso, 'rs-aviso'));
    const extra = { quien: op.quien, ...(op.traspaso ? { traspaso: true } : {}) };
    const alListo = (r) => pintarSalida(dd, op, r);
    if (op.penalidad_centimos > 0) {
      hijos.push(boton(`Pagar ${soles(op.penalidad_centimos)} y confirmar`, 'rs-btn', (e) => enviar(true, e.currentTarget, extra, alListo)),
        h('p', uno ? `Pagas en ${nombrePasarela(dd)} con tarjeta o Yape. La salida vale desde ahora; si no completas el pago, la penalidad queda pendiente.`
          : `Pagas en ${nombrePasarela(dd)} con tarjeta o Yape. Al confirmarse, el plan queda cancelado.`, 'rs-nota'));
    } else {
      hijos.push(boton('Confirmar', 'rs-btn', (e) => enviar(false, e.currentTarget, extra, alListo)));
    }
    hijos.push(boton('‹ Volver', 'rs-link', () => pintarPareja(dd, res)));
    raiz.replaceChildren(...hijos);
  }

  function pintarSalida(dd, op, r) {
    const sigue = otraDe(op.quien);
    const fecha = fechaLimite(r.traspaso_limite);
    let texto;
    if (r.traspaso && op.traspaso) texto = `El equipo le manda a ${sigue} su membresía nueva. Tiene hasta el ${fecha} para autorizarla.`;
    else if (r.traspaso) texto = `El equipo te manda una membresía nueva con la cuota de una persona. Tienes hasta el ${fecha} para autorizarla.`;
    else texto = `${sigue} sigue con su plan. Desde el siguiente cobro pagas ${soles(r.cuota_centimos)} al mes.`;
    const hijos = [h('h1', `Listo. ${nombre(op.quien)} dejó el plan.`), h('p', texto, 'rs-lead')];
    if (r.penalidad_centimos > 0) hijos.push(h('p', `Los ${soles(r.penalidad_centimos)} de la penalidad quedan pendientes. Te enviamos a tu correo el link para pagarlos.`, 'rs-nota'));
    else hijos.push(h('p', 'Te enviamos la confirmación a tu correo.', 'rs-nota'));
    raiz.replaceChildren(...hijos);
  }
}

function pintar(d) {
  const resumen = h('div', null, 'rs-resumen');
  resumen.append(h('b', d.titulo), h('div', d.duracion_meses > 1 ? `Pagaste ${d.cobros_aprobados} de ${d.duracion_meses} cobros` : `Pagaste ${d.cobros_aprobados} meses`));
  if (d.modo === 'cerrada') { raiz.replaceChildren(h('h1', 'Tu plan ya está cerrado'), h('p', 'No tienes nada pendiente con nosotros.', 'rs-lead')); return; }
  if (d.modo === 'deuda') {
    raiz.replaceChildren(h('h1', 'Tienes una penalidad pendiente'), resumen, h('p', `Para volver a reservar, primero se paga la penalidad de ${soles(d.penalidad_centimos)}.`, 'rs-lead'),
      boton(`Pagar ${soles(d.penalidad_centimos)}`, 'rs-btn', (e) => enviar(true, e.currentTarget)));
    return;
  }
  if (d.pareja) { pintarPareja(d, resumen); return; }
  const hijos = [h('h1', 'Cancelar mi plan'), resumen];
  if (d.penalidad_centimos > 0) {
    hijos.push(h('p', `Cancelar antes del último cobro tiene una penalidad de ${soles(d.penalidad_centimos)}: la diferencia de los meses que usaste con el precio que les correspondía (${d.detalle}). Después ya no se te cobra nada más.`, 'rs-aviso'),
      boton(`Pagar ${soles(d.penalidad_centimos)} y cancelar`, 'rs-btn', (e) => enviar(true, e.currentTarget)),
      h('p', `Pagas en ${nombrePasarela(d)} con tarjeta o Yape. Al confirmarse, tu plan queda cancelado.`, 'rs-nota'));
    // «Cancelar sin pagar ahora» se quitó de la página (Joaquín, 2026-10-29) para ver cómo responden
    // los pacientes. La API lo sigue aceptando y la baja desde la cuenta de Mercado Pago deja la
    // penalidad pendiente como antes.
  } else {
    hijos.push(h('p', 'No tienes penalidad. Al cancelar ya no se te cobra nada más.', 'rs-lead'), boton('Cancelar mi plan', 'rs-btn', (e) => enviar(false, e.currentTarget)));
  }
  const seguir = h('a', 'Prefiero seguir con mi plan', 'rs-link');
  seguir.href = '/';
  hijos.push(seguir);
  raiz.replaceChildren(...hijos);
}

const cargar = async (extra = '') => {
  const r = await fetch(`/api/suscripciones/cancelar?s=${encodeURIComponent(s)}${extra}`, { cache: 'no-store' });
  return { r, d: await r.json() };
};
const espera = (ms) => new Promise((ok) => { setTimeout(ok, ms); });

(async () => {
  const paymentId = q.get('pago') === '1' && /^\d+$/.test(q.get('payment_id') ?? '') ? q.get('payment_id') : '';
  const conPago = paymentId ? `&payment_id=${paymentId}` : '';
  try {
    let { r, d } = await cargar(conPago);
    if (!r.ok) { raiz.replaceChildren(h('h1', 'No encontramos tu plan'), h('p', 'Escríbenos por WhatsApp y te ayudamos.', 'rs-lead')); return; }
    // Vuelta de Mercado Pago tras pagar la penalidad: se sondea (con el payment_id, el servidor procesa
    // el pago si el webhook no llegó) y nunca se vuelve a ofrecer pagar. Un pago rechazado sí deja reintentar.
    const estadoMp = q.get('status') ?? q.get('collection_status');
    if (q.get('pago') === '1' && d.modo !== 'cerrada' && !['rejected', 'cancelled', 'null'].includes(estadoMp)) {
      raiz.replaceChildren(h('h1', 'Estamos confirmando tu pago…'), h('p', 'Esto toma unos segundos. Te llega un correo cuando quede listo.', 'rs-lead'));
      for (let i = 0; i < 20 && d.modo !== 'cerrada'; i++) {
        await espera(3000);
        try {
          ({ d } = await cargar(conPago));
        } catch { /* se reintenta en el siguiente sondeo */ }
      }
      if (d.modo !== 'cerrada') {
        raiz.replaceChildren(h('h1', 'Gracias'), h('p', 'Recibimos tu pago. Te llega un correo cuando tu plan quede cancelado.', 'rs-lead'));
        return;
      }
    }
    pintar(d);
  } catch {
    raiz.replaceChildren(h('h1', 'No pudimos cargar tu plan'), h('p', 'Revisa tu conexión y recarga la página.', 'rs-lead'));
  }
})();
