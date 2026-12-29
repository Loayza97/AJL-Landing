# Cómo trabajar en este repo

Web de AJL Nutrición: **https://www.ajlnutricion.com**, con reserva y pago en línea, panel del equipo (`/panel/`) y links de agenda (`/agenda/`).

## Stack

| Pieza | Tecnología | Dónde |
|---|---|---|
| Páginas | Astro 4 (sitio estático) | `src/pages/`, `src/components/`, `src/styles/` |
| JS del navegador | JavaScript sin frameworks | `src/scripts/` |
| API | Cloudflare Pages Functions | `functions/api/` (cada archivo es una ruta `/api/...`) |
| Lógica del servidor | Módulos `.mjs` que llaman las Functions | `server/` (handlers, reservas, agenda, equipo, suscripciones) |
| Base principal | Cloudflare D1: `ajl-reservas` (producción), `ajl-reservas-preview` (prueba) | Migraciones en `db/d1/` |
| Base secundaria | Supabase: newsletter, reclamos, códigos de descuento, conversiones | `db/*.sql` |
| Calendario | Google Calendar API (OAuth) | `server/reservas/google.mjs`, `scripts/google-oauth.mjs` |
| Pagos | Mercado Pago (pagos y suscripciones) | `server/reservas/mercadopago.mjs` |
| Pagos | Culqi (con link del panel) | `server/pagos/culqi.mjs`, `server/handlers/culqi.mjs`; mensual: `server/pagos/culqi-mensual.mjs`, `server/suscripciones/culqi.mjs`, `server/handlers/suscripciones-culqi.mjs` |
| Correos | Resend | `server/correo.mjs` |
| Tareas programadas (resumen, respaldo, revisión de agenda y de cobros) | Worker con cron; se despliega aparte: `npx wrangler deploy --config workers/resumen-cron/wrangler.toml` | `workers/resumen-cron/` |

Colores y letra de la web pública (opción D, 20-dic-2026): un solo archivo, `src/styles/tokens.css`. La letra (Poppins) se sirve desde `public/fuentes/`. Un componente no escribe colores sueltos: usa esas variables.

Datos del negocio que la web muestra (precios, nutricionistas, condiciones, contacto): `src/data/`. Los horarios de atención no están ahí: ver «Cómo se cambia la agenda».

## Requisitos

Node 22.5 o más.

```
npm install
npm test        # 518+ pruebas (node:test, server/**/*.test.mjs)
npm run build   # build de Astro a dist/
npx wrangler login
```

## Despliegue

No hay comando de despliegue. **Cloudflare Pages publica solo con cada push:**

| Rama | Se publica en |
|---|---|
| `reservas-pago` | https://reservas-pago.ajl-landing.pages.dev (versión de prueba) |
| `main` | https://www.ajlnutricion.com (producción) |

Ver el estado: `npx wrangler pages deployment list --project-name ajl-landing --environment production`

## Flujo de trabajo

1. Trabajar en `reservas-pago`.
2. `npm test` y `npm run build` sin errores.
3. Anotar el cambio visible en `CHANGELOG.md`, en «Pendiente de publicar».
4. Push a `reservas-pago` y probar en la versión de prueba.
5. **Solo con aprobación de Joaquín o Alejandro** (cualquiera de los dos basta): merge a `main` y push. Mover la entrada del CHANGELOG a una sección «AAAA-MM-DD · publicado».
6. Verificar producción: `npm run smoke -- https://www.ajlnutricion.com` (debe dar todo OK).

### Si el cambio toca la base (D1)

1. Nueva migración en `db/d1/000N_descripcion.sql`.
2. Aplicarla en prueba: `npx wrangler d1 migrations apply ajl-reservas-preview --remote --env preview`
3. Aplicarla en producción **antes** del merge a `main` (si no, producción falla): `npx wrangler d1 migrations apply ajl-reservas --remote`

## Cómo se cambia la agenda

