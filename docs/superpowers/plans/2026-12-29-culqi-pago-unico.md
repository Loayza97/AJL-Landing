# Culqi, entrega 1: pago único · Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que el equipo genere en el panel un link que se paga con Culqi, en un solo pago (también el Plan Parejas), y que la cita se confirme sola.

**Architecture:** el link lleva un código (`&k=`) que fija la pasarela de la reserva al apartar la hora. La página abre la ventana de Culqi, recibe un token y lo manda a un endpoint nuestro, que cobra el monto guardado. La respuesta de Culqi se traduce a la forma de un pago de Mercado Pago y entra por el `procesarPago` de siempre.

**Tech Stack:** Astro 4, Cloudflare Pages Functions, D1 (SQLite), `node:test`, API v2 de Culqi por `fetch`, Culqi Custom Checkout y Culqi3DS. Sin dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-12-29-culqi-design.md`

## Global Constraints

- La web pública y todo link sin `k` siguen con Mercado Pago, sin ningún cambio visible.
- Las pruebas actuales de Mercado Pago pasan sin cambiar lo que esperan.
- El monto sale siempre de la reserva guardada, nunca del navegador. Montos en céntimos, moneda `PEN`.
- Un cobro sin respuesta clara nunca se repite solo.
- Yape solo si el total es de S/2000 o menos (`200000` céntimos).
- `CULQI_ABIERTO`: `"0"` en `[vars]`, `"1"` en `[env.preview.vars]`. Solo `"1"` enciende.
- `CULQI_PUBLIC_KEY` y `CULQI_SECRET_KEY` van con `wrangler pages secret put`. Nunca en el repo, en registros ni en respuestas (la pública sí llega al navegador). El repo es público.
- Los tokens de tarjeta (`tkn_`, `ype_`) no se guardan ni se registran.
- Con Culqi no hay pago mensual en esta entrega: el paso 4 no lo ofrece y el servidor lo rechaza.
- La migración es `0040` y solo agrega. Se aplica en cada base **antes** de publicar el código.
- Textos en español, tuteo peruano, sin rayas como inciso.
- Nada se une a `main` sin el OK de Joaquín o Alejandro.

## Review Focus

1. Doble toque en «Pagar», o dos pestañas con la misma reserva: un solo cobro (tarea 4).
2. Se corta la conexión mientras Culqi cobra: la persona ve «estamos revisando» y no se le ofrece pagar de nuevo (tareas 4 y 6).
3. Cierra la ventana de Culqi sin pagar: el botón vuelve a servir y su hora sigue apartada (tarea 6).
4. La hora vence con la ventana abierta: no se cobra y se le pide elegir otra (tarea 4).
5. Con un cobro en curso, elige «Pagar por transferencia»: se rechaza para que no pague dos veces (tarea 4).

## Archivos

| Archivo | Qué hace |
|---|---|
| `db/d1/0040_culqi.sql` | Pasarela y marca de cobro en `reservas`; tabla `links_pago` |
| `server/pagos/culqi.mjs` | Habla con la API de Culqi y traduce sus respuestas |
| `server/pagos/links.mjs` | Crea y lee los códigos `k` |
| `server/handlers/culqi.mjs` | Cobrar, recibir avisos y revisar cobros sin respuesta |
| `server/handlers/equipo-links-pago.mjs` | El panel pide un link de Culqi |
| `src/scripts/pago-culqi.js` | Ventana de Culqi y 3DS en el navegador |
| `scripts/culqi-prueba.mjs` | Prueba la API con llaves de prueba |

---

### Task 1: Comprobar la API con llaves de prueba

Requiere que Joaquín ponga `CULQI_PUBLIC_KEY=pk_test_…` y `CULQI_SECRET_KEY=sk_test_…` en `.dev.vars` (ya está en `.gitignore`).

**Files:**
- Create: `scripts/culqi-prueba.mjs`, `server/pagos/ejemplos-culqi.json`
- Modify: `docs/superpowers/specs/2026-12-29-culqi-design.md`

**Interfaces:**
- Produces: `ejemplos-culqi.json` con las claves `aprobado`, `rechazado`, `revision_3ds`, `yape`, `devuelto`, `lista`. Cada una es `{ status, cuerpo }`, la respuesta real sin datos personales.

- [ ] **Step 1: Escribir el script.** Lee las llaves del entorno y se detiene si alguna no empieza con `pk_test_` / `sk_test_`. Crea tokens en `https://secure.culqi.com/v2/tokens` (y `/tokens/yape`) y cobra en `https://api.culqi.com/v2/charges` con `metadata: { reserva_id: 'prueba-<uuid>' }`. Casos: Visa `4111 1111 1111 1111` 09/30 CVV 123; 3DS `4456 5300 0000 1096` 07/30 CVV 111 con correo `review@culqi.com`; Yape `900000001` con 6 dígitos; una tarjeta de «compras denegadas» de la guía; devolución total en `/v2/refunds`; y `GET /v2/charges` filtrado por `email`, `amount`, `creation_date_from` y `creation_date_to`.
- [ ] **Step 2: Correrlo.** `node --env-file=.dev.vars scripts/culqi-prueba.mjs`. Esperado: `aprobado` 201 con `id` `chr_test_…`; `revision_3ds` 200 con `action_code: "REVIEW"`; la lista incluye el cobro con su `metadata.reserva_id`.
- [ ] **Step 3: Guardar los ejemplos** sin correos, IP, teléfonos ni tokens, y anotar en el spec qué salió, incluido cuánto tarda un cobro en aparecer en la lista.
- [ ] **Step 4: Decidir.** Si la lista no devuelve `metadata`, `buscarCargo` (tarea 2) devuelve siempre `null` y todo cobro sin respuesta queda en manos del equipo. Si cambian los códigos 200/201, corregir la tarea 2 antes de seguir.
- [ ] **Step 5: Commit** `Prueba-API de Culqi con llaves de prueba`.

