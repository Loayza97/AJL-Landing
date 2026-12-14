// Panel /panel/, «Pagos rechazados» (13-dic-2026): cada persona a la que Mercado Pago le rechazó un pago en 30 días,
// quién es, por qué y si ya se resolvió; el equipo marca «visto», «contactado» y «resuelto». Igual que «Por agendar»: lo nuevo
// sale resaltado con la campana hasta que alguien lo ve. Todo el texto se pinta con textContent.
import { mostrarLogin } from './panel-links.js';

const $ = (s) => document.querySelector(s);
const soles = (c) => (c == null ? '' : `S/${Math.round(c / 100)}`);
const fecha = (iso) => (iso ? new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)) : '—');
const dia = (iso) => new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', day: 'numeric', month: 'short' }).format(new Date(iso));

function aviso(t = '') { $('#rz-msg').textContent = t; $('#rz-msg').hidden = !t; }

const td = (...partes) => {
  const c = document.createElement('td');
  partes.filter((p) => p != null && p !== '').forEach((p, i) => {
    if (p instanceof Node) { c.append(p); return; }
    const e = document.createElement(i === 0 ? 'span' : 'small'); e.textContent = p; if (i > 0) e.style.display = 'block'; c.append(e);
  });
  return c;
};
const boton = (texto, alTocar, className = 'lk-btn lk-btn--borde lk-btn--mini') => {
  const b = Object.assign(document.createElement('button'), { type: 'button', className, textContent: texto });
  b.addEventListener('click', () => alTocar(b));
  return b;
};
const hecho = (t) => Object.assign(document.createElement('span'), { className: 'lk-hecho', textContent: t });

function celdaPersona(c) {
  const wa = c.whatsapp ? Object.assign(document.createElement('a'), { className: 'lk-wa', textContent: c.whatsapp, target: '_blank', rel: 'noopener',
    href: `https://wa.me/${c.whatsapp.replace(/\D/g, '')}` }) : null;
  const celda = td(c.nombre ?? 'Sin datos en la web', c.correo, wa, c.origen);
  if (c.nuevo) celda.prepend(Object.assign(document.createElement('span'), { className: 'lk-nueva lk-bloque', textContent: 'Nuevo rechazo' }));
  return celda;
}

function celdaIntentos(c) {
  const u = c.intentos[0];
  const tarjeta = [u.tarjeta ? `Tarjeta de ${u.tarjeta.toLowerCase()}` : null, u.fin ? `terminada en ${u.fin.replace(/\D/g, '')}` : null].filter(Boolean).join(' ');
  const veces = c.intentos.length === 1 ? '1 intento' : `${c.intentos.length} intentos`;
  const desde = c.intentos.length > 1 ? `desde el ${dia(c.intentos.at(-1).fecha)}` : null;
  return td(`${veces} · último ${fecha(u.fecha)}`, desde, `${soles(u.monto_centimos)}${u.validacion ? ' · validación de tarjeta al suscribirse (no es un cobro)' : u.cuota_mensual ? ' · cuota mensual' : ''}`, tarjeta || null);
}

function celdaSeguimiento(c) {
  const caja = document.createElement('td');
  if (c.nuevo) caja.append(boton('Visto', (b) => marcar(c, 'visto', true, b), 'lk-btn lk-btn--mini'), ' ');
  if (c.pago_despues) caja.append(hecho(`Resuelto: pagó el ${fecha(c.pago_despues)}`));
  else if (c.resuelto_en) caja.append(hecho(`Resuelto ${fecha(c.resuelto_en)} por ${c.resuelto_por}`));
  if (c.contactado_en) caja.append(hecho(`Contactado ${fecha(c.contactado_en)} por ${c.contactado_por}`));
  caja.append(boton(c.contactado_en ? 'Desmarcar contactado' : 'Marcar contactado', (b) => marcar(c, 'contactado', !c.contactado_en, b)));
  if (!c.pago_despues) caja.append(' ', boton(c.resuelto_en ? 'Reabrir' : 'Marcar resuelto', (b) => marcar(c, 'resuelto', !c.resuelto_en, b)));
  return caja;
}

function pintar(casos) {
  const abiertos = casos.filter((c) => !c.resuelto).length;
  const nuevos = casos.filter((c) => c.nuevo).length;
  $('#rz-aviso').textContent = nuevos ? `🔔 ${nuevos === 1 ? '1 rechazo nuevo' : `${nuevos} rechazos nuevos`}` : '';
  $('#rz-aviso').hidden = !nuevos;
  $('#rz-cuenta').textContent = casos.length ? `${abiertos} sin resolver de ${casos.length} en 30 días · toca para abrir` : 'ninguno en 30 días';
  $('#rz-filas').replaceChildren(...(casos.length ? casos.map((c) => {
    const tr = document.createElement('tr');
    if (c.resuelto) tr.style.opacity = '.6';
    if (c.nuevo) tr.classList.add('lk-fila--nueva');
    tr.append(celdaPersona(c), td(c.plan ?? '—'), celdaIntentos(c), td(c.intentos[0].motivo),
      td(c.proximo_reintento ? fecha(c.proximo_reintento) : '—', c.proximo_reintento ? 'Mercado Pago lo vuelve a cobrar solo' : null), celdaSeguimiento(c));
    return tr;
  }) : [Object.assign(document.createElement('tr'), { innerHTML: '<td colspan="6">Ningún pago rechazado en los últimos 30 días.</td>' })]));
}

export async function cargarRechazos() {
  const r = await fetch('/api/equipo/rechazos', { cache: 'no-store' }).catch(() => null);
  if (r?.status === 401) return false;
  const d = await r?.json().catch(() => null);
  if (!d?.ok) { aviso(d?.error || 'No pudimos cargar «Pagos rechazados». Recarga la página.'); return; }
  aviso();
  pintar(d.casos);
}

async function marcar(c, que, valor, b) {
  b.disabled = true;
  const r = await fetch('/api/equipo/rechazos', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clave: c.clave, que, valor, antes: c.antes ?? [] }) }).catch(() => null);
  if (r?.status === 401) { mostrarLogin(); return; }
  if (r?.ok) { await cargarRechazos(); return; }
  b.disabled = false;
  aviso('No se pudo guardar. Intenta de nuevo.');
}
