# Pestaña «Disponibilidad» del panel · diseño

Fecha: 2026-11-27 · Pedido de Alejandro · Rama `reservas-pago`

Estado (10-dic-2026): está en `main` y la base de producción tiene su configuración desde el 30-nov (lote `siembra-2026-11`). La rama `disponibilidad-panel` se borró el 10-dic (etiqueta `archivo/disponibilidad-panel-2026-11-28`); el robot de la siguiente cita que venía en ella sigue sin publicar en el PR #4. Estado anterior (28-nov): construido en la rama, sin publicar ni probar con Google real. Falta la puesta en marcha: ver «Puesta en marcha de Disponibilidad» en `DESARROLLO.md`.

## Problema

Hoy la disponibilidad está repartida entre el código y Google Calendar:

- **Semana de cada nutri:** `ventanas`, `cadaDosSemanas` y `aperturas` en `src/data/nutricionistas.js`.
- **Consultorio y almuerzo:** `HORARIO_CLINICA` y `HORA_ALMUERZO` en `server/reservas/disponibilidad.mjs`.
- **Topes:** `TOPE_MINUTOS`, `TOPE_NUTRI_MINUTOS` y, en `main`, `SIN_TOPE_FECHAS` en `server/reservas/constantes.mjs`. También están en SQL: `TOPE_NUTRI_SQL` en `server/reservas/repo.mjs` y `topeMinutosDia` en `server/agenda/repo.mjs`.
- **Cambios de un día:** eventos de día completo en Google Calendar con palabras clave («Nico solo virtual», «… no viene», «feriado», «cerrado», el apodo de la nutri), que lee `ausenciasDelDia`.

Cada cambio necesita a Alejandro, a Claude Code y una publicación a `main` que tarda unos 5 minutos. En noviembre de 2026 pasó con:
- la apertura de Jussara del 12-nov;
- los topes del 19-nov;
- «sin tope» el 28-nov;
- «Paola solo virtual» el 27-nov.

Las palabras clave fallan solas. Un error de tipeo no hace nada, y «Nico viene» no significa lo mismo que «Nico no viene».

## Objetivo

Romi, Irene y cualquiera con acceso al panel cambian la disponibilidad desde una pestaña «Disponibilidad», sin código ni publicación. Ven cada día cuántas horas puede vender todavía la web y qué citas deja fuera un cambio antes de guardarlo.

**Éxito 1.** Romi abre el sábado 5 y deja a Paola solo por video de 10:00 a 16:00, «solo el sáb 5». Antes de guardar:
- ve «Al guardar, el sáb 5 la web ofrecerá a Paola solo por video, de 10:00 a 16:00»;
- ve la cita que queda fuera con sus acciones.

Guarda. `/api/reservas/horas` deja de ofrecer a Paola en presencial ese día y le ofrece video solo de 10 a 16. El día queda marcado «1 por reprogramar» hasta resolverla, y el historial dice «Romi».

**Éxito 2.** Irene cambia el viernes de Nico a 11:00–18:00 «desde el vie 11-dic». La web lo aplica desde esa fecha y no antes. Nadie toca código.

## Decisiones de Alejandro (26 y 27-nov-2026)

1. **Los cambios de un día se hacen solo en el panel.** Se deja de usar el arreglo de las palabras clave en eventos de día completo. Para la transición, ver «Puesta en marcha».
2. **Todos los que entran al panel pueden editar todo**, salvo las reglas que viven en el código (punto 4). Queda registrado quién y cuándo, como en «Editar cita».
3. **Qué se edita:**
   - **Para todas las semanas:**
     - el horario del consultorio;
     - la semana tipo de cada nutri: tramos, modalidad y si va cada semana o cada dos semanas desde una fecha;
     - los topes del equipo y de cada nutri, de lunes a viernes y del sábado. El de cada nutri es un solo valor para todas, como hoy.
   - **Un día, por nutri:** no viene, solo video, solo presencial, otras horas, y un segundo tramo («horas extra»).
   - **Un día, para todo el equipo:**
     - cerrar el día (feriado);
     - cambiar el horario del consultorio o el tope ese día, incluida la opción «sin tope»;
     - abrir el almuerzo. Por defecto el almuerzo sigue bloqueado.