### Task 2: Cliente de Culqi

**Files:**
- Create: `server/pagos/culqi.mjs`
- Modify: `server/reservas/deps.mjs` (agrega `culqi: crearCulqi(env)`)
- Test: `server/pagos/culqi.test.mjs`

**Interfaces:**
- Consumes: `ejemplos-culqi.json`.
- Produces:
  - `culqiAbierto(env): boolean`: `CULQI_ABIERTO === '1'` y las dos llaves presentes.
  - `crearCulqi(env, fetchImpl = fetch)` → `{ cobrar, obtenerCargo, buscarCargo }`
  - `cobrar({ reservaId, montoCentimos, titulo, email, pagador, origen, dispositivo, tds, cuotas })` → uno de `{ tipo: 'aprobado', pago }`, `{ tipo: '3ds' }`, `{ tipo: 'rechazado', cargoId, codigo, mensaje }`, `{ tipo: 'incierto' }`. No lanza.
  - `obtenerCargo(id): Promise<pago>`; `buscarCargo({ reservaId, email, montoCentimos, desde }): Promise<pago|null>` (solo cobros exitosos).
  - `comoPago(cargo)` → `{ id, status, status_detail, transaction_amount, currency_id, external_reference, payment_method_id, transaction_details: { net_received_amount } }`

- [ ] **Step 1: Pruebas que fallan** (con `fetchImpl` falso y los ejemplos):

```js
test('comoPago: traduce un cobro aprobado', () => {
  const p = comoPago({ id: 'chr_test_1', amount: 108000, amount_refunded: 0, currency: 'PEN', net_amount: 103000,
    response_code: 'venta_exitosa', source: { type: 'card', iin: { card_brand: 'Visa' } }, metadata: { reserva_id: 'r1' } });
  assert.deepEqual(p, { id: 'chr_test_1', status: 'approved', status_detail: 'venta_exitosa', transaction_amount: 1080, currency_id: 'PEN',
    external_reference: 'r1', payment_method_id: 'visa', transaction_details: { net_received_amount: 1030 } });
});
test('comoPago: devolución total es refunded; parcial sigue approved', () => {
  const c = { id: 'chr_test_1', amount: 1000, currency: 'PEN', response_code: 'venta_exitosa', metadata: {} };
  assert.equal(comoPago({ ...c, amount_refunded: 1000 }).status, 'refunded');
  assert.equal(comoPago({ ...c, amount_refunded: 400 }).status, 'approved');
});
```

  Además, sobre `cobrar`: 201 → `aprobado`; 200 con `REVIEW` → `3ds`; 402 → `rechazado` con el `user_message`; 500, respuesta que no es JSON, `fetch` que lanza y espera agotada → `incierto`. El cuerpo enviado lleva `amount: 108000` (entero), `currency_code: 'PEN'`, `capture: true` y `metadata.reserva_id`. Con `tds` agrega `authentication_3DS`. Y `culqiAbierto` es `false` si falta una llave o el valor es `"true"`.
