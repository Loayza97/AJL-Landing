// «¿Para quién es la sesión?» del paso 4 de /reservar/ (21-dic-2026): dos botones, «Para mí» ('yo') y
// «Para otra persona» ('otra'), ninguno marcado al inicio. Quien paga y el paciente tienen cada uno su caja de
// fecha, así que la elección solo decide para_mi. Pruebas: server/reservas/para-quien.test.mjs.

export const ERROR_PARA_QUIEN = 'Elige para quién es la sesión.';

export function datosParaQuien(eleccion) {
  if (eleccion === 'yo') return { ok: true, para_mi: true };
  if (eleccion === 'otra') return { ok: true, para_mi: false };
  return { ok: false, error: ERROR_PARA_QUIEN, campo: 'para_quien' };
}