Cuándo vende horas la web se cambia en el panel, pestaña **«Disponibilidad»** (`/panel/#disponibilidad`), sin código ni publicación: lo guardado vale al momento. Puede hacerlo cualquiera que entre al panel, y queda en «Historial de cambios» quién y cuándo. (Rige desde que se publique la pestaña: ver «Puesta en marcha de Disponibilidad».)

- **Un día:** tocar el día en el mes. Por nutri: si viene, modalidad, horas y «+ otro tramo ese día», para ese día, un rango o todos esos días de la semana. Para el equipo: horario del consultorio, almuerzo, tope y cerrar el día.
- **Todas las semanas:** tarjeta «Todas las semanas». «Editar» (consultorio, almuerzo y topes) o «editar horario» (semana tipo de una nutri, también cada dos semanas), con «Vale desde». Un cambio de un día manda sobre la semana.
- Antes de guardar se muestran las citas que quedan fuera. Guardar no las mueve, no las cancela y no avisa a nadie.
- «Deshacer» sale justo después de guardar. El historial no tiene botón de deshacer: más tarde, se vuelve a cambiar el día.
- Los cambios de un día de una nutri, cerrar un día y cambiar el consultorio ese día crean en Google un evento de día entero «… (panel)» (solo en producción). Es solo un aviso: se cambia desde el panel, no en Google. Los eventos **con hora** puestos a mano en Google siguen bloqueando como siempre.
- Siguen en el código: una sola cita presencial a la vez, y los datos del equipo (nombre, apodos, foto, color, perfil) en `src/data/nutricionistas.js`.
- Dónde vive: tablas `disp_*` de D1 (`db/d1/0023_disponibilidad.sql`). Si no se pueden leer, la web no muestra horas y `salud-agenda` avisa.
- Pruebas: los horarios de antes quedan solo en `server/reservas/config-prueba.mjs` y en la siembra SQL. La prueba de oro (`foto-horas.test.mjs`) compara la siembra con la foto de lo que vendía el código; `fixtures/horas-antes.json` no se edita ni se regenera.

## Puesta en marcha de Disponibilidad (una sola vez)

En este orden. Cada push, despliegue o comando `--remote` pide su permiso (ver «Flujo de trabajo»).

La versión de prueba usa el Google Calendar real, con una base distinta. Por eso solo producción escribe en el calendario desde la pestaña, y hacen falta las dos cosas: la variable `DISPONIBILIDAD_CALENDARIO = "1"`, declarada solo en `[vars]` de `wrangler.toml` (nunca en `[env.preview.vars]`; con cualquier otro valor está apagada), **y** que el pedido llegue a `www.ajlnutricion.com` o `ajlnutricion.com`. En local `wrangler pages dev` lee `[vars]` (las de producción), así que la variable está prendida; igual no escribe, porque `localhost`, `127.0.0.1` y cualquier `*.pages.dev` quedan fuera (sin pedido, tampoco). El cron llama a `salud-agenda` en `https://www.ajlnutricion.com`, así que reintenta los avisos. En la prueba se puede guardar y deshacer en cualquier fecha: no se crea, cambia ni borra ningún evento de aviso (no se pueden ver ahí; se comprueban en producción) y la migración de eventos solo deja pedir la lista (`aplicar: false`). Las reservas de prueba siguen creando citas reales (ver «Cuidados»).

- [ ] **1. Comparar la siembra de `0023` con lo que venda `main` ese día.** Es una copia del 28-nov-2026 (`main` en `625195b`); desde entonces pudieron cambiar horarios, topes o fechas sin tope.
  `git fetch origin && git log -p 625195b..origin/main -- src/data/nutricionistas.js server/reservas/constantes.mjs server/reservas/disponibilidad.mjs server/reservas/repo.mjs server/agenda/repo.mjs db/d1`
  Si cambió algo: actualizar la siembra y `config-prueba.mjs` antes de aplicar `0023` en cualquier base, y resolver el choque con las constantes que ya no existen. Si `main` ya usa el número `0023`, renombrar la migración. Una migración ya aplicada no se vuelve a correr: lo que cambie después se corrige desde el panel.
