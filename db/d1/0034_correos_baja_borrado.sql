-- Correos de los recursos gratis, baja y borrado (2026-12-25). Todo arranca apagado:
-- el envío con CORREOS_RECURSOS, el borrado con BORRADO_RECURSOS y lo de menores con BORRAR_MENORES.

-- Baja: un código al azar por persona va en el enlace de cada correo; la baja vale para todos los recursos.
ALTER TABLE personas ADD COLUMN baja_token TEXT;
ALTER TABLE personas ADD COLUMN baja_en TEXT;
-- Cuándo se borraron sus datos de contacto (12 meses después de su último pedido, o al ser menor).
ALTER TABLE personas ADD COLUMN anonimizada_en TEXT;
CREATE UNIQUE INDEX personas_baja_token ON personas (baja_token);

-- Un registro por correo y persona. La fila se escribe ANTES de enviar y es única, así que el mismo
-- correo nunca sale dos veces aunque dos tareas corran a la vez. «simulado» es el ensayo local: no
-- llama a Resend y no cuenta como enviado de verdad.
CREATE TABLE recurso_correos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  persona_id  INTEGER NOT NULL REFERENCES personas (id),
  recurso     TEXT NOT NULL,
  numero      INTEGER NOT NULL,                 -- 0 = entrega; 1 a 7 = los días
  modo        TEXT NOT NULL CHECK (modo IN ('real', 'simulado')),
  estado      TEXT NOT NULL CHECK (estado IN ('enviando', 'enviado')),
  asunto      TEXT,
  creado_en   TEXT NOT NULL,
  enviado_en  TEXT,
  UNIQUE (persona_id, recurso, numero, modo)
);
CREATE INDEX recurso_correos_persona ON recurso_correos (persona_id, recurso, modo);
