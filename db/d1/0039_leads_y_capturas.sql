-- 0039 · Fase 1a de las tablas del funnel: leads, contactos, permisos y capturas.
--
-- Borra y crea: vale solo porque no hay leads reales. Borra las filas de PRUEBA de `personas` y de las
-- 6 tablas que cuelgan de ella. Conserva: guias, guia_registros, rastreo_dia, recurso_reenvios, los
-- eventos de rastreo_eventos y los conteos de llamada_pasos.
-- Antes de aplicarla en una base con datos hace falta autorización para borrar esas pruebas.

-- ── 0. El candado. Va primero, antes de borrar nada: si en las tablas que se van a borrar hay una sola
-- fila que NO es de prueba, la segunda instrucción falla y la migración no sigue. Es lo que impide que
-- alguien la aplique por error en una base que ya tiene leads de verdad.
-- Cuenta las 6 tablas que llevan la marca `prueba`. `recurso_correos` no la tiene: sus filas cuelgan
-- siempre de una fila de `personas`, que sí se cuenta.
CREATE TABLE candado_0039 (filas_que_no_son_de_prueba INTEGER NOT NULL CHECK (filas_que_no_son_de_prueba = 0));
INSERT INTO candado_0039 (filas_que_no_son_de_prueba)
  SELECT (SELECT COUNT(*) FROM personas WHERE prueba = 0)
       + (SELECT COUNT(*) FROM recurso_plan_dos_dias WHERE prueba = 0)
       + (SELECT COUNT(*) FROM recurso_secuencias WHERE prueba = 0)
       + (SELECT COUNT(*) FROM recurso_precalificacion WHERE prueba = 0)
       + (SELECT COUNT(*) FROM videollamadas WHERE prueba = 0)
       + (SELECT COUNT(*) FROM lista_clase WHERE prueba = 0);
DROP TABLE candado_0039;

-- ── 1. Fuera lo que apunta a `personas`. Las hijas primero: la base no deja borrar a la madre con hijas.
DROP TABLE lista_clase;
DROP TABLE videollamadas;
DROP TABLE recurso_correos;
DROP TABLE recurso_secuencias;
DROP TABLE recurso_plan_dos_dias;
DROP TABLE recurso_precalificacion;

-- `llamada_pasos` pierde la columna que llevaba a una persona. Se rehace y conserva sus conteos.
CREATE TABLE llamada_pasos_nueva (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  creado_en   TEXT NOT NULL,
  visita      TEXT,
  paso        TEXT NOT NULL CHECK (paso IN ('vio', 'video', 'formulario', 'agendo', 'cancelo')),
  desde       TEXT,
  prueba      INTEGER NOT NULL DEFAULT 0
);
INSERT INTO llamada_pasos_nueva (id, creado_en, visita, paso, desde, prueba)
  SELECT id, creado_en, visita, paso, desde, prueba FROM llamada_pasos;
DROP TABLE llamada_pasos;
ALTER TABLE llamada_pasos_nueva RENAME TO llamada_pasos;
CREATE UNIQUE INDEX llamada_pasos_unico ON llamada_pasos (visita, paso) WHERE visita IS NOT NULL;
CREATE INDEX llamada_pasos_creado ON llamada_pasos (creado_en);

DROP TABLE personas;

-- Los eventos dejan de guardar el identificador de ManyChat. La columna no tiene índice: se quita sin rehacer.
ALTER TABLE rastreo_eventos DROP COLUMN manychat_id;