- [ ] **2. Versión de prueba.**
  - `npx wrangler d1 migrations apply ajl-reservas-preview --remote --env preview`, **antes** del push. Solo agrega tablas: el código que ya está en la prueba no las lee y sigue igual. Si se aplica después, la prueba no vende ninguna hora hasta aplicarla.
  - Con permiso, llevar la rama a `reservas-pago` y hacer push (`npm test` y `npm run build` en verde).
  - `npm run smoke -- https://reservas-pago.ajl-landing.pages.dev` y comprobar que `/reservar/` muestra horas (el smoke no consulta horas).
  - El equipo prueba los dos casos de éxito del spec y «Deshacer».
  - **Un guardado grande:** en un día de una nutri, «Del … al …» con 30 fechas; guardar y confirmar que se guarda (luego «Deshacer»). Va todo o nada en una sola tanda de D1, y no está comprobado cuánto aguanta el plan gratis. Si falla, bajar `MAX_CAMBIOS` (`server/handlers/equipo-disponibilidad.mjs`) antes de producción y volver a probar.
- [ ] **3. Comprobar a mano la API de Google en un calendario de prueba** (no el de citas), porque las pruebas usan un Google falso:
  - insertar un evento con el `id` de uno ya borrado responde 409;
  - borrar un evento ya borrado responde 410;
  - borrar con la cabecera `If-Match` se respeta: con un `etag` viejo responde 412 y no borra;
  - listar con `singleEvents=false`, `timeMin` a más de 400 días y sin `timeMax` devuelve las series que empezaron antes de esa fecha y siguen después.
- [ ] **4. Producción, con el OK de Alejandro o de Joaquín.**
  - Revisar qué más se publica: `git log --oneline origin/main..origin/reservas-pago` y «Pendiente de publicar» del CHANGELOG.
  - Anotar el **CPU p99 de `/api/reservas/horas`** en Cloudflare (Workers y Pages → `ajl-landing` → métricas de Functions, CPU time; filtrar por esa ruta si el panel lo deja) antes de publicar. La cuenta está en el plan gratis (10 ms de CPU por pedido).
  - `npx wrangler d1 migrations apply ajl-reservas --remote`, **antes** del merge y el push (solo agrega tablas: el código publicado no las lee; sin ellas, el código nuevo no vende ninguna hora).
  - Merge a `main` y push.
  - Esperar a que el despliegue salga activo: `npx wrangler pages deployment list --project-name ajl-landing --environment production`
  - `npm run smoke -- https://www.ajlnutricion.com` y comprobar que `/reservar/` muestra horas.
  - Volver a mirar el CPU p99 de `/api/reservas/horas` en Cloudflare unas horas después y compararlo con el anotado. Si sube cerca del límite o aparecen errores 1102, avisar antes de seguir.
  - Comprobar los avisos del calendario, con el panel abierto en `https://www.ajlnutricion.com/panel/` (desde `*.pages.dev` no se escriben): guardar un cambio de un día en una fecha lejana, ver el evento «(panel)» en Google, tocar «Deshacer» y ver que desaparece. Si no aparece, revisar que `DISPONIBILIDAD_CALENDARIO` esté en el despliegue. La pestaña dice «Versión de prueba: no se escriben avisos en el calendario.» cuando no los escribe.