- [ ] **Step 2: Correr** `node --test server/pagos/culqi.test.mjs`. Esperado: FAIL, módulo inexistente.
- [ ] **Step 3: Implementar.** Tiempo máximo de 20 s con `AbortSignal.timeout`. `antifraud_details` lleva `first_name`, `last_name`, `phone_number` y `device_finger_print_id`. Un 4xx sin forma de error de Culqi es `incierto`, no `rechazado`. `tds` acepta solo `eci`, `xid`, `cavv`, `protocolVersion` y `directoryServerTransactionId`, como texto. Al registrar errores: estado HTTP y código, nunca el cuerpo enviado.
- [ ] **Step 4: Correr** la misma prueba. Esperado: PASS.
- [ ] **Step 5: Commit** `Feature-Cliente de Culqi`.

### Task 3: La pasarela viaja con el link y queda en la reserva

**Files:**
- Create: `db/d1/0040_culqi.sql`, `server/pagos/links.mjs`, `server/handlers/equipo-links-pago.mjs`, `functions/api/equipo/links-pago.js`
- Modify: `server/reservas/repo.mjs` (`crearRetencion`, `crearRetencionPareja`), `server/handlers/reservas.mjs` (`handleOpciones`, `handleApartar`, `apartarPareja`, `formasDe`, `vista`, `handlePagar`, `pagarPareja`)
- Test: `server/pagos/links.test.mjs`, `server/handlers/equipo-links-pago.test.mjs`, `server/handlers/reservas.test.mjs`, `server/handlers/reservas-pareja.test.mjs`

**Interfaces:**
- Consumes: `culqiAbierto(env)`.
- Produces:
  - Columnas `reservas.pasarela` (`TEXT NOT NULL DEFAULT 'mercadopago'`) y `reservas.cobro_en` (`TEXT`). Tabla `links_pago (hash TEXT PRIMARY KEY, pasarela, producto, duracion_meses, creado_por, creado_en)`.
  - `crearLinkPago(db, { producto, duracion, por, ahora }): Promise<string>` devuelve el código; guarda solo su `sha256Hex`. `leerLinkPago(db, codigo): Promise<fila|null>`.
  - `POST /api/equipo/links-pago` `{ producto, duracion }` → `{ ok, k }`.
  - `/api/reservas/opciones` agrega `culqi: boolean`. `/apartar` acepta `k`. `vista` y `/apartar` devuelven `pasarela`.
  - `formasDe(env, producto, duracion, pasarela = 'mercadopago')`: con `'culqi'`, `mensual: null`.

- [ ] **Step 1: Pruebas que fallan:**
  - `apartar` sin `k` → `pasarela: 'mercadopago'`; con `k` válido → `'culqi'`, `formas.mensual === null`; en Parejas, las dos filas quedan `'culqi'`.
  - `k` inventado → 400 `'Este link no es válido. Pídenos uno nuevo por WhatsApp.'`; Culqi apagado → 400 `'Este link no está disponible por ahora. Escríbenos por WhatsApp.'`. En los dos casos no se crea ninguna reserva.
  - `/apartar` con `k` y `forma: 'mensual'`, y `/pagar` con `forma: 'mensual'` sobre una reserva Culqi → 400, y `mp.crearSuscripcion` no se llama.
  - `links-pago`: sin sesión 401; Culqi apagado 409; producto que `cotizar` no reconoce 400; con sesión devuelve `k` y en la base no aparece el código en claro.
- [ ] **Step 2: Correr** los cuatro archivos. Esperado: FAIL.
- [ ] **Step 3: Implementar.** La pasarela entra en el mismo `INSERT` de la retención, nunca en un `UPDATE` posterior. Código: `randomToken(16)`. El código no se ata al plan: si la persona cambia de plan, sigue siendo Culqi y el precio lo pone el servidor.
- [ ] **Step 4: Correr** los cuatro archivos y `server/reservas/repo.test.mjs`. Esperado: PASS.
- [ ] **Step 5: Commit** `Feature-Links de pago con Culqi y pasarela en la reserva`.

### Task 4: Cobrar

