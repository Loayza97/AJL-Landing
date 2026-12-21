-- Fecha de nacimiento de quien paga (paso 4 de /reservar/, 21-dic-2026): se pide siempre, también cuando la
-- sesión es para otra persona. Con «Para mí» es la misma del paciente. En el Plan Parejas es la de quien
-- paga de los dos o la de «Otra persona», que también la escribe. Vacía en las fichas anteriores. Solo agrega.
-- Hay que correrla ANTES de publicar la web que la usa: sin la columna, no se puede guardar ningún pago.
ALTER TABLE clientes ADD COLUMN pagador_fecha_nacimiento TEXT;