- [ ] **5. Confirmar que el Worker `ajl-resumen-cron` desplegado llama a `salud-agenda` cada 15 min.** De eso depende el reintento de los avisos del calendario (fuera de eso, solo se reintenta al guardar o abrir el mes). En Cloudflare → Workers y Pages → `ajl-resumen-cron`: disparador `*/15 * * * *` y variable `SALUD_URL`. Para verlo correr: `npx wrangler tail --config workers/resumen-cron/wrangler.toml`. Si no coincide con `workers/resumen-cron/`, volver a desplegarlo: `npx wrangler deploy --config workers/resumen-cron/wrangler.toml`
- [ ] **6. Migrar los eventos de Google, en producción.** La corre un súper usuario (`EQUIPO_ADMINS`), con la sesión abierta en `https://www.ajlnutricion.com/panel/`, desde la consola del navegador. Antes, anotar el resultado del paso 7.

  Primero, **pedir la lista** (solo lee):

  ```js
  // Con un error (403, 409, 422, 503, o un 1102 de Cloudflare, que llega como página HTML) muestra el código HTTP y el texto, sin romperse.
  var pedirMigracion = async (cuerpo) => {
    var r = await fetch('/api/equipo/disponibilidad/migrar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
    var texto = await r.text();
    var datos = null;
    try { datos = JSON.parse(texto); } catch (e) { datos = null; }
    if (!r.ok || !datos) console.warn('HTTP ' + r.status + ':', datos ? (datos.error || datos) : texto.slice(0, 500));
    return Object.assign({ status: r.status }, datos || { ok: false, texto: texto });
  };
  var lista = await pedirMigracion({ aplicar: false });
  if (lista.eventos) {
    console.table(lista.eventos.map((e) => ({ titulo: e.titulo, desde: e.desde, hasta: e.hasta, horas: e.horas, accion: e.accion, borrar: e.borrar, seVuelve: e.seVuelve.join(' / '), motivo: e.motivo })));
    console.log(lista.frases, lista.problemas, lista.aBorrar, lista.corridas);
    console.log('huella de esta lista:', lista.huella);
  }
  ```

  **Mostrar la lista a Alejandro.** Aplicar solo con su OK a **esa** lista: borra eventos reales de Google y no se puede deshacer. Con el OK, copiar la huella de la lista aprobada, pegarla entre las comillas y recién entonces **aplicar**:

  ```js
  var huellaAprobada = ''; // pegar aquí la huella de la lista que Alejandro aprobó; vacía, no se aplica nada
  var res = await pedirMigracion({ aplicar: true, huella: huellaAprobada });
  console.log(res); // res.status dice cómo terminó; si res.quedan > 0: pedir otra lista, mostrarla y aplicar con su huella nueva
  ```

  - Antes tiene que estar publicada la variable `DISPONIBILIDAD_CALENDARIO = "1"` de producción (va con el merge del paso 4), y la consola tiene que ser la de `https://www.ajlnutricion.com/panel/`: sin la variable o desde otro dominio (`*.pages.dev`, local), `aplicar: true` responde 403 sin guardar ni borrar nada.
  - `aplicar: false` solo lee. Comprobar que termina: la cuenta tiene un límite de CPU por llamada en Workers. Si responde 1102 o 503, volver a llamar; correrlo justo antes de aplicar.
  - Guardar la lista aprobada (`copy(JSON.stringify(lista, null, 2))` la deja en el portapapeles): hace falta si hay que volver atrás.
  - Revisar la lista con Alejandro. Ojo con los eventos de día completo que solo nombran a una nutri (por ejemplo, un cumpleaños): hoy la sacan ese día, así que se convierten en «no viene» **y se borran de Google**.
  - Con `problemas` no se aplica nada (422): arreglar esos eventos en Google (una serie que se repite, pasarla al horario semanal) y pedir otra lista. Un 409 dice que la lista cambió: pedirla de nuevo.
  - Repetir mientras queden eventos (`quedan` mayor que 0). El lote de la migración no se puede deshacer desde el panel.
  - Un cambio de un día **congela las horas de ese día**: un «solo virtual» convertido guarda las horas que la nutri tenía, y un cambio posterior de su semana no toca esa fecha.
  - Desde aquí los eventos de día completo con palabras clave ya no cuentan: avisar al equipo que feriados y ausencias se ponen en el panel. Si más adelante se vuelve a correr, la lista puede traer eventos nuevos: revisarla igual.