4. **Queda en el código:** una sola cita presencial a la vez, por el consultorio único.
5. **Se muestran las horas agendadas.**
6. **El número grande de cada día es lo que la web todavía puede vender** («quedan 3 h») y lo calcula el mismo motor de la web. Ver «El número “quedan”».
7. **Vista principal:** grilla de mes tipo Google Calendar, con 7 columnas y 5 semanas, junto al cajón del día. Se aprobó el 27-nov con la maqueta v6. La fila por nutri (v5) quedó descartada.
8. **Dónde viven los datos:**
   - la semana tipo, el consultorio, los topes y los cambios de un día pasan a D1;
   - los eventos con hora puestos a mano en Google, como un «bloqueo» de 9:30 a 20:00 o «Pago Dev Coach», siguen bloqueando como hoy.

Decididas el 28-nov-2026:

9. **Los cambios de un día también se ven en el Google Calendar del equipo,** como evento de aviso. La web no lo cuenta al calcular horas. Ver «Aviso en Google Calendar».
10. **El panel nunca borra eventos de Google por su cuenta.** Los bloqueos de día entero del 8, 9 y 25-dic pasan a feriados del panel en la puesta en marcha, con el OK de Alejandro a la lista. Desde entonces, los feriados se hacen en el panel.
11. **Nadie recibe avisos automáticos** cuando una nutri no viene o se cierra un día con citas. El panel muestra las citas que quedan fuera, cada una con su botón de WhatsApp, y el día queda marcado «N por reprogramar».

## Enfoques considerados

**Dónde viven los datos.** Se eligió A.

| | Enfoque | A favor | En contra |
|---|---|---|---|
| **A** | **D1:** configuración por fecha de vigencia y cambios de un día como filas | Una sola fuente para la web, los links, «Editar cita» y el robot. Historial y deshacer salen de las filas. Se edita al instante. | Migración y una lectura de base más por consulta. |
| B | El panel escribe eventos con palabras clave en Google Calendar | Casi sin cambios en el motor. | Sigue la parte frágil (texto libre). No sirve para tramos, topes ni consultorio. Depende de la API de Google para cada lectura. |
| C | El panel edita un archivo de configuración que se publica | Revisión en git. | Se vuelve a publicar en cada cambio y el problema no se resuelve. |

**Vista.** Alejandro eligió A.

| | Enfoque | A favor | En contra |
|---|---|---|---|
| **A** | **Grilla de mes (v6)** | Celdas de unos 160 px, todo con letra de 12 px o más y se lee sin leyenda. Romi ya conoce esta forma por Google Calendar. | Cuesta más seguir a una sola nutri en todo el mes; las casillas por nutri lo cubren. |
| B | Fila por nutri y columna por día (v5) | Se compara a una nutri a lo largo del mes. | Columnas de 23 px. |
| C | Una nutri a la vez | — | No muestra al equipo, y el tope del equipo es el que frena la venta todos los días de diciembre. |

## Pantalla (maqueta v6)

La maqueta contiene horas agendadas reales, por eso está fuera de este repositorio público. Alejandro la tiene en `ailab/02-comercial/agenda-pago-web/disponibilidad-panel/`: `maqueta-v6.html` y `captura-v6-1440.png`. Lo que sigue la describe entera.

### Vista principal

**Arriba:**
- el selector de vista con solo «Mes» (ver «No es parte de esto»);
- una casilla por nutri (punto de color y nombre) para mostrarla u ocultarla;
- a la derecha, «Hoy», las flechas de mes y «Diciembre 2026».

**La grilla:** lunes a domingo, desde el lunes de la semana del día 1 hasta completar la semana del último día. En diciembre de 2026 son 5 filas, del 30-nov al 3-ene. El domingo es una columna angosta que dice «cerrado».

**Cada día muestra:**
- **Arriba:** el número y, a la derecha, «quedan X h».
- **Una línea por nutri que viene:** punto de color, nombre, su horario ese día y las horas que ya tiene agendadas. Si es solo video, lleva una «V» con fondo azul. Si es un cambio de solo ese día, la «V» lleva una esquina negra. Las nutris van siempre en el mismo orden (Nico, Paola, Jussara, Paolo), así cada una cae en la misma línea todos los días. Si una nutri no aparece, ese día no viene.
- **Abajo:** «X de Y h agendadas».

