# Rastreo del origen (página de guías) · Plan de construcción

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Saber de qué video o enlace llega cada persona que deja sus datos en la página de guías o reserva en la web, y unirlo con sus compras.

**Architecture:** Cada enlace lleva un «origen» (`canal-tipo-palabra-aammdd`) en la ruta. Reglas fijas de `public/_redirects` lo pasan a `?o=`. El `Layout` lo guarda en la pestaña (sessionStorage) con su hora de llegada. La página nueva `/guia/` guarda cada paso del formulario en D1 junto con el origen. La reserva guarda el origen en un `UPDATE` aparte. El panel lee todo desde una página propia, `/panel/guias/`.

**Tech Stack:** Astro 4 estático, Cloudflare Pages Functions, D1 (SQLite), pruebas con `node --test` y `d1DePrueba()`.

**Spec:** diseño interno del proyecto (fuera de este repo). Este plan copia lo que hace falta para construir.

## Global Constraints

- Origen válido: `^[a-z][a-z0-9]*(-[a-z0-9]+)*$`, de 2 a 64 caracteres. Inválido = se ignora, nunca rompe nada.
- Traducción de UTM sin origen: `utm_source`, `utm_medium`, `utm_campaign` presentes, unidos con guion, en minúsculas, lo que no sea `[a-z0-9]` se vuelve guion, guiones repetidos se juntan y se recortan los extremos; si no queda forma válida, sin origen.
- Topes diarios (día UTC): 10.000 eventos y 1.000 registros nuevos (2.000 hasta el 29-dic-2026). Pasado el tope no se escribe nada.
- Prueba = el pedido no llegó a `www.ajlnutricion.com` / `ajlnutricion.com`, o el aparato está marcado `ajl_equipo_guia=1` (cookie puesta por `?equipo=1`).
- Cookie del aparato: `ajl_guia`, 365 días, HttpOnly, Secure, SameSite=Lax, Path=/. En la base solo su hash.
- El servidor nunca devuelve correo ni teléfono; a un aparato reconocido solo el primer nombre.
- El enlace del archivo sale solo con registro completo o aparato reconocido.
- Campo trampa lleno: responde bien, entrega el enlace, no guarda nada.
- Ventana de atribución 60 días; la compra va al último origen antes del pago; también se muestra el primero (sin ventana).
- Compra en la web = reserva `confirmada` o `pagada_sin_hora` con `link_id IS NULL`, una por `COALESCE(pareja_id, id)`; fecha y monto del primer cobro aprobado (`pagos` o `suscripcion_cobros`).
- Textos de la página en español, tal como figuran en las tareas. No se crea ninguna frase de WhatsApp nueva.
- Ninguna prueba depende de `NAVIDAD`.
- Nada privado en el repo (sin cifras del negocio ni nombres).

## Review Focus

1. Origen con texto sin resolver de ManyChat (`{{cuf_1}}`) o con mayúsculas: sin origen, la guía sale igual.
2. La base falla o el tope se alcanza a mitad del formulario: la página ofrece WhatsApp, nadie se queda sin camino.
3. La migración aún no está en producción y llega una reserva con origen: la hora se aparta igual.
4. Una persona con dos registros y una compra: la compra cuenta una vez; el otro origen va en «También pasó por».
5. Nombre con una fórmula (`=HYPERLINK(...)`) en la descarga: sale como texto.

---

### Task 1: Migración 0028

**Files:** Create `db/d1/0031_rastreo_origen.sql` · Test `server/rastreo/migracion.test.mjs`

- [ ] Test: las tablas `guias`, `rastreo_eventos`, `guia_registros`, `rastreo_dia` existen; `reservas` tiene `origen` y `origen_en`; `rastreo_eventos.evento` rechaza un valor fuera de `visita|guia_no_encontrada|guia_abierta|taller|whatsapp`; `guia_registros (visita, guia_id)` es único.
- [ ] SQL: tablas de la sección 6.4 del diseño; índice `rastreo_eventos_creado (creado_en)`; índices `guia_registros_whatsapp`, `guia_registros_email`, `guia_registros_dispositivo`.
- [ ] `npm test` verde.

### Task 2: Origen (validar y traducir)

**Files:** Create `src/data/origen.js` · Test `server/rastreo/origen.test.mjs`

**Produces:** `origenValido(s): string|null`, `origenDeUtm({source, medium, campaign}): string|null`, `ORIGEN_RE`.

### Task 3: Reglas de dirección

**Files:** Modify `public/_redirects` · Test `server/rastreo/redirects.test.mjs` (lee el archivo y comprueba orden y forma de las reglas con un emparejador mínimo).

