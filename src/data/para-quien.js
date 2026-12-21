// «¿Para quién es la sesión?» del paso 4 de /reservar/ (21-dic-2026): dos botones, «Para mí» ('yo') y
// «Para otra persona» ('otra'), ninguno marcado al inicio. Reemplazan la casilla «La sesión es para mí» y
// mandan lo mismo que ella. La página tiene una sola caja de fecha: con «Para mí» es la de quien paga
// (fecha_nacimiento); con «Para otra persona», la del paciente (paciente_fecha_nacimiento).
// Pruebas: server/reservas/para-quien.test.mjs.

export const ERROR_PARA_QUIEN = 'Elige para quién es la sesión.';

export function datosParaQuien(eleccion, fecha) {
  if (eleccion === 'yo') return { ok: true, para_mi: true, fecha_nacimiento: fecha, paciente_fecha_nacimiento: '' };
  if (eleccion === 'otra') return { ok: true, para_mi: false, fecha_nacimiento: '', paciente_fecha_nacimiento: fecha };
  return { ok: false, error: ERROR_PARA_QUIEN, campo: 'para_quien' };
}

export const etiquetaFecha = (eleccion) => (eleccion === 'otra' ? 'Su fecha de nacimiento' : 'Tu fecha de nacimiento');
