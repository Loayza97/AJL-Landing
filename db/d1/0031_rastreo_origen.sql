-- Rastreo del origen (2026-12-09): de qué video o enlace llega cada persona.
-- El «origen» viaja en el enlace (`ig-reel-paneton-261207`). Ver docs/utms.md.

-- Guías que se entregan en /guia/. Las crea el equipo desde /panel/guias/.
CREATE TABLE guias (
  id             TEXT PRIMARY KEY,           -- nombre corto, va en el enlace: snacks-de-cine
  titulo         TEXT NOT NULL,
  promesa        TEXT NOT NULL DEFAULT '',
  tipo           TEXT NOT NULL DEFAULT 'archivo' CHECK (tipo IN ('archivo', 'lista')),  -- lista: inscripción sin archivo (la clase)
  enlace         TEXT NOT NULL CHECK ((tipo = 'archivo' AND enlace LIKE 'https://%') OR (tipo = 'lista' AND enlace = '')),
  activa         INTEGER NOT NULL DEFAULT 1,
  creado_por     TEXT,
  creado_en      TEXT NOT NULL,
  actualizado_en TEXT NOT NULL
);

-- Lo que pasó en una visita. Solo se agrega. Sin datos personales.
CREATE TABLE rastreo_eventos (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  creado_en TEXT NOT NULL,
  visita    TEXT NOT NULL,                     -- código al azar que dura lo que la pestaña
  evento    TEXT NOT NULL CHECK (evento IN ('visita', 'guia_no_encontrada', 'guia_abierta', 'taller', 'whatsapp')),
  origen    TEXT,
  guia_id   TEXT,
  pagina    TEXT,
  detalle   TEXT,
  prueba    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX rastreo_eventos_creado ON rastreo_eventos (creado_en);

-- Una pasada de una persona por una guía. Se llena paso a paso.
CREATE TABLE guia_registros (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  visita           TEXT NOT NULL,
  guia_id          TEXT NOT NULL,
  origen           TEXT,
  origen_en        TEXT,                       -- hora en que ese origen llegó a la pestaña
  estado           TEXT NOT NULL CHECK (estado IN ('parcial', 'completa')),
  paso             TEXT NOT NULL,
  nombre           TEXT,
  email            TEXT,
  whatsapp         TEXT,
  respuestas       TEXT,
  quiere_taller    INTEGER NOT NULL DEFAULT 0,
  acepta_novedades INTEGER NOT NULL DEFAULT 0,
  permiso_texto    TEXT,
  permiso_en       TEXT,
  dispositivo      TEXT,                       -- hash de la cookie ajl_guia
  reconocido       INTEGER NOT NULL DEFAULT 0,
  prueba           INTEGER NOT NULL DEFAULT 0,
  creado_en        TEXT NOT NULL,
  actualizado_en   TEXT NOT NULL,
  UNIQUE (visita, guia_id)
);
CREATE INDEX guia_registros_whatsapp ON guia_registros (whatsapp);
CREATE INDEX guia_registros_email ON guia_registros (email);
CREATE INDEX guia_registros_dispositivo ON guia_registros (dispositivo);

-- La cuenta de cada día (UTC), para los topes que protegen el cupo de la reserva.
CREATE TABLE rastreo_dia (
  dia       TEXT PRIMARY KEY,
  eventos   INTEGER NOT NULL DEFAULT 0,
  registros INTEGER NOT NULL DEFAULT 0
);

-- De qué enlace llegó cada reserva y a qué hora llegó ese enlace a la pestaña.
ALTER TABLE reservas ADD COLUMN origen TEXT;
ALTER TABLE reservas ADD COLUMN origen_en TEXT;
