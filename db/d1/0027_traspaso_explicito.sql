-- Plan Parejas: si el traspaso pendiente lo pidió quien paga («me retiro y la otra persona paga lo suyo») o salió
-- solo porque Mercado Pago no deja bajar el monto (MP_CAMBIO_MONTO distinto de '1'). Solo el explícito suma la
-- penalidad de quien seguía al vencer. Solo agrega; NULL (filas anteriores) se trata como implícito.
ALTER TABLE suscripciones ADD COLUMN traspaso_explicito INTEGER;
