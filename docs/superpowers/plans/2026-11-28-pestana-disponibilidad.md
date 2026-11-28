# Pestaña «Disponibilidad» del panel · plan de construcción

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el equipo cambie desde el panel la semana tipo, los cambios de un día, el consultorio y los topes, y que la web los aplique al instante, sin código ni publicación.

**Architecture:**
- La configuración pasa de constantes del código a tres tablas de D1 con vigencia y anulación: `disp_semana`, `disp_ajustes` y `disp_dia`.
- Un módulo puro (`resolverDia`) arma la configuración de cada fecha. `horasLibres` deja de leer constantes y recibe esa configuración como `dia`.
- `contexto()` carga la configuración junto con los eventos y las reservas. Así la usan sin cambios extra la web, los links, «Editar cita», el robot y la revisión de salud.
- La pestaña del panel lee un resumen del mes (`quedan`, agendado, citas fuera) y guarda los cambios en lotes que se pueden deshacer.
- Los cambios de un día se copian a Google Calendar como eventos de aviso marcados, que el motor ignora.

**Tech Stack:**
- Astro 4 y Cloudflare Pages Functions;
- D1 (SQLite) y, en las pruebas, el D1 falso sobre `node:sqlite` de `server/reservas/d1-prueba.mjs`;
- `node --test` (`npm test`), la API de Google Calendar y JavaScript sin framework en el panel.

**Spec:** `docs/superpowers/specs/2026-11-27-pestana-disponibilidad-design.md` (aprobado por Alejandro el 28-nov-2026).

**Maqueta:** `/Users/alejandroloayza/ailab/02-comercial/agenda-pago-web/disponibilidad-panel/maqueta-v6.html`, fuera del repo porque trae horas reales. Su CSS (las clases `.m`, `.mc*`, `.dp-*`, `.dz-*`, `.caja-*`, `.ley`, `.sw*` y `.cs*`) es la referencia visual. Se porta a `src/styles/panel.css`.

## Global Constraints

- **El repo es público.**
  - Sin secretos.
  - En las pruebas y en el ejemplo, ningún nombre real de paciente: se usa «Paciente de ejemplo».
- **Pruebas y compilación:** `npm test` y `npm run build` quedan en verde al cerrar cada tarea.
- **Publicar:**
  - Un push a `reservas-pago` publica la versión de prueba: se le pide permiso a Alejandro antes de cada push.
  - A `main` solo con el OK de Alejandro o de Joaquín.
  - La migración de D1 se aplica en producción **antes** del merge a `main` (`DESARROLLO.md`, paso 3). Con la falla cerrada, código nuevo sin tablas deja a la web sin horas.
- **`horasLibres` sigue siendo puro:** sin red ni base.
- **Ninguna constante de código** para lo que la pestaña cubre: ventanas, aperturas, horario del consultorio, almuerzo, topes ni fechas sin tope. Los valores de antes quedan solo en el módulo de pruebas `config-prueba.mjs` y en la siembra SQL.
- **Minutos desde la medianoche de Lima** en todos los tramos: `[[desdeMin, hastaMin], …]`. Fechas `AAAA-MM-DD` de Lima. Día de la semana con 0 = domingo, como `diaSemana()`.
- **Modalidades en D1:** `'ambas' | 'video' | 'presencial'`. En D1, `'presencial'` significa **solo presencial**.

  La `modalidad: 'presencial'` de `nutricionistas.js` hoy también se ofrece por video. Por eso se siembra como `'ambas'`; es el caso de Paola los viernes.

  En el código actual, `null` pasa a `'ambas'` y `'video'` pasa a `'video'`.
- **Marca de los eventos de aviso:** `extendedProperties.private.origen = 'panel-disponibilidad'`. El motor los ignora siempre.
- **Palabras clave de día completo:** mientras el ajuste `palabras_clave` sea `true` se leen como hoy. En `false` se ignoran. Los eventos con hora siguen como hoy en los dos casos.
- **Las citas nunca se mueven ni se cancelan solas.** No hay avisos automáticos a pacientes ni a nutris.
- **Eventos de Google:** el panel no borra eventos que no creó. Solo la tarea de migración borra los eventos convertidos, después del OK de Alejandro a la lista.
- **Pantalla:**
  - colores de `panel.css`;
  - letra de 12 px o más;
  - controles de 40 px o más y botón principal de 44 px;
  - decimales con coma («1,5»);
  - horas en listas de 30 en 30 minutos, nunca `<input type="time">`;
  - un color por nutri solo en el punto: Nico `#2F6FB0`, Paola `#B0487A`, Jussara `#3F8F5A` y Paolo `#C9822B`.
- **Textos exactos del spec:**
  - «Al guardar, el sáb 5 la web ofrecerá a Paola solo por video, de 10:00 a 16:00.»
  - «Al guardar, desde el vie 11-dic la web ofrecerá a Nico los viernes de 11:00 a 18:00, solo por video.»
  - «Los viernes de Nico ya tienen un cambio desde el vie 11-dic. Este vale del 7 al 10-dic; desde el 11 manda el otro.»
  - «El consultorio abre a las 9:00: ese día abrirá antes para Paola.»
  - «Alguien acaba de cambiar este día. Vuelve a abrirlo.»
  - «Guardado. Ya está en la web.»
  - «Aviso en el calendario pendiente.»

## Review Focus

