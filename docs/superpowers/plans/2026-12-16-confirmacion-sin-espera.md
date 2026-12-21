# Confirmación sin espera del pago mensual · plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que quien paga mensual vea su cita confirmada (con Meet) apenas Mercado Pago autoriza la suscripción, sin esperar el primer cobro; que el equipo sepa si ese cobro sale rechazado o no llega; y que la pantalla final tenga un solo botón, «Termina tu registro aquí».

**Architecture:** la confirmación que hoy dispara el primer cobro (`confirmarConPago`) se parte en dos: registrar y validar el pago, y confirmar la hora (`confirmarHora`). Un preapproval `authorized` llama a `confirmarHora` sin pago, desde el webhook, el regreso a `/reservar/listo/` y el respaldo por plan. El aviso «sin primer cobro» vive en un módulo nuevo y usa `sync_estado` (sin migración). La pantalla final pasa a un módulo puro, `src/scripts/listo.js`, que se puede probar.

**Tech Stack:** Cloudflare Pages Functions (`.mjs`), D1 (SQLite; en pruebas `d1DePrueba`), Astro 4, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-16-confirmacion-sin-espera-design.md`

## Global Constraints

- Texto del botón, exacto: **«Termina tu registro aquí»**.
- Se quitan «Agregar a Google Calendar» y «Otro calendario (Apple, Outlook)» de la pantalla; `/api/reservas/ics` se queda.
- Nota que sigue: «Te enviamos la invitación y la confirmación a tu correo».
- Pago completo: sin cambios (confirmar, rechazo, «No completaste el pago»). Precios, planes, retención y penalidades: sin cambios.
- La reserva nunca se cancela sola por un cobro fallido.
- Sin migraciones de D1 ni secretos nuevos.
- `npm test` y `npm run build` en verde. CHANGELOG en «Pendiente de publicar».

## Decisiones de quien construye (van al reporte y al PR)

1. **Dónde se confirma:** `confirmarSiAutorizada(deps, env, s, p)` en `server/suscripciones/procesar.mjs`, llamada desde `procesarPreapproval` (webhook y regreso con `preapproval_id`) y `sincronizarSuscripcion` (regreso con `sync=1`). Confirma solo si el preapproval está `authorized`, es de la suscripción vigente (no de un plan reemplazado ni de un link viejo) y la reserva sigue en `apartada`, `pagando` o `expirada`.
2. **«Ni otro correo»:** al llegar el primer cobro no se repite nada de la confirmación (evento, correo de cita al paciente, «Nueva reserva web», aviso «Nueva cita»). Sí salen los correos propios del cobro, como hoy: el recibo al paciente (trae «Cancelar mi plan», y la pantalla promete «Te llega un recibo con cada cobro») y «Suscripción nueva» al equipo, que ahora además dice que el cobro entró.
3. **Plazo del aviso «no llegó»: 1 h** desde que la web vio la autorización. Dato: 24 de 24 primeros cobros desde el 01-oct-2026 llegaron entre 0,6 y 15,9 min después de abrir el pago (22 en ≤10 min). 1 h es casi 4 veces el máximo visto; la revisión corre cada 15 min, así que el aviso sale entre 60 y 75 min después. Se puede reservar el mismo día, así que un plazo largo (24 h) llegaría tarde.
4. **Canal:** `avisarFijas` (Romina, Irene, Alejandro), el mismo de «Cobro fallido» y «Suscripción nueva», con el formato `correoEquipoAlerta`. Un solo aviso por suscripción (rechazo, cancelación o «no llegó», el primero que pase).
5. **Correo al equipo de la reserva:** si se confirma sin cobro, dice «pago mensual autorizado» en vez de «Reserva pagada» y pide emitir el comprobante cuando llegue «Suscripción nueva».
6. **Mensaje de WhatsApp:** conserva el comienzo de hoy («Hola, acabo de reservar mi primera sesión en la web»), que es lo que el equipo ya ve de quien compró, y agrega «y quiero terminar mi registro».

## Review Focus

- El webhook del cobro llega antes que el del preapproval: confirma el pago como siempre; la autorización después no hace nada.
- El paciente prueba otra tarjeta (otro preapproval del mismo plan): el autorizado confirma; nada se confirma dos veces.
- Dos caminos a la vez (webhook y página): un solo evento y una sola tanda de correos (lo garantiza el UPDATE de `confirmarReserva`/`confirmarPareja`).
- Un preapproval de un link viejo (>24 h después del plan) autorizado: no confirma a nadie.
- Una suscripción hecha desde el panel (sin reserva): no pasa nada.

---

### Task 1: confirmar la reserva mensual al quedar `authorized`

**Files:**
- Modify: `server/reservas/confirmar.mjs` (partir `confirmarConPago`; `finalizarConfirmacion` y `finalizarPareja` calculan `porCobrar`)
- Modify: `server/reservas/correos.mjs` (`correoEquipoConfirmada` con `porCobrar`)
- Modify: `server/suscripciones/procesar.mjs` (`confirmarSiAutorizada`; llamadas en `procesarPreapproval` y `sincronizarSuscripcion`)
- Modify: `server/handlers/reservas.mjs` (`handleEstado`: con `preapproval_id` válido, `procesarPreapproval` directo)
- Test: `server/suscripciones/confirmar-autorizada.test.mjs` (nuevo)

**Interfaces:**
- Produces: `confirmarAutorizada(deps, env, r) -> { estado }` en `confirmar.mjs`; `confirmarSiAutorizada(deps, env, s, p) -> { estado } | null` en `procesar.mjs`; `correoEquipoConfirmada({ ..., porCobrar })`.
- Consumes (Task 2): `marcarAutorizada(db, susId, ahora)` de `server/suscripciones/sin-cobro.mjs`; en esta tarea se crea el módulo con esa sola función.

- [ ] **Step 1: pruebas que fallan** (`confirmar-autorizada.test.mjs`, con el `armar`/`reservaMensual` de `procesar.test.mjs`):
  - `autorizada por webhook: confirma, crea el evento con Meet y manda los correos de la cita sin esperar el cobro` → `procesarPreapproval(d, env, 'pre1')` con `pre1 = { status: 'authorized', preapproval_plan_id: 'plan1' }`: reserva `confirmada`, 1 evento, 1 «Tu primera sesión», 1 «Nueva reserva web» con «pago mensual autorizado», 1 «Nueva cita»; `cobros_aprobados` 0; sin «Recibimos tu pago».
  - `llega después el primer cobro: registra el pago y no repite evento ni correos de la cita` → luego `procesarCobro(d, env, 'a1')`: sigue 1 evento, 1 «Tu primera sesión», 1 «Nueva reserva web», 1 «Nueva cita»; `pagos` tiene `p1` `approved`; 1 recibo y 1 «Suscripción nueva».
  - `preapproval pendiente: no confirma` → `status: 'pending'`: reserva sigue `pagando`, 0 eventos.
  - `hora ocupada mientras pagaba: pagada_sin_hora y correo para elegir otra; el cobro después no cambia nada`.
  - `Parejas: la autorización confirma las dos citas, un evento por persona y la compra con el link para cancelar; el cobro no repite`.
  - `link viejo autorizado (más de 24 h después del plan): no confirma`.
  - `estado con preapproval_id autorizado: la página recibe confirmada en el primer sondeo` y `estado con sync=1 y un preapproval autorizado del plan, sin cobros: confirmada` (vía `handleEstado`).
  - `webhook subscription_preapproval firmado: confirma` (vía `handleWebhookMp`).
- [ ] **Step 2:** `node --test server/suscripciones/confirmar-autorizada.test.mjs` → FAIL.
- [ ] **Step 3:** implementar. `confirmarHora(deps, env, r, pareja)` es el tramo de `confirmarConPago` que va de la revisión de la pareja al `finalizarConfirmacion`; `confirmarConPago` y `confirmarAutorizada` la llaman. `porCobrar` = mensual y la suscripción con `cobros_aprobados === 0`.
- [ ] **Step 4:** `npm test` → todo en verde (las pruebas viejas del primer cobro siguen pasando).
- [ ] **Step 5:** commit `Feature-Confirmación del pago mensual al autorizar`.

### Task 2: aviso al equipo si el primer cobro sale rechazado o no llega

**Files:**
- Create: `server/suscripciones/sin-cobro.mjs`
- Modify: `server/suscripciones/procesar.mjs` (rechazo en `procesarCobro`; cancelación en `procesarPreapproval`)
- Modify: `server/suscripciones/revision.mjs` (llamar `revisarSinCobro` después de los cobros, con `quedaCupo`)
- Test: `server/suscripciones/sin-cobro.test.mjs` (nuevo)

**Interfaces:**
- Produces: `HORAS_SIN_COBRO = 1`; `marcarAutorizada(db, susId, ahora)`; `avisarSinCobro(deps, env, susId, { motivo: 'rechazado'|'cancelada'|'no_llego', detalle }) -> boolean`; `revisarSinCobro(deps, env, { cobradas: Set<string>, quedaCupo }) -> number`.
- Claves en `sync_estado`: `sus_autorizada:<id>` (ISO de la primera vez que se vio autorizada) y `sus_sin_cobro:<id>` (aviso tomado).

- [ ] **Step 1: pruebas que fallan:**
  - `primer cobro rechazado de una cita confirmada al autorizar: un aviso al equipo con el motivo; la cita sigue confirmada` (repetido: sigue 1).
  - `suscripción cancelada en Mercado Pago antes del primer cobro: un aviso; la cita no se cancela`.
  - `no llega el primer cobro: sin aviso a los 59 min, un aviso a los 61, y no se repite`.
  - `Mercado Pago ya marca un cobro (lista de vigentes): no avisa en esa vuelta`.
  - `reserva pagada con su cobro (flujo normal): nunca avisa`.
  - `revisarCobros llama a la revisión sin cobro` (integración, asunto «Cita confirmada sin primer cobro»).
- [ ] **Step 2:** correr → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** `npm test` → verde.
- [ ] **Step 5:** commit `Feature-Aviso al equipo si el primer cobro mensual no entra`.

### Task 3: pantalla de confirmación con un solo botón

**Files:**
- Create: `src/scripts/listo.js` (puro: `mensajeRegistro(d)`, `enlaceRegistro(d)`, `htmlConfirmada(d, { esPareja })`)
- Modify: `src/pages/reservar/listo.astro` (usa el módulo; texto del respaldo mensual)
- Test: `server/reservas/listo-pantalla.test.mjs` (nuevo)

- [ ] **Step 1: pruebas que fallan:** individual completo, individual mensual y Parejas: exactamente un `<a class="rs-btn`, con texto «Termina tu registro aquí», `href` a `wa.me/51912846283` con el mensaje; sin «Google Calendar», sin «/api/reservas/ics», sin «Otro calendario»; se queda «Te enviamos la invitación y la confirmación a tu correo» (Parejas: «Cada uno recibe en su correo…»); mensual muestra «al mes» y la nota de recibos; los nombres van escapados.
- [ ] **Step 2:** correr → FAIL.
- [ ] **Step 3:** implementar; `listo.astro` sigue agregando `nodoDonde` y `nodoRequisitos` donde hoy.
- [ ] **Step 4:** `npm test` y `npm run build` → verde.
- [ ] **Step 5:** commit `Feature-Pantalla de confirmación con un solo botón`.

### Task 4: CHANGELOG, push y vista previa

- [ ] «Pendiente de publicar» en `CHANGELOG.md`; commit con el plan y el spec.
- [ ] `git push origin confirmacion-sin-espera`; URL con `npx wrangler pages deployment list --project-name ajl-landing`.
- [ ] `npm run smoke -- <url>` y revisar `/reservar/listo/` en la vista previa. No se prueba un pago mensual real (cobra plata real; reglas de `CLAUDE.md`).