**Files:**
- Create: `server/handlers/culqi.mjs`, `functions/api/reservas/cobrar-culqi.js`
- Modify: `server/reservas/repo.mjs`, `server/handlers/reservas.mjs` (`handlePagar`, `pagarPareja`, `handleTransferencia`), `server/reservas/confirmar.mjs`
- Test: `server/handlers/culqi.test.mjs`, `server/handlers/transferencia.test.mjs`

**Interfaces:**
- Consumes: `deps.culqi` (tarea 2), `reservas.pasarela` y `cobro_en` (tarea 3), `procesarPago(deps, env, id, { reservaId, pago })`.
- Produces:
  - `repo.marcarCobro(db, id, ahora): Promise<boolean>`: un solo `UPDATE` que exige `pasarela = 'culqi'`, `estado = 'pagando'`, `forma_pago = 'completo'`, retención vigente y `cobro_en IS NULL`. `repo.soltarCobro(db, id)`.
  - `/pagar` con reserva Culqi → `{ ok, culqi: { llave, monto_centimos, titulo, email, nombres, apellidos, yape } }`, sin `url`.
  - `POST /api/reservas/cobrar-culqi` `{ token, origen, dispositivo, tds, cuotas }`: `token` es el de la reserva, `origen` el `tkn_`/`ype_`. Responde `200 { ok, estado }`, `200 { ok, requiere_3ds: true }`, `202 { ok, estado: 'revisando' }`, `402 { error, motivo: 'rechazado' }`, `409 { motivo: 'en_curso' }` o `410 { motivo: 'vencida' }`.
  - `nombrePasarela(r): 'Culqi' | 'Mercado Pago'` en `server/pagos/culqi.mjs`.

- [ ] **Step 1: Pruebas que fallan:**
  - Aprobado: la reserva queda `confirmada`, hay una fila en `pagos` con `chr_…` y su neto, y salen los correos. En Parejas se cobra la suma y se confirman las dos.
  - El monto enviado a `culqi.cobrar` es el de la base aunque el cuerpo traiga `monto: 1`.
  - Dos pedidos a la vez (`Promise.all`): `culqi.cobrar` se llama una vez; el otro recibe 409 `en_curso`.
  - `3ds`: `cobro_en` vuelve a `NULL`, y el segundo pedido con `tds` cobra.
  - `rechazado`: 402 con el mensaje de Culqi, `cobro_en` en `NULL`, y se puede intentar con otra tarjeta. Si trae `cargoId`, queda en `pagos` como `rejected`.
  - `incierto` y `buscarCargo` lo encuentra: confirmada. `incierto` y no aparece: 202 `revisando`, `cobro_en` se queda, sale un correo al equipo, y otro intento da 409 sin cobrar.
  - Retención vencida: 410 sin llamar a `culqi.cobrar`. Reserva de Mercado Pago u origen con otro formato: 400 sin cobrar. `CULQI_ABIERTO: '0'`: 503 sin cobrar.
  - Con `cobro_en` puesto, `/transferencia` y `/pagar` dan 409 `en_curso`.
  - `yape` es `true` con 200000 céntimos y `false` con 200001.
- [ ] **Step 2: Correr** los dos archivos. Esperado: FAIL.
- [ ] **Step 3: Implementar.** Orden fijo: validar, `marcarCobro`, cobrar, y soltar solo si es `3ds` o `rechazado`. Si el cobro salió pero falla la confirmación, `cobro_en` se queda, se avisa al equipo y se responde 202. En Parejas la marca va en la reserva 1. `origen` cumple `/^(tkn|ype)_(test|live)_[A-Za-z0-9]{8,64}$/`. Los avisos de `confirmar.mjs` que dicen «Mercado Pago» usan `nombrePasarela(r)`; con Mercado Pago el texto queda idéntico.
- [ ] **Step 4: Correr** esos archivos más `confirmar.test.mjs`, `confirmar-pareja.test.mjs` y `reservas.test.mjs`. Esperado: PASS.
- [ ] **Step 5: Commit** `Feature-Cobro único con Culqi`.

### Task 5: Avisos, devoluciones y cobros sin respuesta

**Files:**
- Create: `functions/api/reservas/webhook-culqi.js`
- Modify: `server/handlers/culqi.mjs`, `server/handlers/reservas.mjs` (`handleEstado`, `handleSaludAgenda`), `server/reservas/repo.mjs`
- Test: `server/handlers/culqi.test.mjs`