**Colores y marcas:**
- **Ámbar** (`#FFF4E5` y `#5C4A1F`): días con 1 h o menos por vender.
- **Lleno:** «lleno» en tinta, para 0 h.
- **Rayado:** días bloqueados, con «bloqueado» y «Google Calendar · tramo · quién».
- **Rojo** (`#FDECEC` y `#7A1F1F`): solo cuando alguien tiene que hacer algo. Por ejemplo, «3 citas de Jussara dentro del bloqueo» o «1 por reprogramar».
- **Días de otro mes:** el número en gris y vacíos si no hay datos.
- **Día abierto en el cajón:** borde de tinta de 3 px.

**Leyenda:** una línea por significado.

**Tarjeta «Todas las semanas»:**
- **«El consultorio»:** horario por día, almuerzo, topes y «Fijo: una sola cita presencial a la vez», con el botón «Editar».
- **«Horario de cada nutri»:** su semana resumida en una línea, por ejemplo «Lun, mar y jue 11–20 · vie 11–20 solo video · mié 11–20 y sáb 9–18, cada dos semanas», con el botón «editar horario».

**«Historial de cambios»:** plegable. Cada cambio dice quién, cuándo y qué, en una frase.

Con nutris ocultas, «quedan» sigue contando a todo el equipo y el pie lo dice: «incluye a las ocultas».

### Cajón del día (al tocar un día)

**Encabezado:** «Sábado 5 de diciembre», y debajo «quedan 1 h para vender · 7 de 8 h agendadas».

**«El consultorio ese día»:** una fila por cosa, cada una con su botón.
- Horario, con «cambiar».
- Almuerzo 13:00–14:00 bloqueado, con «abrir ese día».
- Tope del equipo, con «cambiar». Ahí adentro va «sin tope».
- Cuando el tope del equipo es lo que frena, un aviso ámbar lo dice: «aunque Paola tenga 3,5 h libres, la web solo puede vender 1 h más».
- «Cerrar el sáb 5…»: botón rojo de contorno.

**«Cada nutri ese día»:** las que vienen, plegadas («Nico 9–18 · 3 de 5 h», con «editar»). Al abrir una:
- Viene / No viene.
- Desde y Hasta, en listas de 30 en 30 minutos. No se usa `<input type="time">` porque toma el formato de cada laptop y mostraba «04:00 PM».
- «+ otro tramo ese día».
- Modalidad: Pres. y video / Solo video / Solo pres.
- «¿Para cuándo?»: «Solo el sáb 5», «Del sáb 5 al…» o «Todos los sábados». El último es un cambio de su semana tipo con vigencia desde esa fecha.
- «Volver a su horario de los sábados»: borra el cambio de ese día.

Al final, «+ Agregar a una nutri que ese día no viene».

**Antes de guardar:**
- **Vista previa** en dorado pálido y en futuro: «Al guardar, …».
- **Si alguna cita confirmada queda fuera,** una caja roja: «1 cita queda fuera de su nuevo horario». Debajo, una fila por cita (hora · modalidad · paciente) con tres botones:
  - **Abrir cita:** abre el «Editar cita» de hoy.
  - **WhatsApp:** enlace con el teléfono de la cita.
  - **Pasar a video:** solo si la nutri sigue disponible por video a esa hora.

**Pie fijo al fondo del cajón:** «Guardar» (o «Guardar y dejar N citas por reprogramar») y «Descartar».

### Otros estados (dibujados en la maqueta)

- **A · Semana tipo de una nutri** (desde «editar horario»):
  - una fila por día de la semana, con tramos, «+ otro tramo», modalidad y «Se repite» (cada semana, o cada dos semanas desde una fecha, mostrando las próximas fechas);
  - «Vale desde» con fecha;
  - una vista previa que cuenta las citas que quedan fuera dentro de lo que ya está agendado;
  - Guardar y Descartar.
- **B · Día bloqueado desde Google Calendar:** solo lectura. Muestra:
  - el evento («bloqueo» 9:30–20:00, puesto por Romi) y si hay citas ese día;
  - la línea «Mientras siga en el calendario, la web no ofrece ese tramo a nadie. Para abrirlo, quítalo en Google Calendar.»

  La maqueta todavía muestra el botón «Pasar a feriado del panel». Ese botón quedó descartado el 28-nov (decisión 10).
