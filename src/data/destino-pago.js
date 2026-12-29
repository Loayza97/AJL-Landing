// Después del pago (20-dic-2026): qué pantalla ve la persona al volver de Mercado Pago a /reservar/listo/.
// Función pura: recibe lo que respondió /api/reservas/estado y devuelve el nombre de la pantalla.
//
// Regla de oro: «Pago aceptado» solo sale cuando el servidor dice que la reserva quedó `confirmada`.
// Con cualquier otra cosa (sin respuesta, un estado que no conocemos, Mercado Pago dice «approved»
// pero la web aún no confirmó la cita) la persona ve la espera, nunca un «listo» que no es cierto.

/** Estado de la reserva en la web. */
/** @typedef {'apartada' | 'pagando' | 'confirmada' | 'pagada_sin_hora' | 'expirada' | 'cancelada'} EstadoReserva */
/** Estado del último pago, tal como lo nombra Mercado Pago. */
/** @typedef {'approved' | 'in_process' | 'pending' | 'rejected'} EstadoPago */
/**
 * @typedef {'aceptado'      // «✓ Pago aceptado» y lo que sigue
 *   | 'sin_hora'            // pagó, pero la hora se ocupó: elige otra sin pagar de nuevo
 *   | 'en_revision'         // Mercado Pago lo dejó pendiente: «Recibimos tu pedido… puedes cerrar esta página»
 *   | 'espera'              // todavía no se sabe: se sigue preguntando
 *   | 'no_completo'         // volvió sin pagar
 *   | 'rechazado'           // «Tu pago no pasó»
 *   | 'vencida'             // se acabó el tiempo para pagar
 * } PantallaPago
 */

/** Cada cuánto se pregunta y cuántas veces: 40 consultas, una cada 3 s = 2 minutos como máximo. */
export const SONDEO = Object.freeze({ cadaMs: 3000, intentos: 40 });

const SIN_PAGAR = new Set(['apartada', 'pagando']);
const EN_REVISION = new Set(['pending', 'in_process']);

/**
 * @param {{ cobro_en_curso?: boolean, estado?: EstadoReserva, ultimo_pago?: EstadoPago | null, forma_pago?: 'mensual' | 'completo' } | null | undefined} d
 *   respuesta de /api/reservas/estado (o nada, si no respondió)
 * @param {{ pagoReal: boolean, mensual: boolean }} contexto
 *   pagoReal: la dirección trae un número de pago o de suscripción (hay algo que esperar);
 *   mensual: alguna respuesta anterior dijo que es pago mensual
 * @returns {PantallaPago}
 */
export function pantallaDePago(d, { pagoReal, mensual }) {
  if (!d || typeof d !== 'object') return 'espera';
  if (d.estado === 'confirmada') return 'aceptado';
  if (d.estado === 'pagada_sin_hora') return 'sin_hora';
  // Culqi no respondió al cobrar y la web lo está buscando: puede estar cobrado. Nunca «paga de nuevo» ni «elige otra hora».
  if (d.cobro_en_curso === true && d.estado !== 'cancelada') return 'en_revision';
  // Un pago en camino manda sobre el plazo vencido: si se aprueba, el servidor revive la reserva. Decirle
  // «se venció, elige otra hora» la llevaría a pagar dos veces.
  if (EN_REVISION.has(d.ultimo_pago)) return 'en_revision';
  if (d.estado === 'expirada') return d.ultimo_pago === 'approved' ? 'espera' : 'vencida';
  if (d.ultimo_pago === 'rejected') return 'rechazado';
  // De aquí en adelante solo se decide algo con una reserva que sigue sin pagar y sin ningún pago registrado.
  if (!SIN_PAGAR.has(d.estado) || d.ultimo_pago) return 'espera';
  // Pago mensual: Mercado Pago puede volver sin número y el primer cobro tarda.
  if (mensual || d.forma_pago === 'mensual') return 'espera';
  // Volvió con «Volver a la tienda», sin pagar: no hay pago que esperar.
  return pagoReal ? 'espera' : 'no_completo';
}

/** ¿Hay que volver a preguntar al servidor? @param {PantallaPago} pantalla */
export const sigueConsultando = (pantalla) => pantalla === 'espera' || pantalla === 'en_revision';
