-- Videollamadas con Alejandro y lista de interesados en la clase (prototipo, 2026-12-25).
-- Agenda APARTE de las reservas de pacientes: otra tabla, sin cobro y sin nutricionista asignada.
-- Se ve, cambia o cancela con el enlace de sus 2 días (/videollamada/?e=…), el mismo que ya tiene en su correo.
CREATE TABLE videollamadas (
  id                     INTEGER PRIMARY KEY AUTOINCREMENT,
  persona_id             INTEGER NOT NULL REFERENCES personas (id),
  precal_id              INTEGER REFERENCES recurso_precalificacion (id),
  camino                 TEXT CHECK (camino IN ('planes', 'videollamada')),
  inicio_utc             TEXT NOT NULL,
  fin_utc                TEXT NOT NULL,
  estado                 TEXT NOT NULL DEFAULT 'agendada' CHECK (estado IN ('agendada', 'cancelada')),
  veces_cambiada         INTEGER NOT NULL DEFAULT 0,
  prueba                 INTEGER NOT NULL DEFAULT 0,
  creado_en              TEXT NOT NULL,
  actualizado_en         TEXT NOT NULL,
  cancelada_en           TEXT,
  confirmacion_enviada_en TEXT,                           -- correo con el enlace (apagado por defecto)
  recordatorio_enviado_en TEXT
);
-- Un horario lo toma una sola persona: la base lo impide aunque dos lleguen a la vez.
CREATE UNIQUE INDEX videollamadas_horario_unico ON videollamadas (inicio_utc) WHERE estado = 'agendada';
CREATE INDEX videollamadas_persona ON videollamadas (persona_id);

-- Quien se anota para cuando abramos la clase. Una fila por persona.
CREATE TABLE lista_clase (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  persona_id  INTEGER NOT NULL UNIQUE REFERENCES personas (id),
  precal_id   INTEGER REFERENCES recurso_precalificacion (id),
  prueba      INTEGER NOT NULL DEFAULT 0,
  creado_en   TEXT NOT NULL
);