1. **Producción sin tablas o sin siembra.** La web debe responder 503 con el aviso de `salud-agenda`, nunca vender con valores por defecto. `cargarConfig` lanza «configuración de disponibilidad vacía» si no hay ajustes (prueba en la Tarea 3), y la puesta en marcha aplica la migración antes del merge (Tarea 15).
2. **Deshacer un lote que otro lote posterior ya reemplazó.** Debe responder 409 «Este cambio ya fue reemplazado por otro. Deshaz primero el más reciente.» y no revivir el cambio viejo (prueba en la Tarea 7).
3. **Tramos con medias horas** (Desde 10:30). Para una cita de 30 minutos la web ofrece 10:30 y no 10:00. Para una de 60, la primera es 10:30 (prueba en la Tarea 4).
4. **Una cita que se confirma entre «simular» y «guardar».** «Guardar» recalcula las citas fuera al momento y devuelve la lista nueva, no la de la vista previa (prueba en la Tarea 8).
5. **Bordes de «vale desde».** Un cambio «desde el vie 11-dic» aplica el 11-dic en Lima y no el 10. Una fecha en UTC no lo corre un día (prueba en la Tarea 2).

---

### Task 0: Rama al día y foto de referencia del motor

`SIN_TOPE_FECHAS` solo está en `main`. La foto de referencia guarda lo que la web vende hoy, para comprobar que después del cambio vende exactamente lo mismo.

**Files:**
- Create: `server/reservas/fixtures/horas-antes.json`
- Create: `server/reservas/foto-horas.test.mjs`
- Create: `scripts/foto-horas.mjs`

**Interfaces:**
- Produces: `escenarioFoto()` en `scripts/foto-horas.mjs`, que devuelve `{ ahora, eventos, reservas, fechas }`. Con eso, la Tarea 4 vuelve a calcular la foto con la configuración nueva.

- [ ] **Step 1:** `git fetch origin && git merge origin/main` en `reservas-pago`. Resolver los conflictos manteniendo los dos lados. Correr `npm test`: en verde.
- [ ] **Step 2: escenario fijo en `escenarioFoto()`.**
  - `ahora = 2026-11-30T12:00:00Z`;
  - 42 fechas desde el 2026-11-30;
  - eventos:
    - de día completo: «Nico solo virtual» el 2026-12-03 y «feriado» el 2026-12-25;
    - con hora: «bloqueo» 2026-12-08 9:30–20:00 sin nombre; «Pago Dev Coach» 2026-12-10 10:00–11:00 sin nombre; «Jussara médico» 2026-12-15 10:00–12:00;
  - reservas confirmadas: Paola sáb 5 a las 17:00 presencial de 60; Nico sáb 5 a las 9:00 de 60; Jussara mar 1 a las 10:30 de 30.
- [ ] **Step 3:** el script recorre cada fecha, cada modalidad (`presencial` y `video`), cada filtro (`null` y cada id) y cada duración (60 con paso 60, 30 con paso 30). Llama al `horasLibres` actual con `DESDE_DIAS`, `HASTA_DIAS` y `MARGEN_MIN`, y escribe `fixtures/horas-antes.json` (`{ "<fecha>|<modalidad>|<filtro>|<dur>": [{ hora, nutricionista_id }] }`). Correr `node scripts/foto-horas.mjs`.
- [ ] **Step 4:** prueba `la foto coincide con el motor` en `foto-horas.test.mjs`. Vuelve a calcular con el código actual y hace `deepStrictEqual` contra el JSON. Correr `npm test`: PASS.
- [ ] **Step 5:** commit «chore: main en reservas-pago y foto de referencia del motor».

### Task 1: Migración `0023_disponibilidad.sql` (tablas y siembra)

**Files:**
- Create: `db/d1/0023_disponibilidad.sql`
- Test: `server/reservas/esquema-disponibilidad.test.mjs`

**Interfaces:**
- Produces: las tablas de abajo. Las Tareas 3, 7 y 9 las leen y escriben.

- [ ] **Step 1: prueba de la siembra con `d1DePrueba()`.**
  - `disp_ajustes` activo: `tope_equipo_semana=360`, `tope_equipo_sabado=480`, `tope_nutri_semana=240`, `tope_nutri_sabado=300`, `almuerzo=[780,840]` y `palabras_clave=true`;
  - consultorio: lunes `[[600,1200]]`, miércoles `[[540,1200]]`, sábado `[[540,1140]]`, domingo `[]`;
  - Nico, miércoles: `[[660,1200]]`, `ambas`, `cada_dos_semanas='2026-10-28'`;
  - Paola, viernes: `[[840,1200]]`, **`ambas`**;
  - Paola, lunes: `video`;
  - Paolo, sábado: `cada_dos_semanas='2026-10-17'`;
  - `disp_dia`: el equipo con `sin_tope=1` el `2026-11-28`.

  Correr la prueba: FAIL (no existe la tabla).
- [ ] **Step 2: escribir la migración.** El esquema es una decisión, así que va entero:

```sql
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
```

  **La siembra** son `INSERT` con `lote='siembra-2026-11'`, `creado_por='migracion'`, `vale_desde='2026-01-01'` e ids `'s-…'`. Copia exacta de:
  - `HORARIO_CLINICA` y `HORA_ALMUERZO`;
  - los topes de `constantes.mjs`;
  - el `ventanas` de cada nutri en `src/data/nutricionistas.js` (los días sin ventana no llevan fila);
  - `SIN_TOPE_FECHAS`.

  Las `aperturas` pasadas no se siembran.
- [ ] **Step 3:** correr la prueba: PASS. Correr `npm test`: en verde.
- [ ] **Step 4:** commit «feat(disponibilidad): tablas de D1 y siembra con los valores actuales».

### Task 2: `resolverDia`, la configuración de una fecha (puro)

**Files:**
- Create: `server/reservas/config-disponibilidad.mjs`
- Test: `server/reservas/config-disponibilidad.test.mjs`

**Interfaces:**
- Consumes: filas ya parseadas (JSON decodificado y `0/1` como booleanos), solo las activas.
- Produces:
  - `resolverDia(config: Config, fecha: string) -> Dia`
  - `TOPE_LIBRE = 100000`
  - `Config = { semana: FilaSemana[], ajustes: FilaAjuste[], dias: FilaDia[] }`
  - `Dia = { fecha, cerrado: boolean, clinica: [number, number] | null, almuerzo: [number, number] | null, topeEquipoMin: number, topeNutriMin: number, palabrasClave: boolean, nutris: { [id]: { tramos: [number, number][], modalidad: 'ambas'|'video'|'presencial', cambio: boolean } } }`
  - Una nutri que no viene no aparece en `nutris`. `almuerzo` es `null` si ese día está abierto. `cambio: true` significa que sale de un cambio de un día; entonces abre el consultorio para ella.