Reglas, específicas antes que generales, con y sin barra final:
```
/guia/:guia/:origen   /guia/?g=:guia&o=:origen   302
/guia/:guia           /guia/?g=:guia             302
/v/:origen/reservar/:plan/:meses/mensual   /reservar/?plan=:plan&meses=:meses&forma=mensual&o=:origen 302
/v/:origen/reservar/:plan/:meses   /reservar/?plan=:plan&meses=:meses&o=:origen 302
/v/:origen/reservar/:plan   /reservar/?plan=:plan&o=:origen 302
/v/:origen/*   /:splat?o=:origen 302
/v/:origen     /?o=:origen 302
```

### Task 4: Eventos (`/api/rastreo`) y topes

**Files:** Create `server/rastreo/topes.mjs`, `server/handlers/rastreo.mjs`, `functions/api/rastreo.js` · Tests `server/rastreo/topes.test.mjs`, `server/handlers/rastreo.test.mjs`

**Produces:** `esPrueba(request): boolean`, `reservarCupo(db, dia, campo, tope): Promise<boolean>`, `anotarEvento(db, request, ahora, {visita, evento, origen, guia_id, pagina, detalle}): Promise<boolean>`, `handleRastreo(request, env, deps)` (POST `{visita, evento: 'visita'|'whatsapp'|'guia_abierta'|'taller', origen, pagina, detalle}` → 204; 400 si no; robots → 204 sin escribir).

### Task 5: Guías (`/api/guia`)

**Files:** Create `server/rastreo/guias.mjs`, `server/handlers/guia.mjs`, `functions/api/guia.js` · Test `server/handlers/guia.test.mjs`

**Produces:** `handleGuia(request, env, deps)`:
- `GET ?g=&v=&o=&oe=` → `{ok, guia:{id,titulo,promesa}|null, reconocido:{nombre}|null, prueba}`; anota `visita` (si hay origen) o `guia_no_encontrada`.
- `POST {accion:'paso', visita, g, o, oe, paso:'nombre'|'email'|'whatsapp'|'respuestas', valor, novedades, trampa}` → `{ok, enlace?}`.
- `POST {accion:'abrir', visita, g, o, oe}` con cookie → nueva fila completa copiada y `{ok, enlace}`.
- `POST {accion:'salir'}` → borra la cookie.
- `POST {accion:'taller', visita, g}` → `quiere_taller = 1` y evento `taller`.
Validación propia: nombre `NOMBRE` (2–60, letras), correo `EMAIL`, WhatsApp con `telefonoCompleto` de `src/data/telefono.js`; Perú: 9 dígitos que empiezan en 9.

### Task 6: Página `/guia/`

**Files:** Create `src/pages/guia/index.astro`, `src/scripts/guia.js`, `src/data/taller.js` · Modify `src/layouts/Layout.astro` (prop `medicionMinima`: sin Clarity, sin píxel, sin aviso de cookies; scripts del `<head>`: quitar `mcp_token`, guardar origen; script nuevo `src/scripts/rastreo.js` para visita y WhatsApp).

### Task 7: Origen en la reserva

**Files:** Modify `src/scripts/reservar.js`, `server/handlers/reservas.mjs`, `server/reservas/repo.mjs` · Test en `server/handlers/reservas.test.mjs`

**Produces:** `guardarOrigenReserva(db, ids, origen, origenEn): Promise<void>` (UPDATE aparte, en try/catch).

### Task 8: Panel · guías y armador de enlaces

**Files:** Create `src/pages/panel/guias.astro`, `src/scripts/panel-guias.js`, `server/handlers/equipo-guias.mjs`, `functions/api/equipo/guias.js` · Test `server/handlers/equipo-guias.test.mjs`

### Task 9: Panel · resultados, enlaces vistos, personas

**Files:** Create `server/rastreo/resultados.mjs`, `server/handlers/equipo-origen.mjs`, `functions/api/equipo/origen.js`, `functions/api/equipo/origen-csv.js` · Tests `server/rastreo/resultados.test.mjs`, `server/handlers/equipo-origen.test.mjs`

### Task 10: Borrado a plazo

**Files:** Modify `server/rastreo/guias.mjs` (`purgarGuias(db, ahora)`), llamado en segundo plano desde `/api/guia` · Test.

### Task 11: Política 1.12 y documentos

**Files:** Modify `public/privacidad/index.html`, `docs/utms.md`, `CHANGELOG.md`, `scripts/smoke-api.mjs`.

### Task 12: Vista previa

`npm test` · `npm run build` · migración en `ajl-reservas-preview` · push de `rastreo-origen` · `npm run smoke -- https://rastreo-origen.ajl-landing.pages.dev reservas-pago.ajl-landing.pages.dev` · comprobar cada regla de 6.2.
