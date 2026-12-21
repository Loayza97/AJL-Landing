-- Fecha de nacimiento de quien paga (paso 4 de /reservar/, 21-dic-2026): se pide siempre, también cuando la
-- sesión es para otra persona. Con «Para mí» es la misma del paciente. Vacía en las fichas anteriores y en el
-- Plan Parejas cuando paga una tercera persona. Solo agrega.
-- Hay que correrla ANTES de publicar la web que la usa: sin la columna, no se puede guardar ningún pago.
ALTER TABLE clientes ADD COLUMN pagador_fecha_nacimiento TEXT;