- [ ] **Step 1: pruebas** (cada una con su `assert`):
  - `semana tipo: Nico miércoles alterno` — 2026-12-09 lo tiene con `[[660,1200]]`; el 2026-12-02 no.
  - `vale desde gana por fecha, no por orden de guardado` — versión viernes `vale_desde='2026-12-11'` `[[660,1080]]` guardada antes que una del lunes `vale_desde='2026-12-07'`: el 2026-12-10 (jue) no cambia, el 2026-12-11 tiene `[[660,1080]]` y el lunes 2026-12-14 tiene la del lunes.
  - `vale desde aplica ese mismo día` — `vale_desde='2026-12-11'`, `resolverDia(config, '2026-12-11')` la usa y `'2026-12-10'` no.
  - `cambio de un día de la nutri reemplaza sus tramos y marca cambio` — Paola el 2026-12-05 `[[600,960]]`, `video` → `{ tramos: [[600,960]], modalidad: 'video', cambio: true }`.
  - `no viene` — tramos `[]` → la nutri no está en `nutris`.
  - `cerrar el día deja solo los cambios de nutri de ese día` — equipo `cerrado=1` y un cambio de Nico ese día → `cerrado: true`, `nutris` solo con Nico.
  - `sin tope quita los dos topes` → `topeEquipoMin === TOPE_LIBRE && topeNutriMin === TOPE_LIBRE`.
  - `tope del equipo de un día` — `tope_equipo_min=420` el sábado → `420`, y `topeNutriMin` sigue en `300`.
  - `almuerzo abierto` → `almuerzo === null`; sin cambio → `[780,840]`.
  - `domingo` → `clinica === null`.
- [ ] **Step 2:** correr: FAIL.
- [ ] **Step 3:** implementar `resolverDia` con la precedencia del spec: cambio de nutri, cambio del equipo, semana tipo de la nutri y semana del consultorio. Para cada `(alcance, nutri, día)` manda la fila con el `vale_desde` más reciente que sea `<= fecha` (comparación de cadenas `AAAA-MM-DD`). La alternancia usa `Math.abs(diasEntre(ancla, fecha)) % 14 === 0`.
- [ ] **Step 4:** correr: PASS.
- [ ] **Step 5:** commit «feat(disponibilidad): resolverDia».

### Task 3: Cargar la configuración desde D1

**Files:**
- Create: `server/reservas/repo-disponibilidad.mjs`
- Test: `server/reservas/repo-disponibilidad.test.mjs`

**Interfaces:**
- Produces: `cargarConfig(db, { desde: string, hasta: string }) -> Promise<Config>`. Trae todas las filas activas de `disp_semana` y `disp_ajustes`, y las de `disp_dia` con `fecha BETWEEN desde AND hasta`. Decodifica el JSON.

- [ ] **Step 1: pruebas.**
  - `la siembra se carga y resuelve el sábado 5` — `resolverDia(await cargarConfig(db, …), '2026-12-05')` tiene a Nico `[[540,1080]]`, a Paola `[[600,1140]]`, a Jussara `[[540,780]]` y no tiene a Paolo.
  - `ignora filas anuladas`.
  - `sin ajustes lanza` — tras `DELETE FROM disp_ajustes`, rechaza con el mensaje `configuración de disponibilidad vacía`.
- [ ] **Step 2:** correr: FAIL. **Step 3:** implementar. **Step 4:** correr: PASS.
- [ ] **Step 5:** commit «feat(disponibilidad): cargarConfig».

### Task 4: El motor recibe `dia`

**Files:**
- Modify: `server/reservas/disponibilidad.mjs`. Quitar `HORARIO_CLINICA`, `HORA_ALMUERZO`, `topeMinutosDia`, `topeNutriDia` y los imports de topes. `ventanaCubre` usa `dia`.
- Modify: `server/reservas/constantes.mjs` (quitar `TOPE_MINUTOS`, `TOPE_NUTRI_MINUTOS`, `SIN_TOPE_FECHAS` y `TOPE_LIBRE`).
- Create: `server/reservas/config-prueba.mjs` (solo para pruebas).
- Modify: `server/reservas/disponibilidad.test.mjs` (61 llamadas), `server/reservas/foto-horas.test.mjs` y `scripts/foto-horas.mjs`.

**Interfaces:**
- Consumes: `resolverDia` y `Dia` (Tarea 2), `cargarConfig` (Tarea 3) y `escenarioFoto()` (Tarea 0).
- Produces:
  - `horasLibres({ fecha, modalidad, nutricionistas, eventos, reservas, ahora, dia, filtroNutricionista, desdeDias, hastaDias, duracionMin, pasoMin, sinTope, margenMin })`. Sin `dia` lanza `Error('horasLibres: falta dia')`.
  - `ausenciasDelDia(eventos, fecha, nutricionistas, { palabrasClave = true } = {})`.
  - `reservaCabe({ dia, nutricionistas, eventos, reserva }) -> null | 'cambio' | 'bloqueo'`.
  - En `config-prueba.mjs`: `configDesdeLegado({ nutricionistas, horarioClinica?, almuerzo?, topes?, sinTopeFechas? }) -> Config`, con los valores de hoy por defecto, y `diaLegado(fecha, nutricionistas, opciones?) -> Dia`.

