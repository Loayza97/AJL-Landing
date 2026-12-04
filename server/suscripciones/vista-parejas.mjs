// Plan Parejas en el panel del equipo (tarea 13). Sin DOM ni base: lo usan los scripts del panel y se prueba aquí.
import { clavePlan, duracionesDeProducto } from '../agenda/opciones.mjs';

// «Pareja con Beto Pérez»: el chip de la fila de una persona de una pareja.
export const chipPareja = (pareja) => (pareja ? (pareja.con ? `Pareja con ${pareja.con}` : 'Pareja') : null);

const PRODUCTOS_PAREJA = ['pareja_acompanamiento', 'pareja_constancia', 'pareja_mes'];

// El «Link de pareja» sale de la persona 1 de la compra web (su id es `pareja_de`); no de las citas que agendó otro link. Devuelve el plan de las citas
// siguientes (ej. `pareja_constancia:3`; el mes suelto es de pago único) o null si esa fila no lo ofrece.
export function planDeLinkPareja(f) {
  if (f.pareja?.orden !== 1 || f.procedencia !== 'web' || f.cancelada || !PRODUCTOS_PAREJA.includes(f.producto_id)) return null;
  const [duracion] = duracionesDeProducto(f.producto_id);
  return duracion ? clavePlan(f.producto_id, duracion.id) : null;
}

// Cada hija (quien salió de una pareja) va justo debajo de su madre. Una hija cuya madre no está en la lista
// (otro filtro) sale suelta, marcada, y no como plan propio.
export function agruparSuscripciones(filas) {
  const ids = new Set(filas.map((f) => f.id));
  const hijas = new Map();
  for (const f of filas) if (f.pareja_de && ids.has(f.pareja_de)) hijas.set(f.pareja_de, [...(hijas.get(f.pareja_de) ?? []), f]);
  const salida = [];
  for (const f of filas) {
    if (f.pareja_de && ids.has(f.pareja_de)) continue;
    salida.push({ fila: f, hija: Boolean(f.pareja_de), suelta: Boolean(f.pareja_de) });
    for (const h of hijas.get(f.id) ?? []) salida.push({ fila: h, hija: true, suelta: false });
  }
  return salida;
}

const ESTADO = { pendiente: 'Esperando primer cobro', activa: 'Activa', terminada: 'Terminó', cobro_fallido: 'Cobro fallido', cancelada: 'Cancelada' };
const MOTIVO = { paciente_boton: 'Canceló el paciente', paciente_mp: 'Canceló el paciente en Mercado Pago', cobro_fallido: 'Cobro fallido', equipo: 'Cancelada por el equipo' };

// El traspaso manda sobre el motivo: un traspaso vencido se guarda con `paciente_boton`, pero no lo canceló el paciente.
export function estadoSuscripcion(s) {
  const texto = ESTADO[s.estado] ?? s.estado;
  if (s.traspaso_estado === 'vencido') return { texto, detalle: 'Traspaso vencido: nadie lo cerró a tiempo' };
  if (s.traspaso_estado === 'hecho') return { texto, detalle: 'Traspaso hecho' };
  if (s.estado === 'activa' && s.traspaso_estado === 'pendiente') return { texto, detalle: 'Traspaso pendiente' };
  if (s.estado === 'cancelada') return { texto, detalle: MOTIVO[s.motivo_cancelacion] ?? null };
  return { texto, detalle: null };
}

export const traspasoPendiente = (s) => s.estado === 'activa' && s.traspaso_estado === 'pendiente';

export function textoLimite(iso) {
  if (!iso) return null;
  const p = Object.fromEntries(new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
    .formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  const sinPunto = (t) => t.replace(/\.$/, '');
  return `Límite: ${sinPunto(p.weekday)} ${p.day} ${sinPunto(p.month)}, ${p.hour}:${p.minute} ${p.dayPeriod}`.replace(/\s/g, ' ');
}

export const MSJ_TRASPASO_409 = 'Si el sistema vence el traspaso antes (corre cada 15 minutos), «Traspaso hecho» da un aviso de que ya no se puede.';
