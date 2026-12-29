// /suscribirse/?l=…: muestra el plan que armó el equipo y abre Mercado Pago o la ventana de Culqi.
import { formatoSoles } from '../data/duraciones.js';
import { telefonoCompleto } from '../data/telefono.js';
import { nodoResumen } from './resumen.js';
import { vigilarCampos } from './campos.js';
import { mejorarDesplegables } from './desplegable.js';
import { textoBotonPago } from '../data/resumen-reserva.js';
import { nombrePasarela } from '../data/pasarelas.js';
import { pagarConCulqi } from './pago-culqi.js';

const $ = (s) => document.querySelector(s);
const soles = (c) => formatoSoles(Math.round(c / 100));
const l = new URLSearchParams(location.search).get('l') || '';
const h = (tag, texto, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = texto; return e; };

// DNI: 8 dígitos numéricos; CE y pasaporte admiten letras (como en /reservar/).
function ajustarDoc() {
  const dni = $('#s-tipo-doc').value === 'dni';
  $('#s-doc').inputMode = dni ? 'numeric' : 'text';
  $('#s-doc').maxLength = dni ? 8 : 12;
}
$('#s-tipo-doc').addEventListener('change', ajustarDoc);
ajustarDoc();
vigilarCampos($('#sus-form'));
// Listas propias de documento y país (src/scripts/desplegable.js).
mejorarDesplegables($('#sus-form'));

(async () => {
  let r = null;
  try { r = await fetch(`/api/suscripciones/link?l=${encodeURIComponent(l)}`, { cache: 'no-store' }); } catch {}
  const d = await r?.json().catch(() => null);
  if (!r?.ok || !d?.ok) { $('#sus').replaceChildren(h('h1', 'Este link ya no sirve'), h('p', d?.error || 'Pídele uno nuevo al equipo por WhatsApp.', 'rs-lead')); return; }
  const puntos = d.cobros
    ? [`Hoy pagas ${soles(d.cuota_centimos)}; luego se cobra solo cada mes.`, `Son ${d.cobros} cobros y termina, sin renovación.`,
      'Cancelas cuando quieras con el botón de cada recibo.', 'Si cancelas antes de terminar, pagas la diferencia entre lo que pagaste y el precio que corresponde a los meses usados.']
    : [`Hoy pagas ${soles(d.cuota_centimos)}; luego se cobra solo cada mes.`, 'Cancelas cuando quieras, sin penalidad.'];
  // El mismo resumen y el mismo botón de /reservar/, con la cuota que armó el equipo.
  const caja = nodoResumen({ titulo: d.titulo, detalle: 'Se cobra cada mes, con tarjeta', precio: soles(d.cuota_centimos), sufijo: 'al mes' });
  $('#s-pagar').textContent = textoBotonPago({ titulo: d.titulo, monto_centimos: d.cuota_centimos, forma: 'mensual', pasarela: d.pasarela });
  $('#s-pasarela').textContent = nombrePasarela(d);
  const ul = document.createElement('ul');
  ul.append(...puntos.map((p) => h('li', p)));
  $('#sus').replaceChildren(h('h1', `Hola, ${d.nombre}. Este es tu plan`), caja, ul);
  $('#s-acepto-t').textContent = d.cobros
    ? `Acepto ${d.cobros} cobros mensuales automáticos de ${soles(d.cuota_centimos)}, y que si cancelo antes del último pagaré la diferencia entre lo que pagué y el precio que corresponde a los meses usados. Acepto también las condiciones del servicio.`
    : `Acepto el cobro mensual automático de ${soles(d.cuota_centimos)} hasta que cancele y las condiciones del servicio.`;
  $('#sus-form').hidden = false;
})();

// Pagado o sin saber si se cobró: a la página que espera la confirmación, con el botón apagado para no pagar dos veces.
async function cobrarConCulqi(d, b) {
  const texto = b.textContent;
  b.textContent = 'Procesando tu pago…';
  const r = await pagarConCulqi({ cuerpo: { s: d.s, que: 'plan' }, datos: d.culqi, ruta: '/api/suscripciones/cobrar-culqi' });
  if (['activa', 'terminada', 'revisando'].includes(r.estado)) { location.href = `/suscribirse/listo/?s=${encodeURIComponent(d.s)}`; return; }
  b.textContent = texto;
  b.disabled = r.estado === 'vencida';
  if (r.estado !== 'cerrada') $('#s-error').textContent = r.mensaje || 'No pudimos cobrar. Intenta de nuevo.';
}

$('#sus-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const b = $('#s-pagar');
  b.disabled = true;
  $('#s-error').textContent = '';
  try {
    const r = await fetch('/api/suscripciones/link', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      l, email: $('#s-email').value, tipo_documento: $('#s-tipo-doc').value, documento: $('#s-doc').value,
      whatsapp: telefonoCompleto($('#s-pais').value, $('#s-whatsapp').value), acepto: $('#s-acepto').checked }) });
    const d = await r.json();
    if (r.ok && d.url) { location.href = d.url; return; }
    if (r.ok && d.culqi) { await cobrarConCulqi(d, b); return; }
    // Con penalidad pendiente (409) no hay url: el enlace de pago llega por correo.
    $('#s-error').textContent = d.error || 'Revisa tus datos.';
  } catch {
    $('#s-error').textContent = 'No pudimos conectar con el pago. Intenta de nuevo.';
  }
  b.disabled = false;
});