- [ ] **Step 1: pruebas nuevas en `disponibilidad.test.mjs`.**
  - `sin dia lanza`.
  - `los eventos del panel no cuentan` — un evento de día completo «Paola no viene (panel)» con `panel: true` no la saca.
  - `palabras clave apagadas` — «Nico solo virtual» de día completo con `palabrasClave: false` no lo saca de presencial.
  - `cambio de un día abre el consultorio` — Paola 2026-12-05 `[[480,960]]` presencial con `cambio: true` → se ofrece 08:00. La misma ventana como semana tipo empieza a las 09:00.
  - `tramo con media hora` — tramo `[[630,960]]`: con 30/30 la primera hora es `10:30`; con 60/60 es `10:30` y no `10:00`.
  - `solo presencial no se ofrece por video`.
  - `reservaCabe` devuelve `'cambio'` para la cita de 17:00 de Paola si su tramo es `[[600,960]]`, y `'bloqueo'` para una cita de Jussara del 9-dic dentro de un «BLOQUEO» sin nombre de 8:00 a 20:00.
- [ ] **Step 2:** correr: FAIL.
- [ ] **Step 3:** implementar.
  - `ventanaCubre` toma los tramos de `dia.nutris[id]` y la modalidad: `'ambas'` sirve para las dos y `'presencial'` solo para presencial.
  - Si es presencial y `cambio` es falso, recorta a `dia.clinica` (sin clínica no hay presencial).
  - El almuerzo sale de `dia.almuerzo`.
  - Los topes salen de `dia.topeEquipoMin` y `dia.topeNutriMin`.
  - `cerrada` es verdadero si `dia.cerrado` y la nutri no tiene cambio, o si una palabra clave de día completo lo dice.
  - Los eventos con `ev.panel` se saltan en `ausenciasDelDia` y en `bloqueadasPorEventos`.
- [ ] **Step 4:** en `disponibilidad.test.mjs`, envolver las 61 llamadas con un ayudante local `hl(a) => horasLibres({ dia: diaLegado(a.fecha, a.nutricionistas, a.legado), ...a })`. Las pruebas que hoy arman nutris con `ventanas` propias pasan esas mismas nutris.
- [ ] **Step 5:** `foto-horas.test.mjs` pasa a calcular con `dia = resolverDia(await cargarConfig(d1DePrueba(), …), fecha)`, es decir, la siembra SQL real, y compara con `horas-antes.json`. **Esta es la prueba de oro del spec.**
- [ ] **Step 6:** correr `npm test`. Va a fallar en los demás que importan las constantes, que arregla la Tarea 5. Esta tarea se cierra junto con la 5: no se commitea en rojo.

### Task 5: Conectar a todos los que calculan horas

**Files:**
- Modify: `server/handlers/reservas.mjs`
  - `contexto` devuelve `{ eventos, reservas, config }`;
  - `libresDelDia` pasa `dia`;
  - en las líneas que hoy pasan `tope: topeMinutosDia(fecha)` (unas 158 y 388), usar `tope: resolverDia(ctx.config, fecha).topeEquipoMin` y `topeNutri: … .topeNutriMin`.
- Modify: `server/handlers/agenda.mjs`, `server/handlers/agenda-robot.mjs`, `server/handlers/equipo-editar.mjs` (`horasPara`) y `server/reservas/confirmar.mjs` (líneas 108 a 120): pasar `dia` y los dos topes.
- Modify: `server/reservas/repo.mjs`. `NUTRI_CON_CUPO({ fecha, nutri, dur, tope, excluir })`, donde `tope` es un parámetro `?N` con `dia.topeNutriMin`. Se borra `TOPE_NUTRI_SQL`. Las sentencias que lo usan suman ese parámetro.
- Modify: `server/agenda/repo.mjs` (`agendarConLink` recibe `a.tope` y `a.topeNutri`; ya no llama a `topeMinutosDia`).
- Tests: los `*.test.mjs` de esos módulos.

**Interfaces:**
- Consumes: `cargarConfig`, `resolverDia` y el `horasLibres` con `dia`.
- Produces: `contexto(deps, desde, dias) -> { eventos, reservas, config }`. Lanza si `cargarConfig` lanza.

- [ ] **Step 1: pruebas.**
  - `reservas.test.mjs: un cambio de un día en D1 cambia /horas` — insertar en `disp_dia` a Paola el 2026-12-05 `[[600,960]]` `video`. `GET /api/reservas/horas?desde=2026-12-05&modalidad=presencial&nutricionista=paola` no trae horas. Con `modalidad=video` trae 10:00, 11:00, 12:00, 14:00 y 15:00.
  - `reservas.test.mjs: sin configuración responde 503` — con `disp_ajustes` vacío, `/horas` da 503 «No pudimos consultar la agenda. Intenta en un momento.»
  - `repo.test.mjs: el tope por nutri de la base usa el de esa fecha` — con `sin_tope=1` ese día, apartar una quinta hora de Nico entra.
  - `salud-agenda.test.mjs: configuración vacía avisa` — `revisarAgenda` marca la agenda caída.
- [ ] **Step 2:** correr: FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** correr `npm test`: todo en verde, foto de oro incluida.
- [ ] **Step 5:** commit «feat(disponibilidad): el motor y los topes en SQL leen la configuración de D1» (incluye la Tarea 4).

### Task 6: Resumen de un día: «quedan», agendado, bloqueos y citas fuera

**Files:**
- Create: `server/reservas/resumen-dia.mjs`
- Test: `server/reservas/resumen-dia.test.mjs`

**Interfaces:**
- Consumes: `horasLibres` (con `sinTope: true`, `filtroNutricionista`, 30/30 y `hastaDias: 400`), `reservaCabe` y `Dia`.
- Produces:
  - `resumenDia({ fecha, dia, nutricionistas, eventos, reservas, ahora }) -> { fecha, pasado: boolean, cerrado, bloqueadoTodoElDia: boolean, bloqueos: [{ titulo, desde, hasta, creador }], quedanMin: number | null, agendadoMin, topeEquipoMin, nutris: [{ id, tramos, modalidad, cambio, agendadoMin }], fuera: [{ reservaId, motivo: 'cambio' | 'bloqueo' }] }`
  - `quedanMin = max(0, min(topeEquipoMin − agendadoMin, Σ min(topeNutriMin − agendadoNutri, libresNutri)))`.
  - Los minutos libres de cada nutri se cuentan con `modalidad: 'presencial'` si es solo presencial y `'video'` en los demás casos.
  - En los días pasados, `quedanMin` es `null`.
  - `bloqueadoTodoElDia` es verdadero cuando un evento con hora sin nombre tapa todo el horario del consultorio.