**Interfaces:**
- Consumes: `deps.culqi.obtenerCargo`, `deps.culqi.buscarCargo`, `reservas.cobro_en`.
- Produces: `handleWebhookCulqi(request, env, deps)`; `revisarCobro(deps, env, reserva): Promise<boolean>`; `revisarCobrosPendientes(deps, env): Promise<number>`; `repo.cobrosSinResolver(db, { antesDe, desde })`.

- [ ] **Step 1: Pruebas que fallan:**
  - Un aviso con un `chr_` consulta el cobro y confirma. Uno que dice «pagado» pero cuyo cobro consultado está rechazado no confirma nada.
  - Aviso repetido: un solo pago, un solo juego de correos.
  - Aviso sin `chr_` reconocible: 200 `ignorado`, sin consultar. Cobro sin `reserva_id`, de CulqiLink o de una reserva de Mercado Pago: 200 y no cambia nada. Si la consulta falla: 500, para que Culqi reintente.
  - Devolución total: la cita se cancela con «Culqi (devolución)». Parcial: sigue confirmada.
  - `revisarCobrosPendientes` toma los de más de 2 minutos y menos de 24 horas sin confirmar, y confirma el que aparece. Con Culqi apagado también corre.
- [ ] **Step 2: Correr** `node --test server/handlers/culqi.test.mjs`. Esperado: FAIL.
- [ ] **Step 3: Implementar.** El id se saca del cuerpo con `/\bchr_(test|live)_[A-Za-z0-9]{8,64}\b/`; el resto del aviso no se usa. `handleEstado` llama a `revisarCobro` con `sync=1` si la reserva tiene `cobro_en`. `handleSaludAgenda` (cada 15 min) corre `revisarCobrosPendientes` en segundo plano, sin poder hacer fallar su respuesta. `cobro_en` no se suelta solo: si nunca aparece un cobro, decide el equipo.
- [ ] **Step 4: Correr** ese archivo, `reservas.test.mjs` y `salud-agenda.test.mjs`. Esperado: PASS.
- [ ] **Step 5: Commit** `Feature-Avisos y devoluciones de Culqi`.

### Task 6: La página de pago

**Files:**
- Create: `src/scripts/pago-culqi.js`
- Modify: `src/scripts/reservar.js`, `src/pages/reservar/index.astro`, `src/pages/reservar/listo.astro`, `src/data/resumen-reserva.js`
- Test: `server/reservas/pago-culqi.test.mjs`, `server/reservas/reservar-navegador.test.mjs`

**Interfaces:**
- Consumes: respuestas de `/pagar` y `/cobrar-culqi` (tarea 4), `pasarela` en la vista (tarea 3).
- Produces: `pagarConCulqi({ reservaToken, datos, cargarScript, pedir })` → `{ estado: 'confirmada' | 'pagada_sin_hora' | 'revisando' | 'cerrada' | 'rechazada' | 'vencida' | 'error', mensaje }`.

- [ ] **Step 1: Pruebas que fallan** (con `CulqiCheckout` y `Culqi3DS` falsos):
  - Token → `cobrar-culqi` → `confirmada` lleva a `/reservar/listo/?r=…`.
  - `requiere_3ds` → `Culqi3DS.initAuthentication(origen)`; el mensaje con `parameters3DS` manda el segundo pedido. Un mensaje de otro `origin` se ignora.
  - Cerrar la ventana → `cerrada`: el botón se activa y no se pidió ningún cobro.
  - `rechazada` muestra el mensaje junto al botón y deja reintentar. `revisando` lleva a `/listo/` y no reactiva el botón. Falla de red en `cobrar-culqi` → `revisando`, nunca «intenta de nuevo».
  - `yape: false` → `paymentMethods` sin Yape.
  - Con `pasarela: 'mercadopago'` no se carga ningún script de Culqi. Con `'culqi'`, el botón dice «Pagar S/… con tarjeta o Yape» (o «con tarjeta») y en la página no se lee «Mercado Pago».
- [ ] **Step 2: Correr** los dos archivos. Esperado: FAIL.
- [ ] **Step 3: Implementar.** Scripts `https://js.culqi.com/checkout-js` y `https://3ds.culqi.com`, cargados al abrir el paso 4 de una reserva Culqi. `apartar` manda `k` si está en la dirección; `marcarUrl` ya conserva los otros parámetros. La espera del 3DS termina a los 10 minutos como `error`: sin 3DS completo no hubo cobro.
- [ ] **Step 4: Correr** los dos archivos y `npm run build`. Esperado: PASS y build sin errores.
- [ ] **Step 5: Commit** `Feature-Pago con Culqi en /reservar/`.

