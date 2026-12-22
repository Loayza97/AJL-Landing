// Reglas del negocio que el spec fija (Alejandro, 30-sep y 1-oct-2026).
// Los topes de minutos (del equipo y por nutricionista), las fechas sin tope, el horario
// del consultorio y el almuerzo ya no viven aquí: se editan en la pestaña «Disponibilidad»
// y se leen de D1 (migración 0023, config-disponibilidad.mjs).
export const DESDE_DIAS = 0;    // se puede reservar el mismo día; solo horas que aún no empiezan (Alejandro, 2026-11-12; antes 1)
// Margen mínimo entre la reserva y el inicio de la cita (Alejandro, 2026-11-12): solo horas que empiezan en 1 h o más.
export const MARGEN_MIN = 60;
// Días que se pueden pedir de una vez a /horas: la ventana completa y un margen.
export const MAX_DIAS_CONSULTA = 45;
export const HASTA_DIAS = 42;   // hasta seis semanas adelante (Romi, 2026-10-23; antes 21)
export const RETENCION_MIN = 15;
export const RETENCION_MAX_MIN = 30;
export const PESO_EVALUACION = 0.5; // «cuentan como 1/2»: lectura pendiente de Alejandro
export const MAX_RETENCIONES = 2;   // horas apartadas a la vez por persona
// Pago por transferencia (Alejandro, 21-dic-2026: «Pongamos 2 horas»): el horario se guarda
// mientras llega el comprobante por WhatsApp y el equipo lo confirma en el panel.
export const RETENCION_TRANSFERENCIA_MIN = 120;
// Tope de esa retención desde que se apartó la hora: los 30 min del formulario más las 2 horas.
// Así ir y volver entre Mercado Pago y la transferencia no la alarga sin fin.
export const RETENCION_TRANSFERENCIA_TOPE_MIN = RETENCION_MAX_MIN + RETENCION_TRANSFERENCIA_MIN;