-- ── 2. El catálogo. Tabla nueva: `guias` y `guia_registros` no se tocan hasta la fase 1b.
-- Mismas 9 columnas que `guias`, para que en la 1b sus filas entren tal cual.
CREATE TABLE recursos (
  id             TEXT PRIMARY KEY,
  tipo           TEXT NOT NULL CHECK (tipo IN ('archivo', 'lista', 'herramienta')),
  titulo         TEXT NOT NULL,
  promesa        TEXT NOT NULL DEFAULT '',
  enlace         TEXT NOT NULL DEFAULT '' CHECK ((tipo = 'archivo' AND enlace LIKE 'https://%') OR (tipo <> 'archivo' AND enlace = '')),
  activa         INTEGER NOT NULL DEFAULT 1 CHECK (activa IN (0, 1)),
  creado_por     TEXT,
  creado_en      TEXT NOT NULL,
  actualizado_en TEXT NOT NULL
);
INSERT INTO recursos (id, tipo, titulo, creado_por, creado_en, actualizado_en) VALUES
  ('plan-2-dias', 'herramienta', 'Tu plan de 2 días', 'migracion-0039', '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z'),
  ('llamada',     'herramienta', 'Videollamada',      'migracion-0039', '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z'),
  ('clase',       'lista',       'Lista de la clase', 'migracion-0039', '2026-12-28T00:00:00.000Z', '2026-12-28T00:00:00.000Z');

-- ── 3. La identidad.
CREATE TABLE leads (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre            TEXT,
  baja_token        TEXT UNIQUE,                    -- nace con el lead; va en los dos enlaces de baja
  baja_recursos_en  TEXT,                           -- no más correos de los recursos gratis (la serie)
  baja_novedades_en TEXT,                           -- no más novedades ni ofertas. Son dos bajas separadas
  fusionado_en      INTEGER REFERENCES leads (id),  -- si el equipo decide que es otra ficha; nada se mueve
  anonimizado_en    TEXT,
  es_prueba         INTEGER NOT NULL DEFAULT 0 CHECK (es_prueba IN (0, 1)),
  creado_en         TEXT NOT NULL,
  actualizado_en    TEXT NOT NULL,
  CHECK (fusionado_en IS NULL OR fusionado_en <> id)
);
CREATE INDEX leads_fusionado ON leads (fusionado_en) WHERE fusionado_en IS NOT NULL;

CREATE TABLE lead_identificadores (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id    INTEGER NOT NULL REFERENCES leads (id),
  tipo       TEXT NOT NULL CHECK (tipo IN ('correo', 'whatsapp')),
  valor      TEXT NOT NULL,
  es_prueba  INTEGER NOT NULL DEFAULT 0 CHECK (es_prueba IN (0, 1)),
  creado_en  TEXT NOT NULL,
  UNIQUE (es_prueba, tipo, valor)
);
CREATE INDEX lead_identificadores_lead ON lead_identificadores (lead_id);

-- ── 4. La captura: un formulario llenado (hoy `personas`, sin la identidad ni los permisos).
CREATE TABLE capturas (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id        INTEGER REFERENCES leads (id),
  recurso_id     TEXT NOT NULL REFERENCES recursos (id),
  clave          TEXT NOT NULL UNIQUE,
  enlace_gestion TEXT,
  estado         TEXT NOT NULL CHECK (estado IN ('parcial', 'completa')),
  paso           TEXT NOT NULL,
  nombre         TEXT,
  correo_id      INTEGER REFERENCES lead_identificadores (id),
  whatsapp_id    INTEGER REFERENCES lead_identificadores (id),
  nacimiento     TEXT,
  edad           INTEGER,
  menor          INTEGER CHECK (menor IN (0, 1)),
  reto           TEXT,
  origen         TEXT,
  origen_en      TEXT,
  visita         TEXT,
  manychat_id    TEXT,
  prueba         INTEGER NOT NULL DEFAULT 0 CHECK (prueba IN (0, 1)),
  creado_en      TEXT NOT NULL,
  actualizado_en TEXT NOT NULL,
  CHECK ((correo_id IS NULL AND whatsapp_id IS NULL) OR lead_id IS NOT NULL)  -- con contacto, siempre con lead
);
CREATE UNIQUE INDEX capturas_enlace_gestion ON capturas (enlace_gestion) WHERE enlace_gestion IS NOT NULL;
CREATE INDEX capturas_lead ON capturas (lead_id) WHERE lead_id IS NOT NULL;
CREATE INDEX capturas_correo ON capturas (correo_id) WHERE correo_id IS NOT NULL;
CREATE INDEX capturas_whatsapp ON capturas (whatsapp_id) WHERE whatsapp_id IS NOT NULL;