- Modify: `server/reservas/google.mjs`. La normalización suma `creador: ev.creator?.displayName || ev.creator?.email || null` y `panel: ev.extendedProperties?.private?.origen === 'panel-disponibilidad'`.

- [ ] **Step 1: pruebas** con la siembra y las reservas de diciembre:
  - `sáb 5: quedan 60 de 480 con 420 agendados` (Jussara 150, Nico 180 y Paola 90);
  - `jue 3 sin citas: quedan 360`;
  - `día con «bloqueo» sin nombre 9:30–20:00: bloqueadoTodoElDia y quedan 0`;
  - `9-dic: 3 citas de Jussara fuera con motivo bloqueo`;
  - `día con sin tope: quedan = suma de los libres`;
  - `día pasado: quedanMin null`;
  - `apartadas y pagando no cuentan como fuera`: solo las `confirmada` futuras.
- [ ] **Step 2:** correr: FAIL. **Step 3:** implementar. **Step 4:** correr: PASS.
- [ ] **Step 5:** commit «feat(disponibilidad): resumen del día».

### Task 7: Cambios: validar, frases y guardar en lotes con deshacer

**Files:**
- Create: `server/reservas/cambios-disponibilidad.mjs` (puro)
- Modify: `server/reservas/repo-disponibilidad.mjs` (escritura)
- Tests: `cambios-disponibilidad.test.mjs` y `repo-disponibilidad.test.mjs`

**Interfaces:**
- **Tipos de cambio** (`Cambio`), con una forma por cosa que se puede hacer:
  - `{ tipo: 'dia-nutri', fecha, nutricionistaId, tramos, modalidad }`. Con `tramos: []`, no viene.
  - `{ tipo: 'dia-nutri-quitar', fecha, nutricionistaId }`. Es «Volver a su horario».
  - `{ tipo: 'dia-equipo', fecha, cerrado?, consultorio?, almuerzoAbierto?, topeEquipoMin?, sinTope? }`.
  - `{ tipo: 'semana-nutri', nutricionistaId, dia, valeDesde, tramos, modalidad, cadaDosSemanas }`.
  - `{ tipo: 'semana-consultorio', dia, valeDesde, tramos }`.
  - `{ tipo: 'ajuste', clave, valor, valeDesde }`.
- **Puras:**
  - `validarCambio(c, nutricionistas) -> string | null`.
  - `aplicarCambios(config, cambios) -> Config`, en memoria y para simular.
  - `frasesDe(cambios, config, nutricionistas) -> string[]`.
  - `avisosDe(cambios, config, nutricionistas) -> string[]`: el cambio programado posterior y el consultorio que abre antes.
- **Repositorio:**
  - `guardarCambios(db, { cambios, base, por, ahora }) -> Promise<{ ok: true, lote } | { ok: false, motivo: 'cambiado' }>`;
  - `deshacerLote(db, { lote, por, ahora }) -> Promise<{ ok: true } | { ok: false, motivo: 'reemplazado' | 'no-existe' }>`;
  - `historial(db, { antes?, limite = 50 }) -> Promise<[{ lote, por, en, cambios: Fila[], deshecho: boolean }]>`;
  - `base` es `{ "<fecha>|<alcance>|<nutri>": idActivo | null }`, uno por cada día que toca el lote.

- [ ] **Step 1: pruebas puras.**
  - `frase de un día de Paola` → exactamente «Al guardar, el sáb 5 la web ofrecerá a Paola solo por video, de 10:00 a 16:00.»
  - `frase de semana de Nico` → «Al guardar, desde el vie 11-dic la web ofrecerá a Nico los viernes de 11:00 a 18:00, solo por video.»
  - `aviso de cambio programado` → «Los viernes de Nico ya tienen un cambio desde el vie 11-dic. Este vale del 7 al 10-dic; desde el 11 manda el otro.»
  - `aviso de consultorio` → «El consultorio abre a las 9:00: ese día abrirá antes para Paola.»
  - `valida tramos` — `[[960,600]]` y tramos que se pisan dan error; un tramo fuera de 0–1440 o que no cae en múltiplos de 30 da error.
- [ ] **Step 2: pruebas del repositorio.**
  - `guardar un día anula el anterior del mismo día y nutri` y pone `anulado_lote`.
  - `cerrar el día anula los cambios de nutri de ese día en el mismo lote`.
  - `base distinta → cambiado`: el segundo guardado con la `base` vieja devuelve `{ ok: false, motivo: 'cambiado' }` y no escribe nada.
  - `deshacer revive lo anulado`.
  - `deshacer un lote reemplazado → reemplazado`: lote A, después lote B sobre el mismo día, deshacer A → `{ ok: false, motivo: 'reemplazado' }` y A no revive.
  - `del sáb 5 al…` — un lote con 3 fechas; deshacer quita las 3.
  - `historial ordenado del más nuevo al más viejo`.
- [ ] **Step 3:** correr: FAIL.
- [ ] **Step 4:** implementar. La escritura va en un solo `db.batch`. La comprobación de `base` va dentro de la misma sentencia (`INSERT … SELECT … WHERE (SELECT id …) IS ?`). Si una sentencia no escribe, se lanza un error para hacer ROLLBACK y se devuelve `cambiado`.
- [ ] **Step 5:** correr: PASS.
- [ ] **Step 6:** commit «feat(disponibilidad): cambios en lotes con deshacer e historial».