- [ ] **7. Comprobar el jueves 17-dic de Nico:** por video hay horas, presencial no. Repetir con `modalidad=presencial`:
  `curl 'https://www.ajlnutricion.com/api/reservas/horas?desde=2026-12-17&dias=1&modalidad=video&producto=constancia&duracion=1&nutricionista=nico'`
  Sin horas en las dos modalidades puede ser que el día esté lleno: mirarlo en el panel. Si esa fecha ya pasó, usar otra de la lista del paso 6.

**Si hay que volver atrás** (publicada ya la pestaña): el código anterior no conoce el panel. Ignora los cambios guardados en D1 y lee los avisos «(panel)» como palabras clave: «Cerrado (panel)» cierra el día, y uno que nombra a una nutri («… no viene», «… solo video …», «… 9–11») **la saca ese día entero**. Además, después del paso 6 vendería los días cuyos eventos ya se borraron. Antes del rollback, o justo después:

1. Buscar «(panel)» en el Google Calendar y anotar qué dice cada evento de hoy en adelante.
2. Borrar esos eventos y volver a escribirlos como entendía el código anterior: «feriado», «<nutri> no viene» o «<nutri> solo virtual» de día completo. Unas horas distintas se resuelven con un evento con hora que ocupe lo que no se atiende.
3. Volver a poner en Google, de hoy en adelante, los cierres, ausencias y bloqueos que el paso 6 convirtió (salen de la lista guardada en ese paso). La semana tipo y los topes cambiados en el panel no dejan aviso: pasarlos al código que se publique.
4. Revisar en `/reservar/` los días tocados. Al volver a publicar la pestaña, los avisos borrados a mano no se vuelven a crear.

## Versionado: cómo volver a una versión

- **Tag `default`** = la versión base de producción (`237508e`, 02-nov-2026, antes de Cyber Wow). No se mueve. Es a lo que se vuelve si algo sale mal.
- **Default actual (Alejandro, 07-dic-2026): tag `default-2026-12-07`** = producción justo antes de Navidad (`042c3b1`, con el Plan Parejas). Es el diseño al que se vuelve cuando termine la campaña. La campaña se apaga sin git: `NAVIDAD = false` en `src/data/temporada.js`, commit y push a `main`. La versión de Navidad queda en el tag `navidad-2026-12-07`.
- **Tags con fecha** marcan cada versión publicada en `main` que merece volver a ella: `<nombre>-AAAA-MM-DD`, por ejemplo `cyber-wow-2026-11-02`. Se crean sobre el commit que queda en `main`, justo después de publicar:
  `git tag -a cyber-wow-2026-11-02 <commit> -m "qué es" && git push origin cyber-wow-2026-11-02`.
  Un tag no se mueve ni se borra; si hace falta otra versión, se crea otro con otra fecha.
- Con la pestaña «Disponibilidad» publicada, leer antes «Si hay que volver atrás» (en «Puesta en marcha de Disponibilidad»).
- **Volver rápido (producción):** Cloudflare → Workers y Pages → `ajl-landing` → Despliegues → el despliegue anterior → «Rollback to this deployment». Es instantáneo, pero no deshace migraciones de D1 ni cambios de secretos.
- **Volver desde git:** `git checkout default` para ver el código; para publicarlo, hacer un commit nuevo en `main` con ese contenido (por ejemplo `git revert` del merge), sin `--force`.
- Ver qué hay: `git tag -n` lista los tags con su descripción.

## Secretos

El repo es **público**: nada secreto en el código ni en `wrangler.toml`.

- Variables de texto (no secretas): en `wrangler.toml`, `[vars]` para producción y `[env.preview.vars]` para prueba. No se heredan entre sí.
- Secretos: solo con `npx wrangler pages secret put NOMBRE --project-name ajl-landing` (agregar `--env preview` para la versión de prueba). **Nunca** editar la tabla de variables en el panel de Cloudflare, porque deja los secretos vacíos.
- Secretos que usa el código: `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `RESEND_API_KEY`, `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `GOOGLE_CALENDAR_ID`, `EQUIPO_EMAILS`, `EQUIPO_ADMINS`, `CORREOS_EQUIPO`, `RESUMEN_TOKEN`, `HUELLA_SECRETO`, `CULQI_PUBLIC_KEY`, `CULQI_SECRET_KEY`.
- Los cambios de variables o secretos aplican recién en el siguiente despliegue.

