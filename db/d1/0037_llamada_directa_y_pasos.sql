-- Página previa a la videollamada y lista de espera de la clase para quien llega sin enlace (prototipo, 2026-12-25).

-- Quien llega directo (sin el recurso) deja sus datos en el formulario y recibe un enlace para ver,
-- cambiar o cancelar su videollamada, como el de sus 2 días. La edad la escribe (no da fecha de nacimiento).
ALTER TABLE personas ADD COLUMN enlace_gestion TEXT;
ALTER TABLE personas ADD COLUMN edad INTEGER;
CREATE UNIQUE INDEX personas_enlace_gestion ON personas (enlace_gestion) WHERE enlace_gestion IS NOT NULL;

-- Cuántos llegan a cada paso de la videollamada: vio la página, reprodujo el video, terminó el
-- formulario, agendó, canceló. Sin datos personales: la visita es un código al azar de la pestaña.
CREATE TABLE llamada_pasos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  creado_en   TEXT NOT NULL,
  visita      TEXT,
  paso        TEXT NOT NULL CHECK (paso IN ('vio', 'video', 'formulario', 'agendo', 'cancelo')),
  desde       TEXT,                    -- recurso (venía con su enlace) o directo
  persona_id  INTEGER REFERENCES personas (id),
  prueba      INTEGER NOT NULL DEFAULT 0
);
-- Cada paso cuenta una vez por visita (recargar no suma).
CREATE UNIQUE INDEX llamada_pasos_unico ON llamada_pasos (visita, paso) WHERE visita IS NOT NULL;
CREATE INDEX llamada_pasos_creado ON llamada_pasos (creado_en);

-- Lista de espera de la clase: qué aviso leyó la persona al anotarse y cuándo.
-- Es el permiso para avisarle por correo o WhatsApp cuando abra la clase; no es la casilla de novedades.
ALTER TABLE lista_clase ADD COLUMN aviso_texto TEXT;
ALTER TABLE lista_clase ADD COLUMN aviso_en TEXT;