### Task 8: API del panel

**Files:**
- Create: `server/handlers/equipo-disponibilidad.mjs`
- Create: `functions/api/equipo/disponibilidad.js`, `functions/api/equipo/disponibilidad-simular.js`, `functions/api/equipo/disponibilidad-guardar.js`, `functions/api/equipo/disponibilidad-deshacer.js` y `functions/api/equipo/disponibilidad-historial.js`. Siguen el patrón de `functions/api/equipo/editar.js`.
- Test: `server/handlers/equipo-disponibilidad.test.mjs`

**Interfaces:**
- Consumes: `deps.acceso(request)` (`{ ok, email, admin }`), `contexto`, `resolverDia`, `resumenDia` y las funciones de la Tarea 7.
- Produces:
  - `GET /api/equipo/disponibilidad?mes=AAAA-MM` → `{ ok, mes, desde, hasta, dias: [resumenDia & { seVendeDesde: string | null }], nutricionistas: [{ id, nombre, color }], semana: { consultorio, ajustes, porNutri }, ultimoCambio: { por, en } | null }`. El rango va del lunes de la semana del día 1 al domingo de la semana del último día. `seVendeDesde` es la fecha en que el día entra en `HASTA_DIAS`, si está más lejos.
  - `POST /api/equipo/disponibilidad/simular` `{ cambios }` → `{ ok, frases, avisos, fuera: [{ reservaId, inicio, hora, modalidad, paciente, nutricionista, whatsapp, pasarAVideo }] }`.
  - `POST /api/equipo/disponibilidad/guardar` `{ cambios, base }` → `{ ok, lote, fuera }`, o 409 con `{ ok: false, error: 'Alguien acaba de cambiar este día. Vuelve a abrirlo.' }`.
  - `POST /api/equipo/disponibilidad/deshacer` `{ lote }` → `{ ok }`, o 409 con el mensaje de «reemplazado».
  - `GET /api/equipo/disponibilidad/historial?antes=` → `{ ok, cambios: [{ lote, por, en, frase, deshecho }] }`.
  - Los cambios de la Tarea 7 llevan el `nutricionistas.color` que se suma en `src/data/nutricionistas.js`.

- [ ] **Step 1: pruebas.**
  - `401 sin acceso` en las cinco rutas.
  - `400 con un cambio inválido`, con el texto de `validarCambio`.
  - `GET mes de diciembre`: 35 días del 2026-11-30 al 2027-01-03; el sáb 5 trae `quedanMin: 60`.
  - `simular` el cambio de Paola: frases exactas y una cita fuera, la de 17:00 «Paciente de ejemplo», con `pasarAVideo: true`.
  - `guardar recalcula fuera`: entre simular y guardar se confirma otra cita de Paola a las 18:00 presencial; `guardar` devuelve 2 citas fuera.
  - `409 con base vieja`.
  - `deshacer`.
  - `historial` con `por` igual al correo del acceso.
- [ ] **Step 2:** correr: FAIL. **Step 3:** implementar. **Step 4:** correr: PASS.
- [ ] **Step 5:** commit «feat(disponibilidad): API del panel».

### Task 9: Avisos en Google Calendar

**Files:**
- Modify: `server/reservas/google.mjs`. Suma `crearAviso({ fecha, titulo, cambioId }) -> Promise<{ id }>`: evento de día entero, `transparency: 'transparent'`, `extendedProperties.private = { origen: 'panel-disponibilidad', ajl_disp_id: cambioId }` y `sendUpdates=none`. También `actualizarAviso(eventId, { titulo })`. Se reutiliza `eliminarEvento`.
- Create: `server/reservas/avisos-disponibilidad.mjs`
- Modify: `server/handlers/equipo-disponibilidad.mjs`. Tras guardar y deshacer, `deps.esperar(sincronizarAvisos(deps))`. Si `makeEquipoDeps` no trae `esperar`, se suma como en las deps de reservas (`ctx.waitUntil`). y `handleSincronizarCalendario` en `server/handlers/reservas.mjs` (llama a `sincronizarAvisos` después de `sincronizarCalendario`).
- Test: `server/reservas/avisos-disponibilidad.test.mjs`

**Interfaces:**
- Produces:
  - `tituloAviso(fila, nutricionistas) -> string | null`. Devuelve `null` para un cambio del equipo que solo toca el tope o el almuerzo.
  - `sincronizarAvisos(deps) -> Promise<{ creados, actualizados, borrados, fallidos }>`.
  - Guardar pone `google_pendiente = 1` en las filas creadas y en las anuladas que tenían evento.

- [ ] **Step 1: pruebas.**
  - `títulos`: «Paola · solo video 10–16 (panel)», «Nico no viene (panel)», «Jussara · 9–11 y 14–17 (panel)», «Cerrado (panel)», y `null` para un cambio solo de tope.
  - `crea, guarda el id y baja pendiente`.
  - `anulada con evento → lo borra`.
  - `Google falla → queda pendiente y cuenta en fallidos`: se usa un `fetchImpl` falso con 500.
  - `el motor ignora el aviso`: un evento normalizado con la marca no saca a nadie, aunque el título diga «cerrado».
- [ ] **Step 2:** correr: FAIL. **Step 3:** implementar. **Step 4:** correr: PASS.
- [ ] **Step 5:** commit «feat(disponibilidad): avisos en Google Calendar».

### Task 10: Datos de la vista (puro)

**Files:**
- Create: `server/reservas/vista-disponibilidad.mjs`, para que lo pruebe `npm test`; lo importa el script del panel.
- Test: `server/reservas/vista-disponibilidad.test.mjs`

