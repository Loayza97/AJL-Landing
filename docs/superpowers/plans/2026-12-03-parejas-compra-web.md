# Plan Parejas pagable en la web: plan de construcción

> **Para agentes:** SUB-SKILL OBLIGATORIA: usar superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans para construir este plan tarea por tarea. Los pasos usan casillas (`- [ ]`).

**Meta:** que una persona compre el Plan Parejas en `/reservar/` (opción, forma de pago, bloque de hora, datos de los dos y un solo pago) y que después las dos personas se agenden, cobren y cancelen como pacientes separados.

**Arquitectura:** una compra de pareja son dos filas de `reservas` enlazadas por `pareja_id` (el id de la reserva 1, en las dos) y `pareja_orden` (1 o 2). Cada fila guarda su mitad del monto y su propio cliente. El cobro mensual es una sola suscripción con `personas = 2`. Cuando sale una persona se crea una fila hija cancelada con su penalidad, y la madre baja a valores por persona (y Mercado Pago, a la mitad). Los bloques salen del motor de horas de siempre: se pide el doble de duración en pasos de 30 min y se dejan solo las horas en punto.

**Stack:** Astro 4, Cloudflare Pages Functions, D1 (SQLite), Mercado Pago (Checkout Pro y preapproval), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-02-parejas-compra-web-design.md` (aprobada el 03-dic-2026). Quien construye lee las dos.

## Restricciones globales

- El repo es público: ningún secreto, token ni dato de pacientes va en archivos, pruebas o commits. Los tokens de Mercado Pago se pasan por variable de entorno o se pegan en la terminal.
- Se trabaja en `/Users/alejandroloayza/AJL-Landing-wsp`, rama `feat/parejas-pagable`. Push a `reservas-pago` solo con permiso. Push a `main` solo con el visto bueno de Alejandro o Joaquín, y ese visto bueno vale para ese cambio y nada más.
- Los precios salen solo de `planParejas` en `src/data/plans.js`. El servidor cotiza y nunca toma un monto del navegador.
- Productos:
  - `pareja_acompanamiento`: 3 meses, 5 sesiones por persona, S/1.650 o S/550 × 3.
  - `pareja_constancia`: 3 meses, 7 sesiones, S/1.950 o S/650 × 3.
  - `pareja_mes`: 1 mes, 3 sesiones, S/840, solo pago completo.
  - Nombres internos: «Pareja Acompañamiento», «Pareja Constancia», «Pareja 1 mes».
- La referencia de la penalidad es el mes suelto: S/420 por persona (S/840 la pareja). La oferta de Black Friday no aplica a parejas.
- Bloques:
  - 2 h para citas de 60 min y 1 h para las de 30 min.
  - Empiezan siempre en hora en punto.
  - Misma nutricionista, mismo día y misma modalidad.
  - Se apartan y se confirman enteros.
  - Cuentan completos en los topes y como una sola retención en el límite antiabuso.
- La venta mensual respeta `SUSCRIPCIONES_ABIERTAS`, igual que las individuales.
- La compra individual no cambia: `npm test` entero en verde antes de cada commit.
- Nunca elegir horas en el sitio real, porque crea retenciones reales.
  - Las pantallas se prueban en local con `npx astro preview --port 4377`.
  - Las respuestas de `/api/*` se simulan con `page.route` de Playwright (`/Users/alejandroloayza/ailab/04-automatizaciones/skool-extraction/node_modules/playwright`, `chromium.launch({ channel: 'chrome' })`).
  - Se bloquean la analítica y `/api/(ab|conversion)`.
  - Las capturas van al scratchpad, nunca al repo.
- Textos en español, con ortografía completa y el tuteo del resto de la web.
- `npm test` corre solo `server/**/*.test.mjs`: toda prueba nueva vive bajo `server/`, aunque pruebe código de `src/`.
- Mensajes de commit en español (`feat(parejas): …`), cada uno con las líneas de atribución de la sesión.

## Modelo de datos

Migración `db/d1/0025_parejas.sql`:

```sql
ALTER TABLE reservas ADD COLUMN pareja_id TEXT;        -- id de la reserva 1, en las dos filas
ALTER TABLE reservas ADD COLUMN pareja_orden INTEGER;  -- 1 o 2
CREATE INDEX reservas_pareja ON reservas (pareja_id) WHERE pareja_id IS NOT NULL;
ALTER TABLE suscripciones ADD COLUMN personas INTEGER NOT NULL DEFAULT 1;
ALTER TABLE suscripciones ADD COLUMN pareja_de TEXT REFERENCES suscripciones(id); -- fila hija: la persona que salió
ALTER TABLE suscripciones ADD COLUMN traspaso_estado TEXT CHECK (traspaso_estado IN ('pendiente', 'hecho', 'vencido'));
ALTER TABLE suscripciones ADD COLUMN traspaso_limite TEXT;
ALTER TABLE links_agenda ADD COLUMN pareja_grupo TEXT;
ALTER TABLE links_agenda ADD COLUMN cliente_id TEXT REFERENCES clientes(id);
```

- **Monto por reserva:** las dos reservas de una pareja guardan **la mitad** en `monto_centimos`. El pago (o la cuota) es la suma.
- **A qué reserva apuntan los pagos:** `pagos.reserva_id`, `suscripciones.reserva_id` y el `external_reference` de Mercado Pago apuntan siempre a la reserva 1.
- **Fila hija de `suscripciones`:** la madre es la fila de `pareja_de`.
  - Nace `cancelada` y con `reserva_id` de quien sale.
  - Lleva los datos de quien paga en `dni`, `email` y `whatsapp`, valores por persona y su propio `token`, para pagar la penalidad con el flujo `pen-<id>` de hoy.
  - `deudaPorDni` la ve sin cambios.
- **Clave de «Por agendar» por persona:** `s:<id>:<orden>`. Las individuales siguen con `s:<id>`.

## Decisiones de quien construye (para que Alejandro las revise)

1. **Quién paga:** se elige entre «Paciente 1», «Paciente 2» u «Otra persona». La spec pone a P1 por defecto, salvo otra persona; así, si paga P2, no escribe sus datos dos veces.
2. **Cuándo vale la salida de una persona:** desde que se confirma. El cobro baja enseguida y la penalidad se paga en ese momento o queda pendiente. En los individuales, «pagar y cancelar» cancela recién al aprobarse el pago.
3. **Cómo se cierra el traspaso:**
   - El equipo lo cierra desde el panel con «Traspaso hecho», cuando la persona ya autorizó su membresía nueva.
   - El límite es 24 h antes del siguiente cobro. Si llega sin eso, el cron de cada 15 min cancela la original.
4. **Respaldo si Mercado Pago no deja bajar el monto:** es un interruptor, no un rehacer.
   - Con `MP_CAMBIO_MONTO` distinto de `"1"`, toda salida de una persona va por el camino del traspaso, sin tocar el monto.
   - Empieza en `"0"`; la tarea 15 lo prende si la prueba sale bien.
5. **Botón de la portada:** «Quiero el Plan Parejas» sigue yendo a WhatsApp hasta que Alejandro diga si pasa a `/reservar/?plan=parejas`.
6. **Texto de las condiciones:** el de la tarea 14 es un borrador; Alejandro lo aprueba antes de publicar.

## Review Focus

1. **Doble confirmación:** el webhook y el sondeo de `/reservar/listo/` confirman el mismo pago de pareja al mismo tiempo. Se espera que las dos citas queden confirmadas una sola vez, con un solo juego de correos y eventos. Prueba en la tarea 5.
2. **Bloque a medias:** una cita individual (o un evento del calendario) ocupa solo la segunda hora del bloque. Se espera que el bloque no se ofrezca ni se pueda apartar. Pruebas en las tareas 2 y 3.
3. **Mercado Pago rechaza el cambio de monto:** se espera que nada cambie en la base y que quien paga vea un error y pueda reintentar. Prueba en la tarea 7.
4. **Paga el Paciente 2:**
   - El comprobante, el link de cancelación y la deuda le llegan a P2.
   - Si P2 se retira, se le ofrece el traspaso.
   - Pruebas en las tareas 4 y 8.
5. **Monto distinto:** llega un pago aprobado por otro monto que el total de la pareja (por ejemplo, la mitad). Se espera que no confirme y que avise al equipo como hoy. Prueba en la tarea 5.

---

### Tarea 1: Catálogo de parejas y migración

**Archivos:**
- Crear: `db/d1/0025_parejas.sql` (la del modelo de datos), `server/reservas/pareja.mjs`
- Modificar: `src/data/plans.js` (`planParejas`), `server/reservas/catalogo.mjs` (`cotizar`, `cotizarConOferta`), `server/suscripciones/calculo.mjs` (`condicionesSuscripcion`)
- Pruebas: reescribir `server/reservas/plan-parejas.test.mjs` (hoy afirma que las parejas no se venden). Crear `server/reservas/esquema-parejas.test.mjs`.

**Interfaces:**
- Produce:
  - **Ids en el catálogo:** `planParejas.paquetes[i].id` es `'pareja_acompanamiento'` o `'pareja_constancia'`. `planParejas.mesSuelto.id = 'pareja_mes'` y `mesSuelto.internalName = 'Pareja 1 mes'`.
  - **`server/reservas/pareja.mjs`:**
    - `PRODUCTOS_PAREJA: string[]`
    - `esPareja(producto: string): boolean`
    - `parejaDe(producto): { id, internalName, sesiones, meses, total_centimos, cuota_centimos | null } | null` (cuota de la pareja; `null` en el mes suelto)
    - `inicioSegunda(inicioUtc: string, minutosCadaUno: number): string`
  - **`cotizar(producto, duracion, forma)` para parejas:**
    - Devuelve `{ titulo, monto_centimos /* la pareja */, por_persona_centimos, duracion_meses, peso: 1, requiereDni: true, pareja: true }`.
    - En mensual suma `forma: 'mensual', precio_mes_centimos, precio_3m_centimos: null, cobros`.
    - Títulos: «Plan Parejas · Acompañamiento, 3 meses», «Plan Parejas · Constancia, 3 meses» y «Plan Parejas · 1 mes».
  - **`condicionesSuscripcion(producto, meses, personas = 2)`:** el tercer parámetro solo cuenta en parejas. La cuota y el precio de referencia son los de una persona por `personas` (por persona: cuota 27500 o 32500, y 42000).

- [ ] **Paso 1: pruebas que fallan** (en `plan-parejas.test.mjs`, salvo la del esquema)

```js
test('cotizar parejas: total de la pareja y mitad por persona', () => {
  const c = cotizar('pareja_constancia', 3, 'completo');
  assert.equal(c.monto_centimos, 195000); assert.equal(c.por_persona_centimos, 97500); assert.equal(c.pareja, true);
  assert.equal(cotizar('pareja_acompanamiento', 3, 'completo').monto_centimos, 165000);
  assert.equal(cotizar('pareja_mes', 1, 'completo').monto_centimos, 84000);
  const m = cotizar('pareja_constancia', 3, 'mensual');
  assert.equal(m.monto_centimos, 65000); assert.equal(m.por_persona_centimos, 32500);
  assert.equal(m.precio_mes_centimos, 84000); assert.equal(m.cobros, 3);
  assert.equal(cotizar('pareja_acompanamiento', 3, 'mensual').monto_centimos, 55000);
});
test('combinaciones de pareja que no existen', () => {
  assert.equal(cotizar('pareja_mes', 1, 'mensual'), null);
  assert.equal(cotizar('pareja_constancia', 1, 'completo'), null);
  assert.equal(cotizar('pareja_constancia', 6, 'mensual'), null);
});
test('penalidad por persona y de la pareja', () => {
  const pena = (producto, personas, cobros) => {
    const c = condicionesSuscripcion(producto, 3, personas);
    return penalidadAlCancelar({ cuota_centimos: c.cuota_centimos, precio_mes_centimos: c.precio_mes_centimos,
      precio_3m_centimos: null, cobros_aprobados: cobros, duracion_meses: 3 });
  };
  assert.equal(pena('pareja_acompanamiento', 1, 1), 14500); assert.equal(pena('pareja_acompanamiento', 1, 2), 29000);
  assert.equal(pena('pareja_constancia', 1, 1), 9500); assert.equal(pena('pareja_constancia', 1, 2), 19000);
  assert.equal(pena('pareja_constancia', 2, 1), 19000); assert.equal(pena('pareja_constancia', 1, 3), 0);
});
test('Black Friday no rebaja parejas', () => {
  // ahoraBf: la fecha dentro de la oferta que usan las pruebas de Black Friday de hoy
  assert.equal(cotizarConOferta('pareja_mes', 1, 'completo', ahoraBf).monto_centimos, 84000);
});
test('inicioSegunda suma los minutos de cada uno', () => {
  assert.equal(inicioSegunda('2026-10-06T21:00:00Z', 60), '2026-10-06T22:00:00Z');
  assert.equal(inicioSegunda('2026-10-06T21:00:00Z', 30), '2026-10-06T21:30:00Z');
});
// esquema-parejas.test.mjs
test('0025 agrega las columnas de pareja', () => {
  // d1DePrueba() + PRAGMA table_info: reservas.pareja_id y pareja_orden; suscripciones.personas (default 1),
  // pareja_de, traspaso_estado, traspaso_limite; links_agenda.pareja_grupo y cliente_id.
});
```

- [ ] **Paso 2:** `node --test server/reservas/plan-parejas.test.mjs server/reservas/esquema-parejas.test.mjs`. Se espera FAIL.
- [ ] **Paso 3:** implementar.
  - `cotizar` revisa `esPareja` antes que `plans`.
  - `cotizarConOferta` devuelve `cotizar` tal cual para parejas.
  - El 42000 por persona sale de `mesSuelto.cadaUno`.
- [ ] **Paso 4:** `npm test`. Se espera PASS en todo.
- [ ] **Paso 5:** commit `feat(parejas): catálogo, penalidad por persona y migración 0025`.

### Tarea 2: Horas en bloque

**Archivos:**
- Modificar: `server/handlers/reservas.mjs` (`libresDeBloque` nueva, junto a `libresDelDia`; `handleHoras`)
- Prueba: crear `server/handlers/reservas-pareja.test.mjs`. Su `deps()` es copia de `server/handlers/reservas.test.mjs:13` (mismo `t0`, `env` con `SUSCRIPCIONES_ABIERTAS: '1'`).

**Interfaces:**
- Consume: `esPareja`, `cotizar`.
- Produce:
  - `libresDeBloque(deps, ctx, { fecha, modalidad, filtro, minutosCadaUno }) -> Array<{ inicio, hora, nutricionista_id }>`. Llama a `libresDelDia` con `duracionMin: 2 * minutosCadaUno, pasoMin: 30` y deja las horas que terminan en `:00`.
  - `GET /api/reservas/horas?producto=pareja_…` responde igual que hoy, pero con bloques (`minutosCadaUno: 60`).

- [ ] **Paso 1: pruebas que fallan.** Martes 6-oct-2026, Nico, presencial: ventana de 11 a 20 y almuerzo de 13 a 14.

```js
test('pareja: solo horas en punto y con el bloque entero libre', async () => {
  const horas = await horasDe({ producto: 'pareja_constancia', duracion: 3, fecha: '2026-10-06', nutricionista: 'nico' });
  assert.ok(horas.length && horas.every((h) => h.endsWith(':00')));
  assert.ok(horas.includes('11:00') && horas.includes('18:00'));
  assert.ok(!horas.includes('12:00')); // 12 a 14 cruza el almuerzo
  assert.ok(!horas.includes('19:00')); // 19 a 21 no cabe
});
test('pareja: una cita en la segunda hora tumba el bloque', async () => {
  // reserva individual confirmada de Nico a las 16:00 de Lima
  const horas = await horasDe({ /* igual */ });
  assert.ok(!horas.includes('15:00') && !horas.includes('16:00'));
  assert.ok(horas.includes('14:00') && horas.includes('17:00'));
});
test('pareja: si el turno empieza a y media, se ofrece la hora en punto siguiente', async () => {
  // ventana de Nico ese día desde 10.5 (10:30)
  assert.ok(horas.every((h) => h.endsWith(':00'))); assert.equal(horas[0], '11:00');
});
test('pareja: el bloque cuenta 120 min en el tope de la nutricionista', async () => {
  // tope de la nutri de 240 min y tres citas de 60 ya confirmadas ese día: no queda ningún bloque
  assert.deepEqual(horas, []);
});
test('individual: /horas sigue igual', async () => { /* producto 'constancia', 3: mismas horas que hoy, con ':00' */ });
```

- [ ] **Paso 2:** `node --test server/handlers/reservas-pareja.test.mjs`. Se espera FAIL.
- [ ] **Paso 3:** implementar `libresDeBloque` y la rama de pareja en `handleHoras`.
- [ ] **Paso 4:** `npm test`. Se espera PASS.
- [ ] **Paso 5:** commit `feat(parejas): horas en bloque de 2 h en punto`.

### Tarea 3: Apartar el bloque

**Archivos:**
- Modificar:
  - `server/reservas/repo.mjs`: `crearRetencionPareja` nueva, el conteo de huella en `crearRetencion` y `liberarRetencion`.
  - `server/handlers/reservas.mjs`: `handleApartar`.
- Prueba: `server/handlers/reservas-pareja.test.mjs`

**Interfaces:**
- Consume: `libresDeBloque`, `cotizarConOferta`, `inicioSegunda`.
- Produce:
  - **`crearRetencionPareja(db, { a, b, huella, maxRetenciones, minutosBloque, ahora, …topes }) -> { ok: true, retencion_hasta } | { ok: false, motivo: 'limite' | 'ocupada' | 'tope' }`:**
    - `a` y `b` tienen la forma de la `r` de `crearRetencion`, más `pareja_id = a.id` y `pareja_orden`.
    - Los parámetros de topes son los mismos que recibe `crearRetencion`.
    - Todo va en un solo `batch`:
      1. `expirar`.
      2. INSERT de A, con un `WHERE` que revisa los topes del bloque entero (`MINUTOS_DIA` + `minutosBloque`; `NUTRI_CON_CUPO` con `dur = minutosBloque`) y el `CRUCE` sobre `[a.inicio, a.inicio + minutosBloque)`.
      3. INSERT de B con `WHERE EXISTS (SELECT 1 FROM reservas WHERE id = a.id)`.
    - Después se lee si A quedó.
  - **Huella:** el conteo de retenciones usa `COUNT(DISTINCT COALESCE(pareja_id, id))`, tanto en `crearRetencion` como en `crearRetencionPareja`.
  - **`liberarRetencion(db, token, ahora)`:** suelta también la otra reserva de la pareja.
  - **`POST /api/reservas/apartar` con producto de pareja:**
    - Responde `{ ok, token /* de la reserva 1 */, retencion_hasta, pareja: true }`.
    - 400 si la hora no es en punto o la combinación no existe.
    - Ante `ocupada`, `tope` y `limite`, los mismos códigos que hoy.

- [ ] **Paso 1: pruebas que fallan**

```js
test('apartar pareja: dos reservas seguidas, misma nutri, mitad del monto', async () => {
  // POST { producto: 'pareja_constancia', duracion: 3, forma: 'completo', inicio: '2026-10-06T21:00:00Z',
  //        modalidad: 'presencial', nutricionista: 'nico' }   (16:00 de Lima)
  assert.equal(a.inicio_utc, '2026-10-06T21:00:00Z'); assert.equal(b.inicio_utc, '2026-10-06T22:00:00Z');
  assert.equal(a.pareja_id, a.id); assert.equal(b.pareja_id, a.id);
  assert.deepEqual([a.pareja_orden, b.pareja_orden], [1, 2]);
  assert.deepEqual([a.monto_centimos, b.monto_centimos], [97500, 97500]);
  assert.deepEqual([a.estado, b.estado], ['apartada', 'apartada']); assert.equal(res.token, a.token);
});
test('apartar pareja: hora a y media → 400', ...);
test('apartar pareja: segunda hora ocupada → 409 y ninguna fila nueva', ...); // Review Focus 2
test('límite antiabuso: la pareja cuenta como una sola retención', ...);
// con MAX_RETENCIONES − 1 retenciones de la misma huella, la pareja entra; una más devuelve `limite`
test('liberar con el token de la reserva 1 suelta las dos', ...);
// ninguna de las dos queda en ('apartada', 'pagando')
test('pareja_mes mensual → 400; pareja mensual con SUSCRIPCIONES_ABIERTAS apagado → igual que una individual', ...);
```

- [ ] **Paso 2:** `node --test server/handlers/reservas-pareja.test.mjs`. Se espera FAIL.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** `npm test`. Se espera PASS, incluidas las pruebas de retención individuales.
- [ ] **Paso 5:** commit `feat(parejas): apartar el bloque entero o nada`.

### Tarea 4: Datos de los dos y pago

**Archivos:**
- Modificar:
  - `src/data/validar-datos.js`: `validarDatosPareja`.
  - `server/reservas/repo.mjs`: `guardarDatosPareja`.
  - `server/handlers/reservas.mjs`: `handlePagar`.
- Pruebas: crear `server/reservas/validar-pareja.test.mjs`; sumar a `server/handlers/reservas-pareja.test.mjs`.

**Interfaces:**
- Produce:
  - **`validarDatosPareja(d, hoyLima) -> { ok: true, pacientes: [cliente1, cliente2], pagador, quienPaga: 'p1' | 'p2' | 'otro' } | { ok: false, error, campo? }`:**
    - Entrada: `{ p1, p2, quien_paga, pagador?, autorizo_p2 }`.
    - `p1` y `p2` usan las claves de hoy: `nombres, apellido_paterno, apellido_materno, tipo_documento, documento, fecha_nacimiento, pais, whatsapp, email`.
    - Cada `cliente` sale con la forma que hoy devuelve `validarDatos` en `cliente`.
    - Las reglas de menor de edad, consentimiento del tutor y pagador adulto son las de hoy, aplicadas a cada paciente.
  - **`guardarDatosPareja(db, { a, b, pacientes, pagador, quienPaga, condicionesVersion, novedades, ahora }) -> boolean`:**
    - Un solo `batch`.
    - Crea dos `clientes` con los `pagador_*` de quien paga en las dos filas. `paciente_es_pagador = 1` va solo en la fila de quien paga.
    - Pasa las dos reservas a `pagando` con el mismo `retencion_hasta`.
    - `novedades_optin` va solo en la reserva de quien paga, si es paciente; si paga otra persona, en ninguna (spec: las novedades solo van a quien las marca para sí).
    - Devuelve `false` si alguna ya no es pagable.
  - **`POST /api/reservas/pagar` de pareja:**
    - Cuerpo: `{ token, p1, p2, quien_paga, pagador?, autorizo_p2, acepto, novedades, acepto_suscripcion? }`.
    - Revisa `deudaPorDni` en los tres documentos.
    - **Pago completo:** `crearPreferencia` por el total, con `external_reference` = id de A.
    - **Mensual:**
      - Crea una fila de `suscripciones` con `reserva_id` = A, `personas = 2`, valores de pareja y los datos de quien paga.
      - Llama a `crearSuscripcion` con la cuota de la pareja y el título de `cotizar`.

- [ ] **Paso 1: pruebas que fallan**

```js
test('documentos repetidos entre pacientes → error en p2.documento', ...);
test('WhatsApp repetido entre pacientes → error', ...);
test('sin autorizo_p2 → error', ...);
test('paga el paciente 2: pagador con los datos de p2 y quienPaga p2', ...);   // Review Focus 4
test('paga otra persona menor de edad → el mismo error de hoy', ...);
test('pagar pareja completo: una preferencia de 195000 a nombre de A, dos clientes, las dos reservas pagando', ...);
test('pagar pareja mensual: suscripción con personas 2, cuota 65000, reserva_id A; crearSuscripcion con 65000 y 3 cobros', ...);
test('deuda en el documento del paciente 2 bloquea la compra (409 con MSJ_DEUDA)', ...);
test('paga el paciente 2: la suscripción guarda su correo y su documento', ...);  // Review Focus 4
```

- [ ] **Paso 2:** correr los dos archivos. Se espera FAIL.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** `npm test`. Se espera PASS.
- [ ] **Paso 5:** commit `feat(parejas): datos de los dos pacientes y un solo pago`.

### Tarea 5: Confirmar, avisar y reubicar

**Archivos:**
- Modificar:
  - `server/reservas/repo.mjs`: `confirmarPareja` y `reubicarPareja`.
  - `server/reservas/confirmar.mjs`: `confirmarConPago`, `finalizarPareja` y `cancelarPorDevolucion`.
  - `server/reservas/correos.mjs`: `correoCompraPareja` y la opción de pareja de `correoConfirmacion`.
  - `server/reservas/aviso-equipo.mjs`: `avisarEquipo` con `pareja`.
  - `server/handlers/reservas.mjs`: `vista` y `handleReubicar`.
- Prueba: crear `server/reservas/confirmar-pareja.test.mjs`.

**Interfaces:**
- Produce:
  - **`confirmarPareja(db, { aId, ahora, …topes }) -> 'ok' | 'ya_confirmada' | 'ocupada' | 'tope'`:** las dos pasan a `confirmada` en un `batch`, o ninguna. Si la retención venció, revisa otra vez el bloque entero.
  - **`confirmarConPago` con `r.pareja_id`:**
    - Compara el monto con `a.monto_centimos + b.monto_centimos`.
    - Si confirma, llama a `finalizarPareja`.
    - Ante `ocupada` o `tope`, marca las dos `pagada_sin_hora`.
  - **`finalizarPareja(deps, env, a, b)`:**
    - Un evento de Google por reserva.
    - A cada paciente, su `correoConfirmacion`, con la opción `{ pareja: { con: '<nombre del otro>' } }`: sin monto y con «Tu sesión va seguida de la de <nombre>».
    - A quien paga, `correoCompraPareja`.
    - Al equipo, un solo `correoEquipoConfirmada` y un solo `avisarEquipo({ tipo: 'nueva', r: a, pareja: b })`.
  - **`correoCompraPareja({ a, b, pagador, titulo, monto_centimos, forma, urlCancelar }) -> { subject, html }`:** trae el resumen de las dos citas y el total. En mensual suma el link de cancelación.
  - **`vista(r, …)` de una pareja:**
    - `monto_centimos` es el total.
    - `pareja` es un arreglo en orden: `[{ orden, nombre, etiqueta, inicio, modalidad, nutricionista, meet, google_calendar }, …]`.
  - **`reubicarPareja(db, { aId, inicio, nutricionista_id, modalidad, ahora, …topes }) -> 'ok' | 'ocupada' | 'tope'`.** `POST /api/reservas/reubicar` recibe el token de A y una hora de `libresDeBloque`.
  - **`cancelarPorDevolucion`:** con pareja, cancela las dos.

- [ ] **Paso 1: pruebas que fallan**

```js
test('pago aprobado de 195000: las dos confirmadas, 2 eventos, 2 confirmaciones, 1 comprobante y 1 aviso al equipo', ...);
test('el mismo pago procesado dos veces (webhook y /estado): un solo juego de correos y eventos', ...); // Review Focus 1
test('pago aprobado por 97500 en una pareja de 195000: no confirma y avisa como hoy un monto distinto', ...); // Review Focus 5
test('la hora se tomó mientras pagaba: las dos pagada_sin_hora', ...);
test('reubicar: un bloque nuevo deja las dos confirmadas y seguidas', ...);
test('reubicar a una hora a y media o a un bloque ocupado → 409', ...);
test('estado de una pareja: las dos citas en orden y el total', ...);
test('la devolución del pago cancela las dos', ...);
test('el primer cobro mensual (procesarCobro, número 1) confirma las dos', ...);
```

- [ ] **Paso 2:** `node --test server/reservas/confirmar-pareja.test.mjs`. Se espera FAIL.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** `npm test`. Se espera PASS.
- [ ] **Paso 5:** commit `feat(parejas): confirmar las dos citas, avisos y reubicar el bloque`.

### Tarea 6: Panel, Base Maestra y catálogo del equipo

**Archivos:**
- Modificar:
  - `server/agenda/opciones.mjs`: `PRODUCTOS`, `POR_TIPO`, `CITAS_UNICO` y `citasDeCobros`.
  - `server/reservas/evento-equipo.mjs`: `planYCita` y `sesionesAlMes`.
  - `server/handlers/equipo-links.mjs`: `FROM_AGENDADO` y `vistaAgendado`.
  - `server/handlers/equipo.mjs`: la lista de pagadas y el Excel.
  - `src/scripts/fila-maestra.js`: `PRODUCTO_EN_BASE`.
- Pruebas: las de hoy de esos módulos (`server/agenda/opciones.test.mjs`, `server/handlers/equipo-links.test.mjs`, `server/handlers/equipo.test.mjs`, `server/reservas/fila-maestra.test.mjs`, `server/reservas/evento-equipo.test.mjs`).

**Interfaces:**
- Produce:
  - **Planes:** `pareja_acompanamiento:3`, `pareja_constancia:3` y `pareja_mes` (pago único, 3 citas).
    - `citasDeCobros('pareja_constancia:3', n)` da 3, 5 y 7.
    - `citasDeCobros('pareja_acompanamiento:3', n)` da 3, 4 y 5.
    - `POR_TIPO`: los tres van en `s60`, `c30v` y `c30p`.
  - **Agendados y pagadas:**
    - `pagos` se une por `COALESCE(r.pareja_id, r.id)`.
    - El bruto y el neto se parten en céntimos: la reserva 1 se queda el céntimo impar (`ceil`) y la 2, el resto.
    - Cada fila suma `pareja: { orden, con }`, donde `con` es el nombre de la otra persona.
  - **`PRODUCTO_EN_BASE`:** suma los tres nombres internos. La columna N lleva las sesiones por persona (5, 7 y 3).

- [ ] **Paso 1: pruebas que fallan**

```js
test('citas de pareja por cobro: constancia 3/5/7, acompañamiento 3/4/5, mes 3', ...);
test('Agendados: una compra de pareja da dos filas de S/975', ...);
test('neto impar: la reserva 1 se queda el céntimo y la suma da el neto', ...);
test('filaMaestra de pareja: «Pareja Constancia», 7 sesiones, S/975', ...);
test('Excel del panel: dos filas que suman el pago', ...);
test('evento del equipo: plan pareja_constancia:3, cita 1', ...);
test('las individuales no cambian en Agendados ni en el Excel', ...);
```

- [ ] **Paso 2:** correr esos archivos. Se espera FAIL en las nuevas.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** `npm test`. Se espera PASS.
- [ ] **Paso 5:** commit `feat(parejas): panel, Base Maestra y planes de pareja para el equipo`.

### Tarea 7: Salida de una persona (cobro mensual)

**Archivos:**
- Crear: `server/suscripciones/pareja.mjs`
- Modificar:
  - `server/reservas/mercadopago.mjs`: `actualizarMonto`.
  - `server/suscripciones/repo.mjs`: `crearHija`.
  - `server/handlers/suscripciones.mjs`: `handleSuscripcionCancelar`.
  - `server/suscripciones/correos.mjs`: la baja de una persona y el aviso al equipo.
  - `wrangler.toml`: `MP_CAMBIO_MONTO = "0"` en `[vars]` y `[env.preview.vars]`.
- Prueba: crear `server/suscripciones/pareja.test.mjs`.

**Interfaces:**
- Produce:
  - **`mp.actualizarMonto(preapprovalId: string, centimos: number): Promise<void>`:** hace `PUT /preapproval/{id}` con `{ auto_recurring: { transaction_amount: centimos / 100, currency_id: 'PEN' } }` y lanza si la respuesta no es 2xx.
  - **`personasDe(db, s) -> Promise<Array<{ orden, reserva_id, nombre, sigue: boolean, hija: object | null }>>`**
  - **`cotizarSalida(s, quien: 1 | 2 | 'ambos') -> { penalidad_centimos, detalle }`:** para una persona usa los valores por persona; para las dos, los de la madre.
  - **`salirUno(deps, env, s, { orden, pagar, traspaso = false }) -> Promise<{ ok: true, hija, url? } | { ok: false, status, error }>`.** Hace, en orden:
    1. Si `env.MP_CAMBIO_MONTO === '1'` y no es traspaso, llama a `actualizarMonto(s.mp_preapproval_id, s.cuota_centimos / 2)`. Si lanza, devuelve 502 sin tocar nada.
    2. En un `batch`: `crearHija` y la madre a valores por persona con `personas = 1`.
    3. Si `pagar` y hay penalidad, `cobrarPenalidad` sobre la hija, que devuelve `url`.
    4. Correo a quien paga y aviso al equipo.
  - **`GET /api/suscripciones/cancelar?s=` de pareja:** suma `pareja: { personas: [{ orden, nombre, sigue, penalidad_centimos }], ambos_penalidad_centimos, puede_traspaso, quien_paga_orden: 1 | 2 | null }`.
  - **`POST`:** acepta `{ s, pagar, quien: 1 | 2 | 'ambos', traspaso? }`. Con `'ambos'`, o cuando queda una sola persona, usa el flujo de hoy sobre la madre.

- [ ] **Paso 1: pruebas que fallan** (Constancia, salvo que se diga otra cosa)

```js
test('sale la persona 2 tras 1 cobro: hija cancelada con 9500 pendiente en el documento de quien paga; madre 32500/42000 y personas 1; MP recibe 32500', ...);
test('Acompañamiento tras 2 cobros: 29000', ...);
test('desde el 3.er cobro: sin penalidad', ...);
test('Mercado Pago rechaza el cambio de monto: 502 y ni la madre ni la hija cambian', ...); // Review Focus 3
test('salen las dos tras 1 cobro: 19000 en una sola cancelación', ...);
test('después sale la que quedaba: solo sus 9500', ...);
test('pagar=true devuelve la url de Mercado Pago con external_reference pen-<id de la hija>', ...);
test('pagar la penalidad de la hija la marca pagada y deudaPorDni deja de bloquear', ...);
test('quien = 2 cuando ya salió → 409', ...);
test('cobro fallido con las dos dentro: la penalidad es la de las dos (19000)', ...);
```

- [ ] **Paso 2:** `node --test server/suscripciones/pareja.test.mjs`. Se espera FAIL.
- [ ] **Paso 3:** implementar. Con `MP_CAMBIO_MONTO = "1"` en el `env` de las pruebas.
- [ ] **Paso 4:** `npm test`. Se espera PASS.
- [ ] **Paso 5:** commit `feat(parejas): cancelar a una persona con su penalidad y bajar el cobro`.

### Tarea 8: «Me retiro y la otra persona paga lo suyo»

**Archivos:**
- Modificar:
  - `server/suscripciones/pareja.mjs`: el traspaso.
  - `server/handlers/suscripciones.mjs`: `handleRevisionCobros` llama a `vencerTraspasos`.
  - `server/handlers/equipo-suscripciones.mjs`: la acción «Traspaso hecho».
  - `server/suscripciones/correos.mjs`: `ASUNTO.traspaso` y `ASUNTO.traspaso_vencido`.
- Crear: `functions/api/equipo/suscripciones-traspaso.js`, con el patrón de `suscripciones-penalidad.js`.
- Prueba: `server/suscripciones/pareja.test.mjs`.

**Interfaces:**
- Produce:
  - **`limiteTraspaso(deps, s) -> Promise<string>`:** toma el `next_payment_date` de `mp.obtenerSuscripcion` menos 24 h. Si eso falla, `sus_proximo` (clave `s:<id>`) menos 24 h. Si tampoco hay, `ultimo_cobro_en` + 1 mes − 24 h.
  - **`salirUno(…, { traspaso: true })`:**
    - No toca el monto en Mercado Pago.
    - Deja la madre con `traspaso_estado = 'pendiente'` y `traspaso_limite`.
    - Avisa al equipo quién sigue, su cuota (S/275 o S/325), los cobros que faltan y el límite.
  - **Cuándo se permite:** solo si quien paga es un paciente (`quien_paga_orden` 1 o 2) y `quien` es esa misma persona; si no, 409. Con `MP_CAMBIO_MONTO !== '1'`, toda salida de una persona va por este camino.
  - **`traspasoHecho(deps, env, s, { por }) -> Promise<void>`:** cancela la original en Mercado Pago y en D1, con `motivo_cancelacion 'equipo'`, `penalidad_estado 'no_aplica'` y `traspaso_estado 'hecho'`.
  - **`vencerTraspasos(deps, env, ahora) -> Promise<number>`:**
    - Corre en el cron de 15 min.
    - Toma las pendientes con el límite pasado y cancela la original con la penalidad de quien seguía, a cargo de quien paga.
    - Deja `traspaso_estado 'vencido'` y manda un correo a quien paga y un aviso al equipo.
  - **`POST /api/equipo/suscripciones-traspaso { id }`:** solo para el equipo, y registra quién lo marcó.

- [ ] **Paso 1: pruebas que fallan**

```js
test('traspaso: madre pendiente con límite 24 h antes de next_payment_date', ...);
test('traspaso cuando Mercado Pago no responde: usa sus_proximo', ...);
test('traspaso hecho: cancela la original sin penalidad', ...);
test('traspaso vencido: cancela la original y suma 9500 en el documento de quien paga', ...);
test('traspaso cuando paga otra persona → 409', ...);
test('paga el paciente 2 y se retira: se ofrece y funciona igual', ...);          // Review Focus 4
test('con MP_CAMBIO_MONTO apagado, salir uno va por traspaso y no llama a actualizarMonto', ...);
test('vencerTraspasos no toca las de límite futuro', ...);
```

- [ ] **Paso 2:** correr el archivo. Se espera FAIL en las nuevas.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** `npm test`. Se espera PASS.
- [ ] **Paso 5:** commit `feat(parejas): traspaso a membresía propia con límite antes del siguiente cobro`.

### Tarea 9: Link de pareja para las citas siguientes

**Archivos:**
- Modificar:
  - `server/agenda/repo.mjs`: `crearLinkPareja`, `linkPorHash`, `agendarParejaConLink`, `reactivarLink` y `borrarLink`.
  - `server/handlers/agenda.mjs`: `handleAgendaLink`, `handleAgendaHoras` y `handleAgendaConfirmar`.
  - `server/handlers/equipo-links.mjs`: `crearLink` con `pareja_de`.
- Prueba: crear `server/handlers/agenda-pareja.test.mjs`, con el `deps()` de `server/handlers/agenda.test.mjs`.

**Interfaces:**
- Consume: `libresDeBloque`, `TIPOS_LINK`, `personasDe`.
- Produce:
  - **`crearLinkPareja(db, { idA, idB, tokenHashA, tokenHashB, tipo, creadoPor, ahora, plan, cita, nutri, grupo, clienteA, clienteB, susClaveA, susClaveB })`:** crea dos filas con el mismo `pareja_grupo`. Solo se muestra el token de A; el de B es aleatorio y nunca sale del servidor.
  - **`linkPorHash`:** si hay grupo, suma `pareja: { grupo, b }`.
  - **`agendarParejaConLink(db, { linkA, linkB, inicio, modalidad, nutricionista_id, minutosCadaUno, ahora }) -> 'ok' | 'ocupada' | 'usado'`:** en un `batch`, crea dos reservas confirmadas con `pareja_id`, cada una con el `cliente_id` de su link. Marca los dos links como usados y escribe sus `citas_suscripcion`.
  - **`POST /api/equipo/links`:** acepta `{ tipo, plan, cita, pareja_de: <id de la reserva 1 de la compra> }`, sea cual sea la forma de pago. Si la compra tiene suscripción y esta tiene `personas = 1`, responde 409 con «Esta pareja ya no va junta: usa links individuales.».
  - **API del link de pareja:**
    - `GET /api/agenda/link` responde `{ pareja: true, nombres: [n1, n2], tipo, … }`, sin paso de DNI.
    - `/api/agenda/horas` usa `libresDeBloque` con los minutos del tipo.
    - `/api/agenda/confirmar` no pide `dni` ni `datos`.
  - **Reactivar y borrar:** actúan sobre las dos filas del grupo.

- [ ] **Paso 1: pruebas que fallan**

```js
test('crear link de pareja: dos filas y un solo token a la vista', ...);
test('abrir link de pareja: sin paso de DNI y con los dos nombres', ...);
test('horas c30v de pareja: bloques de 1 h en punto, virtuales', ...);
test('confirmar: dos citas de 30 min seguidas (17:00 y 17:30), cada una con su cliente, y los dos links usados', ...);
test('segundo uso del link → 410', ...);
test('link de pareja cuando una persona ya salió → 409', ...);
test('reactivar y borrar mueven las dos filas', ...);
```

- [ ] **Paso 2:** `node --test server/handlers/agenda-pareja.test.mjs`. Se espera FAIL.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** `npm test`. Se espera PASS.
- [ ] **Paso 5:** commit `feat(parejas): link de pareja que agenda las dos citas seguidas`.

### Tarea 10: «Por agendar» por persona

**Archivos:**
- Modificar:
  - `server/suscripciones/citas.mjs`: `filasWeb`, `repartir`, `filaPorClave`, `marcarVisto` y `ajustar`.
  - `server/suscripciones/externas.mjs`: `avisarCobro` de pareja.
- Prueba: `server/suscripciones/citas.test.mjs`

**Interfaces:**
- Produce:
  - **Filas por persona:** una suscripción de pareja da una fila por persona, con `clave 's:<id>:<orden>'`, `plan '<producto>:<meses>'`, el `paciente` de su reserva y `pareja: { con }`.
  - **Quien salió:** muestra los `cobros` congelados en los de su hija y no genera pendientes nuevos.
  - **Links:** los que llevan `sus_clave 's:<id>:<orden>'` descuentan solo a esa persona.
  - **Aviso de cobro:** `avisarCobro` de una pareja manda un solo correo con lo que le falta a cada persona.

- [ ] **Paso 1: pruebas que fallan**

```js
test('pareja con 1 cobro: dos filas de 3 citas cada una', ...);
test('un link usado con s:<id>:2 descuenta solo a la persona 2', ...);
test('quien salió queda con los cobros de su hija y sin pendiente', ...);
test('las individuales siguen con s:<id> y sin cambios', ...);
test('aviso de cobro de pareja: un correo con las dos personas', ...);
```

- [ ] **Paso 2:** correr el archivo. Se espera FAIL en las nuevas.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** `npm test`. Se espera PASS.
- [ ] **Paso 5:** commit `feat(parejas): «Por agendar» con una fila por persona`.

### Tarea 11: Compra de pareja en `/reservar/`

**Archivos:**
- Modificar:
  - `src/components/PlanParejas.astro`: prop `modo`.
  - `src/pages/reservar/index.astro`: el paso `pp` en modo compra y el formulario de dos en p4.
  - `src/scripts/reservar.js`: `estado.pareja`, `pagar` y `retomar`.
  - `src/scripts/selector-horas.js`: opción `bloqueMin`.
  - `src/styles/reservar.css`.
- Prueba: `server/reservas/reservar-navegador.test.mjs`

**Interfaces:**
- Consume: las API de las tareas 2 a 4.
- Produce:
  - **`<PlanParejas modo="compra" />`:**
    - Botones con `data-producto`, `data-duracion` y `data-forma`, que la delegación de clics de hoy lleva a `elegirProducto`.
    - «Mensual» aparece solo si `/api/reservas/opciones` dice que las suscripciones están abiertas. El mes suelto se paga solo completo.
    - WhatsApp queda como enlace secundario: «¿Dudas? Escríbenos».
    - La portada sigue con `modo="info"`, como hoy.
  - **`montarSelector(raiz, { …, bloqueMin })`:** cada hora se muestra como rango, por ejemplo «5:00 p. m. – 7:00 p. m.».
  - **p4 de pareja:**
    - Dos fieldsets, «Paciente 1» y «Paciente 2» (`f-p1-*`, `f-p2-*`), con los mismos campos de hoy.
    - «¿Quién paga?» (`f-quien-paga`: Paciente 1, Paciente 2, Otra persona). Con «Otra persona» aparecen los campos de quien paga de hoy.
    - La casilla `f-autorizo-p2`: «Tengo la autorización de la otra persona para compartir sus datos con AJL Nutrición».
    - Las condiciones y la suscripción, como hoy.
  - **`pagar()` de pareja:** manda el cuerpo de la tarea 4.

- [ ] **Paso 1: pruebas que fallan** (con el DOM falso del archivo)

```js
test('pareja_constancia mensual abre la hora con ese producto y bloqueMin 120', ...);
test('p4 de pareja muestra los dos pacientes y oculta los campos individuales', ...);
test('pagar en pareja manda p1, p2, quien_paga y autorizo_p2', ...);
test('retomar una reserva de pareja (?r=) vuelve al formulario de dos', ...);
test('un doble toque en un bloque manda un solo apartar', ...);
```

- [ ] **Paso 2:** correr el archivo. Se espera FAIL en las nuevas.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** `npm test` y `npm run build` en verde.
- [ ] **Paso 5: recorrido en Playwright** (local, `/api/*` simulado, a 390 px y a 1280 px):
  - Recorrido: pp → opción y forma → hora → p4 → pagar.
  - Captura de cada paso al scratchpad.
  - Resultado esperado: ningún desborde horizontal, y el botón de pagar dice el total.
- [ ] **Paso 6:** commit `feat(parejas): comprar el Plan Parejas en /reservar/`.

### Tarea 12: Pantallas después de pagar

**Archivos:**
- Crear: `src/data/cancelar-pareja.js`
- Modificar: `src/pages/reservar/listo.astro`, `src/pages/reservar/reubicar.astro`, `src/scripts/cancelar-plan.js`, `src/scripts/agenda.js`, `src/pages/agenda/index.astro`
- Prueba: crear `server/reservas/cancelar-pareja.test.mjs`.

**Interfaces:**
- Consume: `vista().pareja` (tarea 5), el GET de cancelar (tareas 7 y 8) y la API del link de pareja (tarea 9).
- Produce:
  - **listo:**
    - Con `d.pareja`, el título es «Listo. Las dos sesiones están reservadas.».
    - Una tarjeta por persona: hora, modalidad, nutricionista, dónde y calendario.
    - El total pagado aparece una sola vez, y el mensaje de WhatsApp nombra a los dos.
  - **reubicar:** usa `montarSelector` con el producto de pareja y `bloqueMin`.
  - **`opcionesCancelarPareja(d) -> Array<{ quien: 1 | 2 | 'ambos', traspaso?: true, titulo, penalidad_centimos, aviso? }>`:**
    - Por cada persona que sigue: «Cancelar el plan de <nombre>».
    - Si quedan dos: «Cancelar el plan de los dos».
    - Si `puede_traspaso`: «Me retiro y <nombre> paga lo suyo», con el aviso «Si <nombre> no autoriza su membresía nueva antes del <fecha>, el plan se cancela y cuenta como salida de los dos: asumes también su penalidad (S/…).».
  - **agenda:** con `pareja`, no hay paso de DNI. Dice «Elige la hora para <n1> y <n2>. Las sesiones van seguidas.», y el selector usa `bloqueMin`.

- [ ] **Paso 1: pruebas que fallan**

```js
test('pareja completa tras 1 cobro: tres opciones con 9500, 9500 y 19000', ...);
test('quien paga es paciente: aparece el traspaso con su aviso y su fecha', ...);
test('ya salió una persona: una sola opción, la de quien sigue', ...);
test('desde el 3.er cobro: penalidades en 0', ...);
```

- [ ] **Paso 2:** correr el archivo. Se espera FAIL.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** `npm test` y `npm run build` en verde.
- [ ] **Paso 5: Playwright local a 390 px**, con `/api/reservas/estado`, `/api/suscripciones/cancelar` y `/api/agenda/*` simulados:
  - listo de pareja.
  - reubicar.
  - cancelar con dos personas, con una y con traspaso.
  - agenda de pareja.
- [ ] **Paso 6:** commit `feat(parejas): confirmación, cancelación y agenda de pareja`.

### Tarea 13: Panel del equipo

**Archivos:**
- Modificar:
  - `src/scripts/panel-reservas.js`: el chip «Pareja con <nombre>» y el botón «Link de pareja» en la fila 1 de una compra.
  - `src/scripts/panel-links.js`: crear con `pareja_de` y mostrar el grupo como un solo link.
  - `src/scripts/panel-suscripciones.js`: personas, hijas y «Traspaso hecho» con su límite.
  - `src/scripts/panel-por-agendar.js`: el chip de pareja.
- Pruebas: la lógica de servidor ya está cubierta en las tareas 6 a 10. Aquí se suma la prueba de cualquier función pura que se extraiga.

**Interfaces:** usa solo lo que dan las tareas 6 a 10.

- [ ] **Paso 1:** implementar.
- [ ] **Paso 2:** `npm test` y `npm run build` en verde.
- [ ] **Paso 3: Playwright local** (`/panel/`, con `/api/equipo/*` simulado):
  - Agendados con una pareja, con el chip y «Link de pareja».
  - Suscripción con una persona fuera y un traspaso pendiente.
  - «Por agendar» con dos filas de pareja.
- [ ] **Paso 4:** commit `feat(parejas): parejas en el panel del equipo`.

### Tarea 14: Textos, condiciones y versión

**Archivos:**
- Modificar:
  - `src/data/plans.js`: `planParejas.entreSesiones` y `nota`.
  - `src/pages/condiciones.astro`: sección «Plan Parejas».
  - `src/data/condiciones.js`: `CONDICIONES_VERSION`, con la fecha del día en que cambia el texto.
- Prueba: `server/reservas/plan-parejas.test.mjs`

**Reemplazos exactos (spec):**

| Hoy | Queda |
|---|---|
| «La primera sesión es una para cada uno; las demás, juntos.» | «Cada uno tiene su sesión, una después de la otra.» |
| «Sesiones de 1 hora en Lince o virtuales» | «Sesiones 1 a 1 en Lince o virtuales, y controles virtuales» |
| «Un chat con nuestro equipo de nutricionistas» | «Cada uno con su chat con nuestro equipo» |

**Borrador de la sección de condiciones (lo aprueba Alejandro antes de publicar):**

> **Plan Parejas**
> - Cada persona es un paciente distinto, con su historia, sus citas y su chat. Sus sesiones van seguidas, el mismo día, con la misma nutricionista y la misma modalidad.
> - Quien compra declara que tiene la autorización de la otra persona para compartir sus datos con AJL Nutrición y para que le escribamos por WhatsApp y correo sobre su plan.
> - Con pago mensual, quien paga puede cancelar el plan de una persona o el de las dos. Si una persona sale antes del último cobro, su penalidad es la diferencia entre su cuota y el precio del mes suelto por persona (S/420), por cada mes pagado. Si salen las dos, se suma la de cada una. La penalidad la asume siempre quien paga.
> - Si quien paga se retira y la otra persona sigue por su cuenta, le enviamos una membresía propia con su cuota y los cobros que faltan, sin penalidad por el cambio. Si no la autoriza antes del siguiente cobro, el plan se cancela y cuenta como salida de las dos personas.
> - Mover, congelar o cambiar de plan sigue las reglas de los planes individuales, aplicadas a cada persona por separado. Con pago completo o mes suelto rigen también las condiciones individuales.

- [ ] **Paso 1: pruebas que fallan**

```js
test('textos de parejas al día', () => {
  const t = JSON.stringify(planParejas);
  assert.ok(t.includes('Cada uno tiene su sesión, una después de la otra.'));
  assert.ok(t.includes('Sesiones 1 a 1 en Lince o virtuales, y controles virtuales'));
  assert.ok(t.includes('Cada uno con su chat con nuestro equipo'));
  assert.ok(!t.includes('las demás, juntos'));
});
test('subió la versión de las condiciones', () => assert.ok(CONDICIONES_VERSION > '2026-11-30'));
```

- [ ] **Paso 2:** correr el archivo. Se espera FAIL.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** `npm test` y `npm run build` en verde.
- [ ] **Paso 5:** commit `feat(parejas): textos y condiciones del Plan Parejas`.

### Tarea 15: Prueba de Mercado Pago y salida a producción

**Archivos:**
- Modificar:
  - `scripts/mp-suscripcion-prueba.mjs`: acciones `crear-diaria` y `monto`.
  - `wrangler.toml`: `MP_CAMBIO_MONTO`, según el resultado.
  - `CHANGELOG.md`.
  - La spec: el resultado de la prueba.

- [ ] **Paso 1:** sumar dos acciones al script, con el mismo patrón de las que ya tiene (sin pruebas automáticas, como hoy).
  - `crear-diaria`: plan de S/5, `frequency: 1, frequency_type: 'days', repetitions: 3`, reason `AJL Nutrición · prueba de monto`.
  - `monto <preapproval_id> <soles>`: hace el `PUT /preapproval/{id}`.
  - Commit `chore(parejas): prueba de cambio de monto en Mercado Pago`.
- [ ] **Paso 2: correr la prueba con Alejandro**, con el token de producción pegado en la terminal y nunca en un archivo.
  1. `crear-diaria`.
  2. Alejandro autoriza S/5 con su tarjeta. Se espera el primer cobro.
  3. `monto <id> 3`.
  4. Al día siguiente, `cobros <id>`. Pasa si el segundo cobro es S/3 y no pidió otra autorización.
  5. `cancelar <id>`.
- [ ] **Paso 3:** según el resultado:
  - **Si pasa:** `MP_CAMBIO_MONTO = "1"` en `[vars]` y `[env.preview.vars]`.
  - **Si no:** queda en `"0"`, y toda salida de una persona va por traspaso (respaldo aceptado en la spec).
  - En los dos casos, anotar el resultado en la spec y hacer commit.
- [ ] **Paso 4: salida**, según `DESARROLLO.md`:
  1. Migración `0025` en la prueba: `npx wrangler d1 migrations apply ajl-reservas-preview --remote --env preview`.
  2. Con permiso, push a `reservas-pago`.
  3. `npm run smoke -- https://reservas-pago.ajl-landing.pages.dev`.
  4. Recorrido de compra de pareja en la versión de prueba, como se prueban hoy las compras ahí.
  5. Migración en producción **antes** del merge: `npx wrangler d1 migrations apply ajl-reservas --remote`.
  6. Con el visto bueno de Alejandro o Joaquín, merge y push a `main`.
  7. `npm run smoke -- https://www.ajlnutricion.com`.
  8. Etiqueta con la fecha y entrada en el CHANGELOG.
- [ ] **Paso 5: antes de vender el primer plan** (fuera de este repo):
  - Las automatizaciones de pacientes de `~/ailab` (saludos, siguiente cita y recordatorios) tienen que estar revisadas para parejas. El robot de siguiente cita no sabe agendar bloques.
  - El equipo tiene que agregar los tres productos a la Base Maestra.
  - Alejandro tiene que decidir a dónde va el botón de la portada.
