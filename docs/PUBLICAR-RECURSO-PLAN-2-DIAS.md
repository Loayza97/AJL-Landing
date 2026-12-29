# Publicar el recurso gratis «tu plan de 2 días»

Puesto al día el 29-dic-2026, **sin ejecutar**. Nada de esto se corre sin autorización escrita (ver `DESARROLLO.md`). Subir la rama a la vista previa, publicar y encender cada envío se autorizan por separado.

Rama: `alejandro/publicar-funnel`, un solo commit sobre `origin/main` `09f749b` (PR #28), **sin subir**.

## La migración 0039: leer antes de aplicar nada

Las 0031 a 0038 solo crean tablas y columnas. La **0039 borra**: elimina `personas` y las 6 tablas que colgaban de ella (`lista_clase`, `videollamadas`, `recurso_correos`, `recurso_secuencias`, `recurso_plan_dos_dias`, `recurso_precalificacion`) con sus filas, y las crea de nuevo con otra forma. También rehace `llamada_pasos` (conserva sus conteos) y le quita a `rastreo_eventos` la columna `manychat_id`.

- **Tiene candado.** Si una sola fila de esas tablas no es de prueba, falla antes de borrar nada. No se quita ni se rodea: si salta, hay datos reales y hace falta otra migración que los pase.
- **Va junto con este código y antes del primer registro real.** Este código no funciona sin ella y las versiones anteriores del recurso no funcionan con ella. En producción se aplican 0031 a 0039 de una vez y enseguida entra el merge.
- **La base de la vista previa es una sola para todas las ramas** (`ajl-reservas-preview`). Al aplicarla ahí se borran las pruebas del recurso y las ramas con el código anterior dejan de guardar pedidos. Avisar antes.
- **No se deshace.** Ver «Volver atrás».

## Lo que falta

Hecho: revisión del demo, textos, firmas de los correos y Política de Privacidad 1.18.

- [ ] Autorización para la vista previa y la prueba real (paso 2).
- [ ] Confirmar que las tablas de la 0039 bastan para publicar.
- [ ] Decidir qué se enciende el primer día. **Con todo apagado, `/videollamada/` igual acepta citas:** no mira el calendario, no confirma a la persona y, sin `AVISO_VIDEOLLAMADA_PARA`, nadie del equipo se entera. Tampoco sale el correo con el enlace del plan. No compartir el enlace hasta tenerlo encendido.
- [ ] Comprobar que `equipo@ajlnutricion.com` recibe correo y que el dominio está verificado en Resend.
- [ ] Comprobar qué secretos existen ya en producción: `AVISO_VIDEOLLAMADA_PARA` y `HUELLA_SECRETO`.
- [ ] Si se publica otro día, revisar la fecha «Última actualización» de la política.
- [ ] Prueba en un iPhone y en un Android.

## 1. Comprobar la rama en local

```bash
cd ~/AJL-Landing-publicar
git fetch origin && git log --oneline origin/main -1   # si ya no es 09f749b, rehacer la rama (abajo)
npm test
npm run build
```

Si `main` avanzó:

```bash
git switch -c <rama nueva> origin/main
git merge --squash alejandro/publicar-funnel   # en los conflictos, conservar lo publicado
npm test && npm run build && git commit
```

**No** usar `git restore --source=<rama> -- .`: copia el árbol entero y borra lo que `main` publicó después. Antes de subir, comprobar que el commit no trae notas internas, datos de personas ni secretos: el repositorio es público. Las ramas de trabajo no se suben.

### Demo local y checklist

Todo de mentira y en la Mac: base local aparte (`.wrangler/demo`), correos y calendario simulados, personas de ejemplo con correos `@demo.test`.

```bash
npm run demo              # compila si hace falta, prepara la base local, enciende y siembra
npm run demo:reiniciar    # con el demo encendido: vuelve los datos al inicio
npm run demo:recorrer     # recorre el checklist (-- --compu para computadora)
```

- Checklist: `http://localhost:8790/api/demo/probar`. Correos simulados: `http://localhost:8790/api/demo/correos`. Otro puerto: `DEMO_PUERTO`.
- Responde solo con `DEMO_LOCAL=encendido` **y** en una dirección local o del wifi. `DEMO_LOCAL` no se define nunca en Cloudflare.

## 2. Vista previa (publica en internet: necesita autorización)

**Ojo:** `wrangler.toml` deja los dos envíos de correo encendidos en la vista previa. Desde que se sube la rama, quien complete el formulario ahí recibe correos de verdad.

1. `git push -u origin alejandro/publicar-funnel`. Cloudflare arma `https://<rama>.ajl-landing.pages.dev`.
2. `npx wrangler d1 migrations apply ajl-reservas-preview --remote --env preview`. Tienen que salir hasta la 0039 con ✅.
3. Recorrer en el celular `/plan-2-dias/ig-story-prueba-AAMMDD` hasta `/mis-2-dias/…`, «Quiero mi plan», un menor de 18, `/dia/lucia/` y las otras 6, y `/baja/?t=…`. Todo queda marcado como prueba.
4. Con autorización: los correos a una dirección del equipo, y crear, cambiar y cancelar una videollamada en el calendario. Revisar la firma también en texto plano y que «Unirme a la videollamada» lleve al Meet del evento; si lo hace, `VIDEOLLAMADA_ENLACE` sobra. Cancelar las citas de prueba: también ocupan su horario.

## 3. Producción

En este orden. Las migraciones van **antes** del merge, porque si no, producción falla.

1. `npx wrangler d1 migrations apply ajl-reservas --remote`
   Debe aplicar `0031_rastreo_origen`, `0032_personas_recursos`, `0033_precalificacion`, `0034_correos_baja_borrado`, `0035_videollamadas_y_lista_clase`, `0036_reenvio_y_calendario`, `0037_llamada_directa_y_pasos`, `0038_manychat_id` y `0039_leads_y_capturas`. La 0039 borra y vuelve a crear las tablas del recurso, que en producción acaban de nacer vacías; reservas, pagos, guías y eventos no se tocan. Si alguna falla, no seguir con el merge.
2. Pull request a `main` y merge. Pasar la entrada «Pendiente de publicar» del `CHANGELOG.md` a publicada.
3. Esperar el despliegue: `npx wrangler pages deployment list --project-name ajl-landing --environment production`.
4. `npm run smoke -- https://www.ajlnutricion.com` → todo OK.
5. Etiqueta del nuevo default, si se pide.

### Variables (Cloudflare → `ajl-landing` → Configuración → Variables)

Arrancan **sin definir**, es decir, apagadas. Las que no son secretas se agregan en `[vars]` de `wrangler.toml`, una por vez y cada una con su autorización.

| Variable | Valor para encender | Qué hace |
|---|---|---|
| `DEMO_LOCAL` | **nunca** en Cloudflare | Solo para `npm run demo` |
| `CORREOS_RECURSOS` | `encendido` | Envía los correos del plan por Resend. `simulado`, solo local |
| `HUELLA_SECRETO` | secreto: un texto largo al azar, distinto en cada entorno | Enciende el aviso «ya pediste tu plan» y protege sus topes. Sin él, el aviso no aparece |
| `BORRADO_RECURSOS`, `BORRAR_MENORES` | sin definir | Bloqueados en el código: aunque se definan, no borran nada |
| `CORREOS_VIDEOLLAMADA` | `encendido` | Confirmación, cambio, cancelación y recordatorio. `simulado`, solo local |
| `AVISO_VIDEOLLAMADA_PARA` | secreto con UN solo correo | Aviso interno al agendar, cambiar o cancelar. No depende de `CORREOS_VIDEOLLAMADA`. Con más de una dirección no se envía nada |
| `VIDEOLLAMADA_ENLACE` | un enlace fijo de videollamada | Solo si no hay calendario: con él, manda el Meet de cada evento |
| `VIDEOLLAMADA_CALENDARIO` | `google` | Crea, mueve y borra el evento de cada videollamada y no ofrece las horas ocupadas. `simulado`, solo local |
| `VIDEOLLAMADA_CALENDAR_ID` | id del calendario de las videollamadas | Lo pide `VIDEOLLAMADA_CALENDARIO=google`. La cuenta de `GOOGLE_REFRESH_TOKEN` tiene que poder editarlo |
| `VIDEOLLAMADA_CALENDARIOS_BLOQUEO` | ids separados por coma | Opcional: solo se consultan para no ofrecer horas ocupadas. Si uno no responde, no se ofrece ninguna hora |

`RESEND_API_KEY` y `RESUMEN_TOKEN` ya existen, como secretos.

### Tarea programada (Worker `ajl-resumen-cron`)

Sin ella no salen los correos 1 a 7, el recordatorio a quien no terminó ni los de las videollamadas.

1. En `workers/resumen-cron/wrangler.toml`, quitar el `#` de `RECURSOS_URL`.
2. `npx wrangler deploy --config workers/resumen-cron/wrangler.toml`.
3. Cada 15 minutos llama a `correos` y `videollamadas`, y a las 8:00 de Lima a `borrado`, que hoy solo cuenta.

### Encender los correos

1. Con `CORREOS_RECURSOS = "encendido"`, una persona del equipo recorre `/plan-2-dias/` con un correo propio. El correo 0 debe llegar en uno o dos minutos. Comprobar remitente, asunto, firma, «Ver mi plan» y «date de baja aquí».
2. Ver lo enviado:
   `npx wrangler d1 execute ajl-reservas --remote --command "SELECT numero, modo, estado, enviado_en FROM recurso_correos ORDER BY id DESC LIMIT 20"`
3. Si algo sale mal, sacar la variable y publicar: se apaga en el siguiente despliegue. Lo ya enviado no se repite.

## 4. Cómo funciona

- **Una sola serie de correos por persona**, reconocida por el mismo correo o el mismo WhatsApp (últimos 9 dígitos). Cada pedido recibe además su correo con el enlace, con tope de 3 por dirección en 24 horas. Hora de la serie: `HORA_ENVIO_LIMA` en `server/recursos/correos.mjs`.
- **Calculadora a medias:** a las 2 horas sale un recordatorio que retoma donde quedó.
- **Videollamadas:** horario, topes, descanso y anticipación viven en `AGENDA` (`src/data/videollamada.js`). Una pendiente por persona. Un menor no agenda.
- **Calendario:** al agendar se crea el evento con su Meet y se invita a la persona, que ve solo un título con su primer nombre y un texto fijo. Si el calendario falla al agendar, la cita no queda; al cambiar, queda la hora de antes; al cancelar, se cancela igual y queda `calendario_pendiente = 1` para borrar el evento a mano. No ejecutar `scripts/google-oauth.mjs` sin querer cambiar las credenciales de la agenda de reservas.
- **Sin su enlace personal**, `/quiero-mi-plan/` y `/videollamada/` llevan a la portada del plan con un aviso.
- **Pasos de la videollamada:** `npx wrangler d1 execute ajl-reservas --remote --command "SELECT paso, desde, COUNT(*) FROM llamada_pasos WHERE prueba = 0 GROUP BY 1, 2"`. Todavía no están en el panel.

Pendientes técnicos sin bloqueo: mostrar esos pasos en el panel, una prueba de concurrencia del descanso al cambiar una cita, y escuchar los rebotes de Resend.

## 5. Enlace y origen

`https://www.ajlnutricion.com/plan-2-dias/ig-story-plan-AAMMDD`, con la forma `canal-tipo-palabra-fecha` (ver `docs/utms.md`). Un enlace por story.

Para probar que el origen llega al panel:

1. Con un aparato del equipo (`?equipo=1`): en «Enlaces vistos» aparece como prueba.
2. Con uno que no sea del equipo y datos propios: la fila de ese origen suma 1 en «visitas», «empezaron» y «dejaron datos». Después, borrar ese registro a mano.
3. En la base:
   `npx wrangler d1 execute ajl-reservas --remote --command "SELECT origen, estado, prueba, creado_en FROM capturas ORDER BY id DESC LIMIT 5"`

Una compra en la web con el mismo correo o WhatsApp en los 60 días siguientes se atribuye a ese origen.

## 6. Volver atrás

- **La web:** Cloudflare → Workers y Pages → `ajl-landing` → Despliegues → el anterior → «Rollback to this deployment». Con git, `git revert` del merge en `main`, sin `--force`.
- **Los correos:** sacar `CORREOS_RECURSOS`, o quitar `RECURSOS_URL` del Worker y volver a desplegarlo.
- **Las migraciones:** no se deshacen. La web sin el recurso no usa ninguna de esas tablas, así que volver a ella funciona. Volver a una versión del recurso anterior a la 0039 **no** funciona.