-- ── 5. Los permisos: una fila por aviso aceptado.
CREATE TABLE lead_permisos (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  captura_id    INTEGER NOT NULL REFERENCES capturas (id),
  tipo          TEXT NOT NULL CHECK (tipo IN ('uso_de_datos', 'serie_de_correos', 'novedades', 'contacto_por_videollamada', 'aviso_de_clase')),
  recurso_id    TEXT REFERENCES recursos (id),
  version_texto TEXT NOT NULL,
  texto         TEXT NOT NULL,
  otorgado_en   TEXT NOT NULL,
  revocado_en   TEXT,
  CHECK ((tipo = 'aviso_de_clase') = (recurso_id IS NOT NULL))
);
-- Único solo entre los vigentes, y el recurso vacío cuenta como un valor: así no entra dos veces el
-- mismo aviso y quien lo retiró puede volver a aceptarlo.
CREATE UNIQUE INDEX lead_permisos_vigente
  ON lead_permisos (captura_id, tipo, COALESCE(recurso_id, ''), version_texto) WHERE revocado_en IS NULL;

-- ── 6. Lo propio de cada recurso, ahora colgado de la captura.
CREATE TABLE recurso_plan_dos_dias (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  captura_id      INTEGER NOT NULL REFERENCES capturas (id),
  enlace          TEXT NOT NULL UNIQUE,
  sexo            TEXT NOT NULL CHECK (sexo IN ('mujer', 'hombre')),
  peso            REAL NOT NULL,
  talla           REAL NOT NULL,
  actividad       TEXT NOT NULL,
  edad            INTEGER NOT NULL,
  peso_ajustado   REAL NOT NULL,
  kcal            INTEGER NOT NULL,
  nivel           INTEGER NOT NULL,
  origen          TEXT,
  prueba          INTEGER NOT NULL DEFAULT 0,
  visto_en        TEXT,
  vistas          INTEGER NOT NULL DEFAULT 0,
  creado_en       TEXT NOT NULL,
  version_formula TEXT NOT NULL,                  -- con qué versión de la fórmula se calculó
  version_menu    TEXT NOT NULL                   -- qué versión del banco de menús estaba vigente
);
CREATE INDEX recurso_plan_dos_dias_captura ON recurso_plan_dos_dias (captura_id);

CREATE TABLE recurso_precalificacion (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  clave            TEXT NOT NULL UNIQUE,
  captura_id       INTEGER REFERENCES capturas (id),   -- vacía si llegó sin su enlace
  desde            TEXT,
  origen           TEXT,
  ultima_pregunta  TEXT,
  intento          TEXT,
  como_le_fue      TEXT,
  urgencia         TEXT,
  presupuesto      TEXT,
  camino           TEXT CHECK (camino IN ('clase', 'clinica', 'planes', 'videollamada', 'whatsapp')),
  salio_por        TEXT,
  prueba           INTEGER NOT NULL DEFAULT 0,
  empezo_en        TEXT NOT NULL,
  actualizado_en   TEXT NOT NULL,
  termino_en       TEXT
);
CREATE INDEX recurso_precalificacion_captura ON recurso_precalificacion (captura_id) WHERE captura_id IS NOT NULL;
CREATE INDEX recurso_precalificacion_empezo ON recurso_precalificacion (empezo_en);