## Culqi

- El equipo lo elige en «Generar link de reserva»; el link lleva un código (`&k=…`). Sin ese código, todo sigue en Mercado Pago. Diseño: `docs/superpowers/specs/2026-12-29-culqi-design.md`.
- **Encender y apagar:** `CULQI_ABIERTO` en `wrangler.toml` (`"1"` encendido, cualquier otro valor apagado) y las dos llaves como secretos. En la versión de prueba van las llaves `test`; en producción, las `live`. Aplica en el siguiente despliegue. Apagado, el panel no lo ofrece y los links de Culqi ya enviados dicen que escriban por WhatsApp: no pasan solos a Mercado Pago. Los avisos y devoluciones de pagos ya hechos siguen entrando mientras las llaves estén cargadas: no borrarlas al apagar.
- **Aviso (webhook):** en CulqiPanel, `https://www.ajlnutricion.com/api/reservas/webhook-culqi` con los eventos de cargos, de devoluciones y de suscripciones. El contenido no se cree: se toma el número del cargo y se le pregunta a Culqi.
- **«Pago con Culqi por revisar»** (correo al equipo): Culqi no respondió y no se sabe si cobró. La web lo busca cada 15 minutos por 24 horas y no deja pagar de nuevo esa reserva. Si en CulqiPanel el cobro no existe, el paciente tiene que recibir un link nuevo.
- **Mensual:** Culqi guarda la tarjeta, cobra cada mes y corta al llegar a los cobros del plan. Los ids de Culqi (`pln_`, `sxn_`, `chr_`) van en las columnas `mp_*` de `suscripciones`; la columna `pasarela` dice de quién son. Todo lo que le hable a la pasarela sobre una suscripción que ya existe pasa por `conPasarela` (`server/pagos/pasarela.mjs`). Cada 15 minutos se revisan los intentos sin respuesta y las suscripciones cuya fecha de cobro ya pasó. Con una tarjeta rechazada, Culqi deja la suscripción viva para reintentar: la web la cancela antes de dejar probar otra.
- **Probar la API con llaves de prueba:** `node --env-file=.dev.vars scripts/culqi-prueba.mjs`. Se niega a correr con llaves `live`.
- Tarjetas de prueba: `4111 1111 1111 1111`, 09/30, 123 (aprobada); `4456 5300 0000 1096`, 07/30, 111 con el correo `review@culqi.com` (pide código del banco: 1234); `4000 0200 0000 0000`, 10/30, 354 (denegada); Yape `900 000 001` con cualquier código.

## Cuidados

- **La versión de prueba usa el Google Calendar real.** Una reserva de prueba crea una cita de verdad: borrarla después.
- Mercado Pago de prueba también cobra de verdad si se paga.
- En local, `wrangler pages dev` lee las `[vars]` de producción (con `DISPONIBILIDAD_CALENDARIO = "1"`). La pestaña «Disponibilidad» igual no escribe en el calendario: solo lo hace un pedido a `www.ajlnutricion.com` o `ajlnutricion.com`. Poner `DISPONIBILIDAD_CALENDARIO=0` en `.dev.vars` es una segunda llave, no hace falta.
- Lo que hace el código de medición (píxel, conversiones, cookies) y lo que dice `src/pages/privacidad.astro` tienen que coincidir. Si cambia uno, cambia el otro.
- Las condiciones del servicio están en `src/pages/condiciones.astro` y en el resumen `src/data/condiciones.js`. Si cambia el texto, subir `CONDICIONES_VERSION`.
- Correo del negocio para herramientas: `ajlnutricion@gmail.com`.
- Las carpetas `02-comercial/`, `04-automatizaciones/`, `infografias/`, `api/` y `vercel.json` son de la etapa anterior (Vercel) y no forman parte de la web actual.