**Interfaces:**
- Produces:
  - `horasTexto(min) -> string`: 90 → «1,5», 60 → «1», 0 → «0».
  - `celdaMes(resumen, { ocultas: string[] }) -> { clase: '' | 'aviso' | 'lleno-dia' | 'bq', cabecera: string, pie: string, lineas: [{ id, nombre, tramos: string, video: boolean, cambio: boolean, horas: string }], rojo: string | null, nota: string | null }`.
  - `semanaTexto(porNutri) -> string`, por ejemplo «Lun, mar y jue 11–20 · vie 11–20 solo video · mié 11–20 y sáb 9–18, cada dos semanas».

- [ ] **Step 1: pruebas** con los valores de la maqueta:
  - con `quedanMin: 60` → `clase: 'aviso'`, `cabecera: 'quedan 1 h'`;
  - `quedanMin: 0` sin bloqueo → «lleno»;
  - `bloqueadoTodoElDia` → `clase: 'bq'`, `nota: 'Google Calendar · 9:30–20:00 · Romi'`;
  - el 9-dic → `rojo: '3 citas de Jussara dentro del bloqueo'`;
  - con citas fuera por cambio → `rojo: '1 por reprogramar'`;
  - pie «7 de 8 h agendadas»;
  - con nutris ocultas, el pie suma « · incluye a las ocultas»;
  - `semanaTexto` de la siembra de Nico da exactamente el texto de arriba.
- [ ] **Step 2:** correr: FAIL. **Step 3:** implementar. **Step 4:** correr: PASS.
- [ ] **Step 5:** commit «feat(disponibilidad): datos de la vista del mes».

### Task 11: Panel · pestañas, mes, leyenda y «Todas las semanas» (lectura)

**Files:**
- Modify: `src/pages/panel/index.astro`. Agrega una tira de pestañas con dos botones `role="tab"`: «Citas y links» (todo lo de hoy) y «Disponibilidad» (`<section id="disp">`). La pestaña se recuerda en `location.hash` (`#disponibilidad`).
- Create: `src/scripts/panel-disponibilidad.js`. Se importa desde `src/scripts/panel.js`.
- Modify: `src/styles/panel.css`. Se porta el CSS de la maqueta bajo `.dp-`.

**Interfaces:**
- Consumes: `GET /api/equipo/disponibilidad`, y `celdaMes`, `semanaTexto` y `horasTexto` (Tarea 10).
- Produces: `abrirDia(fecha)`, que usa la Tarea 12.

- [ ] **Step 1:** construir la vista como en la maqueta v6:
  - casillas por nutri, «Hoy», flechas de mes y el título del mes;
  - la grilla de 7 columnas con el domingo de 64 px y filas de 150 px como mínimo;
  - cada celda es un `<button>` que llama a `abrirDia`;
  - la leyenda de 8 líneas;
  - la tarjeta «Todas las semanas», con botones que abren la Tarea 13;
  - «Historial de cambios» plegable, que carga la API al abrirse;
  - el selector de vista muestra solo «Mes»;
  - bajo 900 px, la grilla pasa a una lista de días, una tarjeta por día con los mismos datos de la celda. El diseño fino queda a criterio de quien construye.
- [ ] **Step 2:** correr `npm run build`: sin errores.
- [ ] **Step 3: revisión visual.**
  - `npx wrangler pages dev` contra la D1 local migrada, o la versión de prueba después del push con permiso;
  - captura a 1440 px comparada con `captura-v6-1440.png`;
  - ningún texto menor a 12 px: en la consola, ningún elemento con texto propio dentro de `#disp` tiene `getComputedStyle(el).fontSize` menor a 12.
- [ ] **Step 4:** commit «feat(panel): pestaña Disponibilidad, vista del mes».

### Task 12: Panel · cajón del día

**Files:**
- Modify: `src/scripts/panel-disponibilidad.js`
- Modify: `src/scripts/panel-reservas.js`. Exporta `abrirEditarPorId(id)`: busca la fila y, si no está cargada, la pide.

**Interfaces:**
- Consumes: `simular`, `guardar` y `deshacer` (Tarea 8), `abrirEditarPorId` y `POST /api/equipo/editar` (para «Pasar a video», con la misma hora y nutri y `modalidad: 'video'`).

- [ ] **Step 1:** construir el cajón como en la maqueta:
  - encabezado con «quedan» y agendadas;
  - «El consultorio ese día», con «cambiar» y «abrir ese día»;
  - el aviso ámbar cuando el tope del equipo es lo que frena;
  - «Cada nutri ese día», plegadas, y el editor de una nutri:
    - Viene / No viene;
    - Desde y Hasta en `<select>` de 30 en 30;
    - «+ otro tramo ese día»;
    - modalidad;
    - «¿Para cuándo?». «Solo el sáb 5» guarda un `dia-nutri`. «Del sáb 5 al…» guarda un `dia-nutri` por fecha. «Todos los sábados» guarda un `semana-nutri` con `valeDesde` en esa fecha y el `cadaDosSemanas` vigente; para quien alterna, el botón dice «Sus sábados desde el sáb 5»;
    - «Volver a su horario de los sábados»;
  - «+ Agregar a una nutri que ese día no viene».
- [ ] **Step 2: comportamiento al editar.**
  - Cada cambio del borrador llama a `simular` (con una espera de 300 ms) y pinta las frases en la caja dorada con `aria-live`.
  - Las citas fuera van en la caja roja, con «Abrir cita», «WhatsApp» (`https://wa.me/<número>`) y «Pasar a video» (solo si `pasarAVideo`).
  - El pie fijo dice «Guardar» o «Guardar y dejar N citas por reprogramar», con «Descartar».
- [ ] **Step 3: cerrar el día y días bloqueados.**
  - «Cerrar el sáb 5…» abre la confirmación dentro del cajón (estado C). Lista las citas y los cambios de nutri que se anulan.
  - Un día cerrado desde el panel muestra «Abrir solo para una nutri…», que agrega una nutri con un `dia-nutri` (manda sobre el cierre).
  - Un día bloqueado desde Google muestra el estado B, solo lectura.
