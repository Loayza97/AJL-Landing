-- Precalificación de «Quiero mi plan» (prototipo, 2026-12-25).
-- Una fila por pasada: cuándo empezó, la última pregunta que respondió, a qué camino llegó y sus
-- respuestas. Sirve para ver en qué pregunta se va la gente y cuántos llegan a cada camino.
CREATE TABLE recurso_precalificacion (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  clave            TEXT NOT NULL UNIQUE,         -- huella del código que guarda la pestaña (no el código)
  persona_id       INTEGER REFERENCES personas (id),  -- NULL si llegó sin el enlace de sus 2 días
  enlace           TEXT,                         -- el de /mis-2-dias/<enlace>, si llegó con él
  desde            TEXT,                         -- de dónde abrió: mis-2-dias, correo-7, …
  origen           TEXT,
  ultima_pregunta  TEXT,                         -- intento, como_le_fue, urgencia, presupuesto
  intento          TEXT,                         -- con quién lo intentó antes, o «no»
  como_le_fue      TEXT,
  urgencia         TEXT,
  presupuesto      TEXT,
  camino           TEXT CHECK (camino IN ('clase', 'clinica', 'planes', 'videollamada', 'whatsapp')),
  salio_por        TEXT,                         -- lo que tocó al final: el botón del camino, o «prefiero WhatsApp»
  prueba           INTEGER NOT NULL DEFAULT 0,
  empezo_en        TEXT NOT NULL,
  actualizado_en   TEXT NOT NULL,
  termino_en       TEXT
);
CREATE INDEX recurso_precalificacion_persona ON recurso_precalificacion (persona_id);
CREATE INDEX recurso_precalificacion_empezo ON recurso_precalificacion (empezo_en);
