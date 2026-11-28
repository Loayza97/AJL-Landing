-- Disponibilidad editable desde el panel (spec 2026-11-27). Nada se borra: se anula.
CREATE TABLE disp_semana (
  id TEXT PRIMARY KEY,
  alcance TEXT NOT NULL CHECK (alcance IN ('nutri', 'consultorio')),
  nutricionista_id TEXT,
  dia INTEGER NOT NULL CHECK (dia BETWEEN 0 AND 6),
  vale_desde TEXT NOT NULL,
  tramos TEXT NOT NULL,            -- JSON [[desdeMin, hastaMin], …]; [] = no viene / cerrado
  modalidad TEXT CHECK (modalidad IN ('ambas', 'video', 'presencial')),
  cada_dos_semanas TEXT,
  lote TEXT NOT NULL, creado_por TEXT NOT NULL, creado_en TEXT NOT NULL,
  anulado_por TEXT, anulado_en TEXT, anulado_lote TEXT,
  CHECK ((alcance = 'nutri') = (nutricionista_id IS NOT NULL)),
  CHECK ((alcance = 'nutri') = (modalidad IS NOT NULL))
);
CREATE UNIQUE INDEX disp_semana_una ON disp_semana(alcance, COALESCE(nutricionista_id, ''), dia, vale_desde) WHERE anulado_en IS NULL;

CREATE TABLE disp_ajustes (
  id TEXT PRIMARY KEY,
  clave TEXT NOT NULL CHECK (clave IN ('tope_equipo_semana', 'tope_equipo_sabado', 'tope_nutri_semana',
                                       'tope_nutri_sabado', 'almuerzo', 'palabras_clave')),
  valor TEXT NOT NULL,             -- JSON: minutos, [desdeMin, hastaMin] o true/false
  vale_desde TEXT NOT NULL,
  lote TEXT NOT NULL, creado_por TEXT NOT NULL, creado_en TEXT NOT NULL,
  anulado_por TEXT, anulado_en TEXT, anulado_lote TEXT
);
CREATE UNIQUE INDEX disp_ajustes_una ON disp_ajustes(clave, vale_desde) WHERE anulado_en IS NULL;

CREATE TABLE disp_dia (
  id TEXT PRIMARY KEY,
  fecha TEXT NOT NULL,
  alcance TEXT NOT NULL CHECK (alcance IN ('nutri', 'equipo')),
  nutricionista_id TEXT,
  tramos TEXT,                     -- nutri: JSON; [] = no viene
  modalidad TEXT CHECK (modalidad IN ('ambas', 'video', 'presencial')),
  cerrado INTEGER NOT NULL DEFAULT 0,
  consultorio TEXT,                -- equipo: JSON [desdeMin, hastaMin] o NULL
  almuerzo_abierto INTEGER NOT NULL DEFAULT 0,
  tope_equipo_min INTEGER,
  sin_tope INTEGER NOT NULL DEFAULT 0,
  lote TEXT NOT NULL, creado_por TEXT NOT NULL, creado_en TEXT NOT NULL,
  anulado_por TEXT, anulado_en TEXT, anulado_lote TEXT,
  google_evento_id TEXT, google_pendiente INTEGER NOT NULL DEFAULT 0,
  CHECK ((alcance = 'nutri') = (nutricionista_id IS NOT NULL))
);
CREATE UNIQUE INDEX disp_dia_uno ON disp_dia(fecha, alcance, COALESCE(nutricionista_id, '')) WHERE anulado_en IS NULL;
CREATE INDEX disp_dia_google ON disp_dia(google_pendiente) WHERE google_pendiente = 1;

-- Cada guardado del panel es un lote: quién y cuándo, y quién y cuándo lo deshizo.
-- disp_lote_filas dice qué filas creó y cuáles anuló, para que el historial y
-- «Deshacer» no dependan de anulado_lote (que una fila revivida pierde). La
-- siembra no tiene lote aquí: no sale en el historial ni se deshace.
-- `orden` dice qué lote se guardó después (1, 2, 3…, lo asigna el mismo INSERT):
-- deshacer y el historial lo usan en vez de la hora o del rowid implícito.
CREATE TABLE disp_lotes (
  lote TEXT PRIMARY KEY,
  orden INTEGER NOT NULL UNIQUE,
  por TEXT NOT NULL, en TEXT NOT NULL,
  deshecho_por TEXT, deshecho_en TEXT,
  CHECK ((deshecho_por IS NULL) = (deshecho_en IS NULL))
);

