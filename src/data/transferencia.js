// ─── Pago por transferencia (Alejandro, 21-dic-2026) ─────────────────────────
// Un solo lugar para la cuenta, el WhatsApp del comprobante y el mensaje que se arma.
// Lo usan /reservar/ (pantalla «Transfiere…»), el servidor (código de la reserva) y el panel.
// Sus palabras: «haz tu transferencia de este monto y manda el comprobante a este WhatsApp
// después […] y solo me manden el comprobante y listo». El horario se guarda 2 horas.
import { contacto } from './contacto.js';

export const transferencia = {
  banco: 'BCP',
  moneda: 'Soles',
  // Como se muestran; «Copiar» copia solo los dígitos (así lo pegan en la app del banco).
  cuenta: '1939 1104 8080 57',
  cci: '0021 9319 1104 8080 5713',
  titular: 'Alejandro Juan Loayza Jordán',
  // El comprobante va al WhatsApp de pacientes (912), no al de ventas.
  whatsapp: contacto.whatsappPacientes,
  whatsappTexto: contacto.telefonoPacientesTexto,
};

// Minutos que se guarda el horario mientras llega el comprobante (lo decide el servidor:
// server/reservas/constantes.mjs, RETENCION_TRANSFERENCIA_MIN; aquí solo para el texto).
export const HORAS_TRANSFERENCIA = 2;

export const soloDigitos = (s) => String(s ?? '').replace(/\D/g, '');

// Código corto de la reserva que el equipo busca en el panel («Esperando transferencia»):
// las 6 primeras letras o cifras del id, en mayúsculas.
export const codigoReserva = (id) => String(id ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase();

// «7:15 p. m.» en hora de Lima.
export const horaLimite = (iso) => new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', hour: 'numeric', minute: '2-digit', hour12: true })
  .format(new Date(iso)).replace(/\s+/g, ' ');

// El mensaje ya escrito para WhatsApp: monto, código, plan, día y hora, y nombre.
// Cierra la frase con punto, sin duplicarlo cuando ya termina en «a. m.» o «p. m.».
const conPunto = (t) => (t.endsWith('.') ? t : `${t}.`);

export function mensajeComprobante({ monto, codigo, plan, cuando, nombre }) {
  const partes = [`Hola, hice la transferencia de ${monto} por mi reserva ${codigo}.`];
  if (plan) partes.push(conPunto(`Plan: ${plan}`));
  if (cuando) partes.push(conPunto(`Sesión: ${cuando}`));
  if (nombre) partes.push(`A nombre de ${nombre}.`);
  partes.push('Adjunto mi comprobante.');
  return partes.join(' ');
}

export const enlaceComprobante = (datos) => `https://wa.me/${transferencia.whatsapp}?text=${encodeURIComponent(mensajeComprobante(datos))}`;