- [ ] **Step 4: después de guardar.**
  - Franja «Guardado. Ya está en la web.» con «Deshacer».
  - «Último cambio: <nombre>, hace N min».
  - Si quedó algún aviso sin escribir en Google, «Aviso en el calendario pendiente.»
  - Ante un 409, el mensaje exacto y el cajón se recarga.
- [ ] **Step 5:** correr `npm run build`. Revisar en el navegador el recorrido del Éxito 1 del spec, de punta a punta, contra la D1 de prueba local.
- [ ] **Step 6:** commit «feat(panel): cajón del día con vista previa, citas fuera y deshacer».

### Task 13: Panel · semana tipo, consultorio y topes

**Files:**
- Modify: `src/scripts/panel-disponibilidad.js`

- [ ] **Step 1: «editar horario» abre el estado A.**
  - una fila por día, con tramos, «+ otro tramo», modalidad y «Se repite» (cada semana, o cada dos semanas desde una fecha, con las próximas dos fechas);
  - «Vale desde»;
  - vista previa con `simular` y sus avisos;
  - Guardar y Descartar.

  Solo se envían los días que cambiaron, como `semana-nutri`.
- [ ] **Step 2: «Editar» del consultorio.**
  - horario por día (`semana-consultorio`);
  - almuerzo (`ajuste` `almuerzo`);
  - los cuatro topes (`ajuste`), con «Vale desde» y la misma vista previa.
- [ ] **Step 3:** correr `npm run build`. Revisar en el navegador el Éxito 2 del spec: el viernes de Nico 11–18 desde el 11-dic. `/api/reservas/horas` cambia desde el 11 y no antes.
- [ ] **Step 4:** commit «feat(panel): semana tipo, consultorio y topes».

### Task 14: Migración de los eventos de Google

**Files:**
- Create: `server/reservas/migrar-disponibilidad.mjs`
- Create: `functions/api/equipo/disponibilidad-migrar.js`
- Modify: `server/handlers/equipo-disponibilidad.mjs`
- Test: `server/reservas/migrar-disponibilidad.test.mjs`

**Interfaces:**
- Produces:
  - `candidatosMigracion({ eventos, config, nutricionistas, desde, hasta }) -> [{ eventoId, titulo, fecha, cambios: Cambio[], accion: 'convertir' | 'sin-efecto' }]`.
  - `POST /api/equipo/disponibilidad/migrar` `{ aplicar: boolean }`, solo para `acceso.admin`. Mira de hoy a 120 días.
  - Con `aplicar: true`:
    - guarda los cambios en un lote `migracion-<fecha>`;
    - pone el ajuste `palabras_clave=false` con `vale_desde` de hoy;
    - borra los eventos convertidos con `eliminarEvento`;
    - deja `google_pendiente=1` para que se creen sus avisos.

- [ ] **Step 1: pruebas.**
  - «Nico solo virtual» de día completo el 2026-12-03 → `dia-nutri` de Nico con sus tramos semanales (`[[660,1200]]`) y `video`.
  - «solo virtual» sin nombre → un `dia-nutri` por cada nutri que viene ese día.
  - «Paola no viene» → `tramos: []`.
  - «feriado» y «cerrado» → `dia-equipo` con `cerrado`.
  - «bloqueo» sin nombre de 9:30 a 20:00 el 2026-12-08 → `dia-equipo` con `cerrado`, porque tapa todo el consultorio.
  - «Pago Dev Coach» de 10 a 11 → no se migra.
  - «Nico viene» → `sin-efecto`, como hoy.
  - Con `aplicar: false` no escribe nada. Con `true` escribe, borra los eventos y apaga las palabras clave.
  - Sin `admin` → 403.
- [ ] **Step 2:** correr: FAIL. **Step 3:** implementar. **Step 4:** correr: PASS.
- [ ] **Step 5:** commit «feat(disponibilidad): migración de los eventos de Google».

### Task 15: Limpieza, documentación y puesta en marcha

**Files:**
- Modify: `src/data/nutricionistas.js`. Quitar `ventanas`, `aperturas` y los comentarios que los describen. Sumar `color`.
- Modify: `scripts/foto-horas.mjs`. Ya no se usa para generar la foto; queda como registro con un comentario.
- Modify: `CHANGELOG.md` («Pendiente de publicar»), `DESARROLLO.md` (cómo cambia ahora la agenda) y el spec (estado).

- [ ] **Step 1:** `grep -rn "ventanas\|aperturas\|HORARIO_CLINICA\|HORA_ALMUERZO\|TOPE_MINUTOS\|TOPE_NUTRI_MINUTOS\|SIN_TOPE_FECHAS" server src functions` solo encuentra `config-prueba.mjs` y sus pruebas.
- [ ] **Step 2:** `npm test` y `npm run build` en verde. Commit «chore(disponibilidad): fuera las constantes de agenda y documentación».
- [ ] **Step 3: prueba en `reservas-pago`.**
  - Pedir permiso a Alejandro y hacer push.
  - `npx wrangler d1 migrations apply ajl-reservas-preview --remote --env preview`.
  - `npm run smoke -- https://reservas-pago.ajl-landing.pages.dev`.
- [ ] **Step 4:** Romi e Irene prueban en la versión de prueba los dos casos de éxito del spec y «Deshacer».
- [ ] **Step 5:** en producción, con el OK de Alejandro o de Joaquín:
  1. `npx wrangler d1 migrations apply ajl-reservas --remote`, **antes** del merge.
  2. Merge a `main` y push.
  3. Esperar a que `wrangler pages deployment list` lo muestre activo.
  4. `npm run smoke -- https://www.ajlnutricion.com`.
- [ ] **Step 6:** en producción, `POST /api/equipo/disponibilidad/migrar` con `{ aplicar: false }`. Mostrarle la lista a Alejandro. Solo con su OK, repetir con `{ aplicar: true }`. Comprobar en `/api/reservas/horas` el jueves 17-dic de Nico: video sí, presencial no.