CREATE TABLE disp_lote_filas (
  lote TEXT NOT NULL REFERENCES disp_lotes(lote),
  tabla TEXT NOT NULL CHECK (tabla IN ('semana', 'ajustes', 'dias')),
  fila_id TEXT NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('creada', 'anulada')),
  PRIMARY KEY (lote, tabla, fila_id)
);
CREATE INDEX disp_lote_filas_fila ON disp_lote_filas(tabla, fila_id);

-- ─── Siembra: lo que la web vende hoy (28-nov-2026), en minutos desde la medianoche de Lima ───
-- dia: 0 = domingo. Las ids de la semana son 's-<alcance o nutri>-<dia>'.
-- Consultorio (HORARIO_CLINICA) y ventanas de cada nutri (src/data/nutricionistas.js). Un día sin
-- ventana no lleva fila. La 'presencial' del código también se vende por video: aquí es 'ambas'.
INSERT INTO disp_semana (id, alcance, nutricionista_id, dia, tramos, modalidad, cada_dos_semanas, vale_desde, lote, creado_por, creado_en) VALUES
  ('s-consultorio-0', 'consultorio', NULL, 0, '[]', NULL, NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-consultorio-1', 'consultorio', NULL, 1, '[[600,1200]]', NULL, NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-consultorio-2', 'consultorio', NULL, 2, '[[600,1200]]', NULL, NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-consultorio-3', 'consultorio', NULL, 3, '[[540,1200]]', NULL, NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-consultorio-4', 'consultorio', NULL, 4, '[[600,1200]]', NULL, NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-consultorio-5', 'consultorio', NULL, 5, '[[600,1200]]', NULL, NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-consultorio-6', 'consultorio', NULL, 6, '[[540,1140]]', NULL, NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-nico-1', 'nutri', 'nico', 1, '[[660,1200]]', 'ambas', NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-nico-2', 'nutri', 'nico', 2, '[[660,1200]]', 'ambas', NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-nico-3', 'nutri', 'nico', 3, '[[660,1200]]', 'ambas', '2026-10-28', '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-nico-4', 'nutri', 'nico', 4, '[[660,1200]]', 'ambas', NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-nico-5', 'nutri', 'nico', 5, '[[660,1200]]', 'video', NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-nico-6', 'nutri', 'nico', 6, '[[540,1080]]', 'ambas', '2026-11-07', '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-paola-1', 'nutri', 'paola', 1, '[[840,1200]]', 'video', NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-paola-3', 'nutri', 'paola', 3, '[[840,1140]]', 'ambas', NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-paola-5', 'nutri', 'paola', 5, '[[840,1200]]', 'ambas', NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-paola-6', 'nutri', 'paola', 6, '[[600,1140]]', 'ambas', NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-jussara-1', 'nutri', 'jussara', 1, '[[600,1020]]', 'ambas', NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-jussara-2', 'nutri', 'jussara', 2, '[[600,1020]]', 'ambas', NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-jussara-3', 'nutri', 'jussara', 3, '[[540,1020]]', 'ambas', NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-jussara-4', 'nutri', 'jussara', 4, '[[600,1020]]', 'ambas', NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-jussara-5', 'nutri', 'jussara', 5, '[[600,1020]]', 'ambas', NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-jussara-6', 'nutri', 'jussara', 6, '[[540,780]]', 'ambas', NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-paolo-1', 'nutri', 'paolo', 1, '[[840,1200]]', 'ambas', NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-paolo-2', 'nutri', 'paolo', 2, '[[840,1200]]', 'ambas', '2026-10-20', '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-paolo-4', 'nutri', 'paolo', 4, '[[840,1200]]', 'ambas', NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-paolo-5', 'nutri', 'paolo', 5, '[[840,1200]]', 'ambas', NULL, '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-paolo-6', 'nutri', 'paolo', 6, '[[600,1020]]', 'ambas', '2026-10-17', '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

-- Topes en minutos (constantes.mjs), almuerzo (HORA_ALMUERZO) y lectura de palabras clave del calendario.
INSERT INTO disp_ajustes (id, clave, valor, vale_desde, lote, creado_por, creado_en) VALUES
  ('s-tope_equipo_semana', 'tope_equipo_semana', '360', '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-tope_equipo_sabado', 'tope_equipo_sabado', '480', '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-tope_nutri_semana', 'tope_nutri_semana', '240', '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-tope_nutri_sabado', 'tope_nutri_sabado', '300', '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-almuerzo', 'almuerzo', '[780,840]', '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('s-palabras_clave', 'palabras_clave', 'true', '2026-01-01', 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

-- SIN_TOPE_FECHAS. Las aperturas ya pasadas no se siembran.
INSERT INTO disp_dia (id, fecha, alcance, sin_tope, lote, creado_por, creado_en) VALUES
  ('s-sin-tope-2026-11-28', '2026-11-28', 'equipo', 1, 'siembra-2026-11', 'migracion', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