- **C · Cerrar el día:** confirmación dentro del cajón, sin ventana aparte. Dice «¿Cerrar el jueves 24 de diciembre?» y cuenta las citas. Si hay citas, las lista como en la caja roja.
- **D · Después de guardar:**
  - «Guardado. Ya está en la web.» con «Deshacer»;
  - el día en el mes con «1 por reprogramar» mientras siga la cita fuera;
  - «Último cambio: Irene, hace 1 min».

### Reglas de diseño (de `src/styles/panel.css`)

- Colores del panel: tinta `#111`, gris `#6B6B6B`, línea `#E4E4E4`, dorado `#C9A24B`, dorado pálido `#F8F3E6`, chip `#F3EBD8`/`#5A4512`, video `#E4ECF7`/`#1D3F6E`.
- Botón secundario de 40 px de alto como mínimo; principal dorado de 44 px.
- Letra Montserrat, nunca menor a 12 px.
- Un color por nutri solo en el punto, nunca en el nombre (el naranja y el verde no dan contraste): Nico `#2F6FB0`, Paola `#B0487A`, Jussara `#3F8F5A` y Paolo `#C9822B`. Van junto a los datos de cada nutri en el código.
- Decimales con coma («1,5»), como el resto del panel (`panel-suscripciones.js`).
- Foco visible en todo lo que se toca. Botones, casillas, `fieldset` y `legend` reales. `aria-live` en la vista previa y en la caja de citas fuera.

## El motor

- **`horasLibres` sigue siendo una función pura.** Deja de leer constantes de módulo para lo que se vuelve editable. Recibe, para cada fecha:
  - las ventanas de cada nutri ya resueltas (semana tipo vigente más el cambio de ese día);
  - el horario del consultorio;
  - si el almuerzo está abierto;
  - los topes, con «sin tope» incluido.

  Las reglas de cruce, margen, consultorio único, eventos con hora y reparto por carga no cambian.
- **Un solo cargador** (`cargarDisponibilidad(db, desde, hasta)` o equivalente) arma esa configuración desde D1. Lo usan todos los que hoy importan `src/data/nutricionistas.js` o las constantes:
  - `server/reservas/deps.mjs` y `server/equipo/deps.mjs`;
  - `server/handlers/reservas.mjs`, `agenda.mjs` y `equipo-editar.mjs`;
  - `server/reservas/confirmar.mjs`;
  - `server/agenda/repo.mjs` y `server/reservas/repo.mjs` (los topes en SQL);
  - `src/scripts/panel-reservas.js` (la lista de nutris de «Editar cita»).
- **Los topes en SQL** (`TOPE_NUTRI_SQL` y el tope del equipo en `agenda/repo.mjs`) deben usar el mismo tope de esa fecha que el motor, «sin tope» incluido. Si no, el motor ofrece una hora que la base después rechaza, o al revés.
- **En `src/data/nutricionistas.js` quedan los datos que no son de disponibilidad:** id, nombre, apodos, foto, tema, perfil y color.
- **«Editar cita» del panel** sigue sin tope, pero respeta la disponibilidad nueva, porque usa el mismo motor.

### Cómo se combinan

- **Precedencia, de lo más específico a lo más general:**
  1. el cambio de un día de esa nutri;
  2. el cambio de un día del equipo (cerrado, horario del consultorio, almuerzo o tope);
  3. la semana tipo de esa nutri;
  4. el horario del consultorio de todas las semanas.
- **Semana tipo: una versión por nutri y por día de la semana.** Lo mismo para el consultorio por día y para cada tope. Para una fecha manda la versión con el «vale desde» más reciente que no pase esa fecha, sin importar el orden en que se guardaron.

  Así, si Irene cambia los viernes de Nico «desde el vie 11-dic» y al día siguiente Romi cambia sus lunes «desde el lun 7-dic», no se pisan.

  Si alguien guarda un cambio con fecha anterior a otro ya programado para el mismo día de la semana, el editor avisa antes: «Los viernes de Nico ya tienen un cambio desde el vie 11-dic. Este vale del 7 al 10-dic; desde el 11 manda el otro.»
- **«Todos los sábados» respeta la alternancia** de quien viene cada dos semanas (Nico, Paolo). En ese caso el botón dice «Sus sábados desde el sáb 5». La alternancia se cambia en la semana tipo.
- **Cambio de un día:**
  - reemplaza lo de esa fecha: los tramos de esa nutri, su modalidad o su ausencia;
  - para el equipo: cerrado, horario del consultorio, almuerzo abierto o tope;
  - «Del sáb 5 al…» guarda un cambio por fecha, todos con el mismo identificador de lote, así «Deshacer» los quita juntos.