### Task 7: El panel

**Files:**
- Modify: `src/pages/panel/index.astro`, `src/scripts/panel-links-reserva.js`, `src/scripts/panel-reservas.js`, `server/handlers/equipo.mjs`, `server/handlers/equipo-links.mjs`
- Test: `server/handlers/equipo.test.mjs`, `server/handlers/equipo-links.test.mjs`, `server/reservas/links-reserva.test.mjs`

**Interfaces:**
- Consumes: `opciones.culqi`, `POST /api/equipo/links-pago`.

- [ ] **Step 1: Pruebas que fallan:** las filas de «Reservas» traen `pasarela`; los dos CSV llevan la columna «Pasarela» al final con `Culqi` o `Mercado Pago`, y vacía en transferencias y links de agenda.
- [ ] **Step 2: Correr** los tres archivos. Esperado: FAIL.
- [ ] **Step 3: Implementar.** Selector «Cobrar con: Mercado Pago / Culqi» bajo la forma de pago. Mercado Pago marcado siempre y al cambiar de plan. Oculto si `opciones.culqi` es `false`. Culqi desactivado en «Mensual automático», «Mensual, ya tiene cita» y la renovación, con la nota «Culqi: por ahora solo un pago». El link es el de siempre más `&k=…`. El mensaje de WhatsApp de Culqi omite «y si tienes cuenta de Mercado Pago entra con ella». Junto al monto se lee la pasarela, y «Neto sin dato: ver en …» usa la que corresponde.
- [ ] **Step 4: Correr** los tres archivos y `npm run build`. Esperado: PASS.
- [ ] **Step 5: Mirarlo** en local, en ancho de celular y de computadora, con Culqi encendido y apagado.
- [ ] **Step 6: Commit** `Feature-Elegir Culqi al generar un link`.

### Task 8: Textos legales, configuración y prueba completa

**Files:**
- Modify: `src/pages/privacidad.astro`, `src/pages/condiciones.astro`, `src/data/condiciones.js`, `wrangler.toml`, `CHANGELOG.md`, `DESARROLLO.md`

- [ ] **Step 1: Textos.** Privacidad: el pago se procesa en Mercado Pago o en Culqi según el link; Culqi recibe nombre, correo y teléfono de quien paga y datos del dispositivo para prevenir fraude. Condiciones, punto de pago: «en Mercado Pago o Culqi, con tarjeta o Yape». Subir `CONDICIONES_VERSION` y la versión de la política. Lo mensual sigue diciendo solo Mercado Pago.
- [ ] **Step 2: Configuración.** `CULQI_ABIERTO` en los dos bloques. En `DESARROLLO.md`: secretos, webhook (`/api/reservas/webhook-culqi`, eventos de cargos y devoluciones) y cómo apagar Culqi.
- [ ] **Step 3: Todas las pruebas**, repartidas en partes paralelas (`handlers`, `reservas`, resto), y `npm run build`. Esperado: 0 fallas.
- [ ] **Step 4: Pull request**, con migración `0040` y llaves de prueba en la versión de prueba. La migración se aplica después de que Joaquín lo autorice.
- [ ] **Step 5: Recorrido en la versión de prueba**, en celular y computadora: tarjeta aprobada, denegada, 3DS con desafío, Yape, Parejas, ventana cerrada y devolución. Avisar antes: la versión de prueba crea citas en el Google Calendar real, y se cancelan al terminar. Repetir un pago con Mercado Pago hasta su ventana.
- [ ] **Step 6: Publicar**, solo con OK explícito: migración `0040` en producción, unir, `npm run smoke -- https://www.ajlnutricion.com`. Culqi queda apagado.
- [ ] **Step 7: Encender**, con otro OK: llaves `live`, webhook en CulqiPanel, `CULQI_ABIERTO = "1"`, un pago real pequeño y su devolución. La prueba la hace alguien que no sea Alejandro ni desde su wifi.

## Fuera de esta entrega

Pago mensual, cancelar, penalidad y links «ya tiene cita» con Culqi (entrega 2). «Pagos rechazados» y «Por agendar» con Culqi (entrega 3).