CREATE TABLE videollamadas (
  id                      INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id                 INTEGER NOT NULL REFERENCES leads (id),
  captura_id              INTEGER NOT NULL REFERENCES capturas (id),
  precal_id               INTEGER REFERENCES recurso_precalificacion (id),
  camino                  TEXT CHECK (camino IN ('planes', 'videollamada')),
  inicio_utc              TEXT NOT NULL,
  fin_utc                 TEXT NOT NULL,
  estado                  TEXT NOT NULL DEFAULT 'agendada' CHECK (estado IN ('agendada', 'cancelada')),
  veces_cambiada          INTEGER NOT NULL DEFAULT 0,
  prueba                  INTEGER NOT NULL DEFAULT 0,
  creado_en               TEXT NOT NULL,
  actualizado_en          TEXT NOT NULL,
  cancelada_en            TEXT,
  confirmacion_enviada_en TEXT,
  recordatorio_enviado_en TEXT,
  evento_id               TEXT,
  enlace_meet             TEXT,
  calendario_pendiente    INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX videollamadas_horario_unico ON videollamadas (inicio_utc) WHERE estado = 'agendada';
CREATE INDEX videollamadas_lead ON videollamadas (lead_id);
CREATE INDEX videollamadas_captura ON videollamadas (captura_id);

-- ── 7. La serie y los correos.
CREATE TABLE recurso_secuencias (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id       INTEGER NOT NULL REFERENCES leads (id),
  captura_id    INTEGER NOT NULL REFERENCES capturas (id),  -- a qué pasada le escribe
  recurso_id    TEXT NOT NULL REFERENCES recursos (id),
  empezo_en     TEXT NOT NULL,
  siguiente     INTEGER NOT NULL DEFAULT 0,
  detenida_por  TEXT CHECK (detenida_por IN ('compra', 'baja', 'repetida')),
  detenida_en   TEXT,
  prueba        INTEGER NOT NULL DEFAULT 0,
  UNIQUE (lead_id, recurso_id)
);
CREATE INDEX recurso_secuencias_captura ON recurso_secuencias (captura_id);

CREATE TABLE recurso_correos (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id          INTEGER NOT NULL REFERENCES leads (id),                 -- de quién es la serie
  captura_id       INTEGER NOT NULL REFERENCES capturas (id),              -- de qué pasada salió: su enlace y su permiso
  identificador_id INTEGER NOT NULL REFERENCES lead_identificadores (id),  -- a qué dirección salió
  recurso_id       TEXT NOT NULL REFERENCES recursos (id),
  numero           INTEGER NOT NULL,                                       -- −1 recordatorio; 0 entrega; 1 a 7 la serie
  modo             TEXT NOT NULL CHECK (modo IN ('real', 'simulado')),
  estado           TEXT NOT NULL CHECK (estado IN ('enviando', 'enviado')),
  asunto           TEXT,
  creado_en        TEXT NOT NULL,
  enviado_en       TEXT
);
-- La serie es de la persona: cada número sale una vez por lead. La entrega es del pedido: una por
-- captura (quien se dio de baja y vuelve a pedir su plan recibe el correo con su enlace).
CREATE UNIQUE INDEX recurso_correos_serie ON recurso_correos (lead_id, recurso_id, numero, modo) WHERE numero <> 0;
CREATE UNIQUE INDEX recurso_correos_entrega ON recurso_correos (captura_id, recurso_id, modo) WHERE numero = 0;
CREATE INDEX recurso_correos_direccion ON recurso_correos (identificador_id, creado_en);

-- ── 8. El aviso «ya pediste tu plan». No guarda ningún dato nuevo de la persona.
-- La tabla de intentos de reenvío ya existe (0036): se le suma qué cuenta cada fila.
--   'reenvio'  : un correo con enlace que salió a una dirección. `huella` = sha256 del correo (como hoy).
--   'consulta' : un aviso que se mostró a un visitante. `huella` = la del visitante de ese día (como la de reservas).
ALTER TABLE recurso_reenvios ADD COLUMN tipo TEXT NOT NULL DEFAULT 'reenvio' CHECK (tipo IN ('reenvio', 'consulta'));
-- Tope del día para toda la web, con el mismo mecanismo de `eventos` y `registros`.
ALTER TABLE rastreo_dia ADD COLUMN avisos INTEGER NOT NULL DEFAULT 0;