- **El consultorio frente a los tramos:**
  - los tramos de la semana tipo se recortan al horario del consultorio, como hoy las `ventanas`;
  - un tramo presencial de un solo día que queda fuera de ese horario abre el consultorio para esa nutri ese día, como hoy las `aperturas`. El editor lo avisa junto al campo: «El consultorio abre a las 9:00: ese día abrirá antes para Paola.»
- **Cerrar el día:**
  - cierra para todas;
  - si ese día ya había cambios de alguna nutri, la confirmación los lista y se anulan con el cierre («Deshacer» los devuelve);
  - con el día cerrado, «Abrir solo para una nutri…» guarda un cambio de un día de esa nutri. Ese cambio manda sobre el cierre (precedencia 1) y se ve en la celda.
- **Topes:**
  - el tope por nutri sigue siendo un solo valor para todas, de lunes a viernes y el sábado, como hoy;
  - un día se puede cambiar el tope del equipo;
  - «sin tope» quita los dos topes ese día, el del equipo y el de cada nutri, igual que `SIN_TOPE_FECHAS` en `main`. Como esa constante todavía no está en `reservas-pago`, primero se trae `main` a la rama.
- **«Solo presencial» es nuevo:** ese día no se ofrece por video. Hoy, quien atiende presencial siempre se ofrece también por video.

### El número «quedan»

Son los minutos que la web todavía podría vender ese día, en horas:

```
mín( tope del equipo − agendado del equipo,
     Σ por nutri  mín( su tope − lo suyo agendado, sus minutos libres ) )
```

- Los minutos libres se cuentan en pasos de 30 minutos, con las mismas reglas del motor: su ventana, el consultorio si solo atiende presencial, el almuerzo, el cambio del día, los eventos con hora y sus citas.
- «Agendado» suma las citas de la web y de los links, como el tope de hoy. Los eventos puestos a mano no suman.
- La regla del consultorio único no entra en la cuenta, salvo en un día «solo presencial». Por eso el número puede pasarse un poco, y el detalle del cajón lo dice.
- Días pasados: solo se muestra lo agendado.
- Días más allá de la ventana de venta (`HASTA_DIAS`, 42): se muestra «quedan» con la nota de cuándo empieza a venderse.
- Para el mes en pantalla basta con tres lecturas: una de reservas del rango, una de configuración y una de eventos de Google, que `/horas` ya trae. El cálculo es en memoria.

### Citas que quedan fuera

Una cita `confirmada` futura queda fuera si su hora ya no cabe en la disponibilidad vigente:
- por un cambio guardado;
- por un evento con hora de Google, como las 3 citas de Jussara del 9-dic dentro del «BLOQUEO».

Se calculan al leer. No se guardan: el día deja de marcarse en cuanto se reprograma la cita, se cancela o se deshace el cambio. Guardar nunca mueve ni cancela citas por su cuenta.

## Aviso en Google Calendar

- **Cada cambio de un día** crea un evento de día entero en el calendario de citas por cada fecha que toca:
  - de una nutri, por ejemplo «Paola · solo video 10–16 (panel)», «Nico no viene (panel)» o «Jussara · horas extra 9–11 (panel)»;
  - del equipo, por ejemplo «Cerrado (panel)».

  Los cambios de la semana tipo, de los topes y del almuerzo no crean eventos.
- **Llevan una marca privada** (`extendedProperties.private`, por ejemplo `origen: panel-disponibilidad`) para que el motor los ignore. El motor revisa la marca antes de leer el título, porque mientras dure la transición sigue leyendo palabras clave como «cerrado» y «no viene».
- **Al deshacer o reemplazar un cambio,** su evento se borra o se actualiza.
- **D1 manda.** Si Google falla, el cambio queda guardado igual y el evento se reintenta, con un mecanismo como el de `sincronizar.mjs`. El panel muestra «Aviso en el calendario pendiente» hasta que se escriba.

## Guardar, deshacer e historial

- Un `POST` por guardado. El servidor:
  1. comprueba el acceso al panel;
  2. valida;
  3. recalcula las citas fuera;
  4. escribe todo en una sola transacción.

  Si mientras tanto alguien guardó otro cambio sobre el mismo día y la misma nutri, responde 409 con «Alguien acaba de cambiar este día. Vuelve a abrirlo.»
