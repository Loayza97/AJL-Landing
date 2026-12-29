-- Reenvío del enlace perdido y calendario de las videollamadas (prototipo, 2026-12-25).

-- «Te reenviamos el enlace a tu correo»: un intento por fila, para el tope. Se guarda la huella
-- del correo (no el correo), y se borran a los 30 días con la tarea de borrado.
CREATE TABLE recurso_reenvios (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  huella     TEXT NOT NULL,          -- sha256 del correo en minúsculas
  enviado    INTEGER NOT NULL DEFAULT 0,  -- 1 si había un enlace y se mandó (o simuló)
  creado_en  TEXT NOT NULL
);
CREATE INDEX recurso_reenvios_huella ON recurso_reenvios (huella, creado_en);

-- El evento de cada videollamada en el calendario (apagado sin su variable).
ALTER TABLE videollamadas ADD COLUMN evento_id TEXT;
ALTER TABLE videollamadas ADD COLUMN enlace_meet TEXT;
-- 1 si el calendario falló al cancelar y el evento puede seguir ahí: revisarlo a mano.
ALTER TABLE videollamadas ADD COLUMN calendario_pendiente INTEGER NOT NULL DEFAULT 0;
