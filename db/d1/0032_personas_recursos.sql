-- Recursos gratis (2026-12-24): primero «tu plan de 2 días».
-- Lo de la persona va aparte de lo de cada recurso: otro recurso suma solo sus datos y su secuencia.

-- La persona: lo que se pide una vez y sirve para cualquier recurso. Se llena paso a paso.
CREATE TABLE personas (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  clave            TEXT NOT NULL UNIQUE,         -- huella del código que guarda la pestaña mientras llena (no el código)
  estado           TEXT NOT NULL CHECK (estado IN ('parcial', 'completa')),
  paso             TEXT NOT NULL,                -- último paso guardado: nombre, email, whatsapp, reto
  nombre           TEXT,
  email            TEXT,
  whatsapp         TEXT,                         -- con +código
  nacimiento       TEXT,                         -- AAAA-MM-DD; la pide la calculadora del recurso
  menor            INTEGER,                      -- 1 si tenía menos de 18 al dar su fecha; NULL mientras no la dé
  reto             TEXT,                         -- «¿Cuál es tu mayor reto con tu alimentación hoy?»
  acepta_novedades INTEGER NOT NULL DEFAULT 0,   -- casilla aparte y sin marcar
  permiso_texto    TEXT,
  permiso_en       TEXT,
  origen           TEXT,                         -- etiqueta del contenido del que llegó (`ig-story-plan-261224`)
  origen_en        TEXT,
  visita           TEXT,
  primer_recurso   TEXT NOT NULL,                -- por qué recurso entró
  prueba           INTEGER NOT NULL DEFAULT 0,
  creado_en        TEXT NOT NULL,
  actualizado_en   TEXT NOT NULL
);
CREATE INDEX personas_email ON personas (email);
CREATE INDEX personas_whatsapp ON personas (whatsapp);

-- Lo propio del recurso «tu plan de 2 días»: sus medidas, su nivel y la dirección de su página.
CREATE TABLE recurso_plan_dos_dias (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  persona_id     INTEGER NOT NULL REFERENCES personas (id),
  enlace         TEXT NOT NULL UNIQUE,           -- /mis-2-dias/<enlace>: la página de la persona
  sexo           TEXT NOT NULL CHECK (sexo IN ('mujer', 'hombre')),
  peso           REAL NOT NULL,
  talla          REAL NOT NULL,                  -- cm
  actividad      TEXT NOT NULL,
  edad           INTEGER NOT NULL,
  peso_ajustado  REAL NOT NULL,
  kcal           INTEGER NOT NULL,               -- sin redondear al nivel
  nivel          INTEGER NOT NULL,
  origen         TEXT,                           -- el de esta pasada (puede venir de otro contenido que el de la persona)
  prueba         INTEGER NOT NULL DEFAULT 0,
  visto_en       TEXT,                           -- primera vez que abrió su página
  vistas         INTEGER NOT NULL DEFAULT 0,
  creado_en      TEXT NOT NULL
);
CREATE INDEX recurso_plan_dos_dias_persona ON recurso_plan_dos_dias (persona_id);

-- La secuencia de correos de cada recurso. Aquí solo se anota que empezó; nada se envía todavía.
-- Se detiene si se da de baja. Comprar no la detiene.
-- 'compra' queda permitido en detenida_por, sin uso.
CREATE TABLE recurso_secuencias (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  persona_id    INTEGER NOT NULL REFERENCES personas (id),
  recurso       TEXT NOT NULL,
  empezo_en     TEXT NOT NULL,
  siguiente     INTEGER NOT NULL DEFAULT 0,      -- 0 = el correo de entrega; 1 a 7 = los días
  detenida_por  TEXT CHECK (detenida_por IN ('compra', 'baja')),
  detenida_en   TEXT,
  prueba        INTEGER NOT NULL DEFAULT 0,
  UNIQUE (persona_id, recurso)
);