- **Nada se borra físicamente.** Cada fila lleva quién la creó y cuándo, y quién la anuló y cuándo. «Deshacer» anula lo que creó ese guardado y reactiva lo que reemplazó. El historial se arma con esas filas.
- La migración nueva va en `db/d1/` con el número que siga (hoy la última es la `0020`).

## Puesta en marcha

1. La migración siembra D1 con los valores actuales, exactos:
   - las ventanas y la alternancia de cada nutri;
   - `HORARIO_CLINICA` y `HORA_ALMUERZO`;
   - los topes, `SIN_TOPE_FECHAS` y las `aperturas` futuras.
2. **Prueba de oro:** `/horas` para los próximos 42 días, las dos modalidades, cada nutri y cada producto, da exactamente lo mismo antes y después. Sin eso no se publica.
3. Se pasan al panel, con una sola lista que Alejandro aprueba antes:
   - los eventos de día completo con palabras clave que vienen («Nico solo virtual» del 3, 17, 24 y 31-dic, y los que haya ese día) se vuelven cambios de un día;
   - los bloqueos de día entero (8-dic «bloqueo» 9:30–20:00, 9-dic «BLOQUEO» 8:00–20:00 y 25-dic «bloqueo» 9:00–20:00, y los que haya ese día) se vuelven días cerrados.

   Cada evento convertido se borra de Google en ese mismo paso. A cambio se crea su evento de aviso.
4. Recién entonces el motor deja de leer las palabras clave de día completo. Los eventos con hora siguen como hoy, «solo virtual» con hora incluido.
5. **Si la configuración no se puede leer de D1,** `/horas` responde con error y avisa al equipo (como `salud-agenda.mjs`). No vende con reglas viejas.
6. Se publica en `reservas-pago`, Romi e Irene lo prueban con la D1 de prueba, y pasa a `main` con el OK de Alejandro o de Joaquín.

## Qué tiene que ser cierto

- Lo que guarda el panel es lo que vende la web al instante. No hay dos fuentes que se contradigan.
- Ningún cambio deja citas fuera sin mostrarlas antes de guardar.
- Todo lo que se puede hacer en la pestaña se puede deshacer y queda en el historial.
- No vuelven a aparecer en el código constantes para cosas que la pestaña ya cubre.

## No es parte de esto

- Agregar o quitar nutris, y editar su foto, tema o perfil. Sigue en el código.
- Cambiar la regla del consultorio único, las duraciones o los precios.
- La vista «Semana». En la v1 el selector muestra solo «Mes».
- Avisos automáticos a pacientes o nutris (decisión 11).
- **Celular:** el panel se usa en laptop. Bajo 900 px, la grilla pasa a una lista de días; el diseño fino queda para después.

## Criterios que puse yo (para que Alejandro los revise)

1. El domingo es una columna angosta. Las nutris van siempre en el mismo orden.
2. Solo la vista «Mes» en la v1. En celular, una lista de días.
3. La fórmula de «quedan» y su límite (el consultorio único no entra).
4. Precedencia: el cambio de un día de la nutri manda sobre todo lo demás.
5. Versiones de la semana tipo por nutri y por día de la semana, con aviso si se cruzan.
6. «Todos los sábados» respeta la alternancia.
7. Cerrar un día anula los cambios de ese día. «Abrir solo para una nutri» manda sobre el cierre.
8. El tope por nutri es un solo valor para todas. «Sin tope» quita los dos.
9. Si D1 falla, la web no vende (falla cerrada).
10. Nada se mueve solo al guardar. Las citas fuera se calculan al leer.
11. Aviso en Google: solo los cambios de un día crean evento, con los títulos de ejemplo, y si Google falla se reintenta sin bloquear el guardado.

## Queda a criterio de quien construye

- El esquema exacto de las tablas y los nombres de los endpoints.
- Cuánto dura «Deshacer» después de guardar.
- El estado del borrador en el navegador.
- Las cachés.
- El texto que la maqueta no muestra, en el mismo tono.
- La lista de días bajo 900 px.

## Preguntas abiertas

Ninguna. Las tres de la primera versión las respondió Alejandro el 28-nov (decisiones 9, 10 y 11).
