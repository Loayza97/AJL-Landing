# Changelog · ajlnutricion.com

Cambios visibles del sitio y de la reserva web, del más reciente al más antiguo. Detalle técnico en `docs/superpowers/specs/` y `docs/superpowers/plans/`.

## 30-dic-2026 · hasta dónde llega cada visita en su plan de 2 días

Privacidad 1.23, frase aprobada por Alejandro el 30-dic-2026.

- En `/mis-2-dias/` se anota, una vez por visita: abrió el plan, vio el segundo día, llegó al botón «Quiero mi plan» (y el toque, que ya se anotaba). Sin cookies, sin grabación, sin nombres ni librerías.
- **Panel de leads**, «Dónde se queda la gente» → «Su plan de 2 días»: cuatro cifras sobre las mismas visitas. Reemplaza a «Lo abrieron por primera vez».
- **Base D1:** sin migración. Van a `rastreo_eventos` (`plan:abrio`, `plan:dia2`, `plan:boton`), dentro de `TOPE_MEDICION`; hasta 3 eventos de 4 filas por visita.

## Pendiente de publicar · la etiqueta sobrevive al cambiar de navegador

- En `/plan-2-dias/` la dirección conserva la etiqueta del video y, cifrado (`k`), el contacto de ManyChat: quien pasa del navegador de Instagram a otro ya no llega sin origen. El número en claro sigue sin llegar a la analítica.
- `k` usa `HUELLA_SECRETO` y deja de servir a las 24 horas. Sin el secreto, todo queda como antes. Sin migración.
- **Política de Privacidad 1.22** (sección 2.8), texto aprobado por Alejandro el 29-dic-2026.

## Pendiente de publicar · registro de botones y correos del recurso gratis

**Política de Privacidad 1.21** (secciones 2.9 y 9.1), texto aprobado por Alejandro el 29-dic-2026.

**Antes de publicar:** comprobar en Resend, solo mirando, que el dominio no tenga encendidos «click tracking» ni «open tracking»: el texto dice que no se usan.

- **Botones que se anotan**, una vez por pestaña: «Empezar» en `/plan-2-dias/`, «Quiero mi plan» en `/mis-2-dias/`, marcar una hora en `/videollamada/` y el WhatsApp de `/dia/`. En `/quiero-mi-plan/` no se agrega nada: cada respuesta y la salida ya se guardaban.
- **Correos:** cada enlace a la web lleva `correo=<cuál>` (0 a 7, `pendiente`, `reenvio`, `vl-…`). Sale de la dirección al abrir la página, antes de la analítica. La baja no lleva marca.
- **Panel de leads:** «Dónde se queda la gente» y «Visitas desde los correos», desde el primer evento nuevo o los últimos 30 días.
- **Base D1:** sin migración. Van a `rastreo_eventos` y salen del mismo tope de 10.000 eventos por día, pero solo hasta 6.000 (`TOPE_MEDICION`). Cada uno escribe 4 filas.
- La lista completa: `src/data/medicion-funnel.js`.

## 30-dic-2026 · Culqi encendido en producción

- En el panel, «Generar link de reserva» ofrece «Cobrar con: Mercado Pago / Culqi». Mercado Pago sigue marcado siempre y la reserva desde la web sigue con Mercado Pago. Se apaga con `CULQI_ABIERTO = "0"`.

## 30-dic-2026 · publicado · panel, botón «No se cobró, liberar»

- En «No pagaron», un cobro de Culqi por revisar se puede liberar cuando no está en CulqiPanel. La web lo busca otra vez: si sí se cobró, confirma la cita. Pide 10 minutos desde el intento.

## 2026-12-29 · publicado · pago mensual con Culqi (apagado en producción)

- **Panel, «Generar link de reserva»:** Culqi se puede elegir también en «Mensual automático», «Mensual, ya tiene cita», la renovación de 3 a 6 meses y Plan Parejas. Mercado Pago sigue marcado siempre.
- **Pago mensual con un link de Culqi:** solo con tarjeta, sin salir de la página. La cita se confirma con el primer cobro hecho. Si el banco lo rechaza, se le dice al momento, no se le cobra nada y puede probar otra tarjeta.
- **Recibos, último cobro, «Cancelar mi plan» y penalidad:** iguales que con Mercado Pago. La penalidad se paga en la ventana de Culqi.
- **Plan Parejas con Culqi:** si sale una persona, la otra sigue con una membresía nueva (traspaso), porque Culqi no permite bajar el monto de un plan.
- **Panel, «Suscripciones»:** los textos dicen con qué pasarela se cobra cada una.
- **Política de Privacidad 1.20 y condiciones 2026-12-29.2:** el pago mensual puede ser en Mercado Pago o en Culqi.
- **Base D1:** migración 0041 (una columna en `suscripciones`). Va antes del despliegue.

## 2026-12-29 · publicado · pago con Culqi, solo un pago (apagado en producción)

- **Panel, «Generar link de reserva»:** con Culqi encendido aparece «Cobrar con: Mercado Pago / Culqi». Mercado Pago viene marcado siempre. Culqi, por ahora, solo en un pago (incluye Plan Parejas); lo mensual sigue en Mercado Pago.
- **`/reservar/` con un link de Culqi:** se paga con tarjeta o Yape sin salir de la página, con la validación del banco si la pide. Yape no se ofrece por encima de S/2000. El precio, la cita, los correos y el calendario son los de siempre.
- **Si Culqi no responde al cobrar:** la persona ve que su pago está en revisión y no puede pagar dos veces; la web busca el cobro y el equipo recibe un correo.
- **Panel, «Reservas» y descargas:** dicen con qué pasarela se pagó. Los dos CSV suman la columna «Pasarela» al final.
- **Política de Privacidad 1.19 y condiciones 2026-12-29:** el pago puede ser en Mercado Pago o en Culqi, según el link.
- **Base D1:** migración 0040 (dos columnas en `reservas` y la tabla `links_pago`). Va antes del despliegue.

## 2026-12-29 · publicado · recurso gratis «tu plan de 2 días», guías y videollamadas (PR #30)

- **`/plan-2-dias/`:** portada, formulario de 4 pantallas y calculadora. Con origen: `/plan-2-dias/<origen>`. Solo para mayores de 18. Si ese contacto ya pidió su plan, se muestra el correo tapado y se ofrece reenviarlo. El navegador recuerda los datos 30 días, con «No soy yo» para borrarlos.
- **`/mis-2-dias/<enlace>`:** los 2 días de cada persona (en casa y en la calle), con sus calorías y macros, y «Quiero mi plan».
- **`/quiero-mi-plan/`:** hasta cuatro preguntas y, según las respuestas, la lista de espera de la clase, los planes de `/reservar/` o la agenda de videollamadas.
- **`/videollamada/`:** agenda de las próximas 72 horas, con topes por día y por semana y media hora de descanso entre videollamadas. Se cambia y se cancela desde el enlace de la persona. Google Calendar la invita (calendario encendido).
- **`/dia/<nombre>/`:** lo que comía en un día cada paciente de los testimonios, con su video.
- **`/guia/`:** la persona deja nombre, correo y WhatsApp y recibe la guía en pantalla. Enlaces cortos con la etiqueta del video: `/guia/<guía>/<etiqueta>` y `/v/<etiqueta>`.
- **`/baja/`:** dos bajas separadas, la de los correos del plan y la de novedades y ofertas. Abrir el enlace no da de baja: hay que tocar el botón.
- **Correos, encendidos en producción:** entrega del plan, 7 ejemplos (uno por día, a las 7:00 de Lima), recordatorio a quien no terminó, reenvío del enlace y avisos de la videollamada. Máximo 3 correos con enlace por dirección en 24 horas. Interruptores: `CORREOS_RECURSOS` y `CORREOS_VIDEOLLAMADA`.
- **Panel:** «Panel de leads» y «Guías y videos», con el video del que vino cada persona y si compró en la web.
- **Política de Privacidad 1.18:** secciones 2.8 (guías) y 2.9 (este recurso).
- **Todo el sitio:** las páginas ya no publican los comentarios HTML de las plantillas.
- **Borrado automático:** bloqueado en el código; se borra a pedido (`docs/legal/plantilla-respuesta-arco.md`).
- **Demo local:** `npm run demo`, `npm run demo:reiniciar` y `npm run demo:recorrer`. En producción responde 404.
- **Base D1:** migraciones 0031 a 0039. La 0039 borra y rehace las tablas del recurso.
- **Pruebas:** la de «anulada mientras otra corrida crea su evento» ya no depende del reloj.
- Pasos, variables y cómo volver atrás: `docs/PUBLICAR-RECURSO-PLAN-2-DIAS.md`.

## 2026-12-28 · panel: links del Plan Parejas y de la renovación de 3 a 6 meses (publicado el 28-dic-2026)

Alejandro, 27-dic-2026: no tenía cómo enviar un link del Plan Parejas, y pidió agregar al panel la renovación de 3 a 6 meses.

- **Plan Parejas** en «Generar link de reserva», con sus tres opciones. El link abre el calendario de bloques de 2 horas; ahí llenan los datos de los dos y pagan. La compra es la que ya estaba publicada.
- **Renovación de 3 a 6 meses** en «Duración»: 3 cobros de S/230, S/290 o S/426 según el plan, para quien ya tiene una suscripción de 3 meses. Link de un solo uso, a nombre del paciente. El primer cobro es el día que la activa. /reservar/ no la ofrece.
- En «Por agendar», la renovación cuenta solo las sesiones del mes: no repite la evaluación del primer mes.

## 2026-12-28 · la devolución de los S/80 vale para cualquier suscripción de 3 o 6 meses (publicado el 28-dic-2026)

Alejandro, 28-dic-2026, por escrito: «si te suscribes en cualquier suscripcion de 3 o 6 meses al terminar la evaluacion, se te devuelven los 80 soles», «ahi mismo puedes elegir la membresia que mas te acomode y confirmas tu reserva» y «en las politicas debe especificarse que eso se logra en cualquier suscripcion de 3 o 6 meses».

- **Tarjeta de la evaluación** («Ver en qué consiste», en `/reservar/`): las dos primeras frases de «Si te suscribes al terminar».
- **Condiciones, su resumen y la pregunta frecuente:** «cualquier suscripción de 3 o 6 meses». Los límites no cambian. Versión de condiciones `2026-12-28`.

## 2026-12-23 · portada: enlace «Mira sus testimonios» junto a la cifra de pacientes (publicado el 23-dic-2026)

Alejandro, 23-dic-2026, por voz, relayado por el chat orquestador: quería «meter algo de social proof» junto a los +1 000 pacientes, «un botón de mira los testimonios aquí». Entre un enlace de texto (A) y tres caras de pacientes con el enlace (B) eligió la A: «Estoy de acuerdo en que usemos la opción A, enlace de texto».

- **Enlace de texto, no botón.** «Mira sus testimonios», subrayado en dorado, baja a la sección de testimonios de la portada. El único botón de la primera pantalla sigue siendo «Mira nuestros planes».
- **Computadora:** en la misma línea que la cifra, «+1 000 pacientes atendidos · Mira sus testimonios». **Celular:** no cabe al lado, así que va en su propia línea; la foto del equipo baja 31 px.
- **Clics contados** en `/api/ab`, experimento nuevo `hero_testimonios` (solo «click», con la versión de portada de la persona), para saber en una o dos semanas si alguien lo usa.

## 2026-12-23 · portada: bajada nueva, contador de pacientes y aviso de cookies pequeño (publicado el 23-dic-2026)

Alejandro, 23-dic-2026, por voz, relayado por el chat orquestador: quiere borrar «Te mostramos cuánto cuesta y cómo te acompañamos, sin compromiso», que la cifra de pacientes sea «una animación de contador que vaya subiendo» y que la bajada sea «asesoría nutricional presencial o virtual».

- Bajo el título: «Asesoría nutricional presencial o virtual», con la letra, el color y el espacio del texto anterior.
- Bajo el botón: solo «+1 000 pacientes atendidos». Sale «Nutricionistas en Lince, presencial y virtual»; «Lince» sigue en el título de la página, la descripción, los datos estructurados, «Nos encontramos en Lince» y el pie.
- El número cuenta de 0 a 1 000 una vez, en 1,1 s, con la curva del precio de los planes (`src/data/conteo.js`). El HTML trae la cifra final; con «menos movimiento» no se anima; el ancho queda fijo para que la frase no se mueva.
- Aviso de cookies: «Rechazar» vuelve a leerse. Desde el 21-dic-2026 (d757898, todos los botones en amarillo, publicado con el remaster el 22-dic) quedaba en letra dorada sobre relleno amarillo (contraste 1,5). Ahora lleva el mismo relleno amarillo y la misma letra oscura que «Aceptar» (contraste 12,6), como decidió Alejandro el 21-dic («Los botones también deberían ser amarillos homogéneamente»), y los dos botones miden lo mismo también en computadora (antes 111 y 97 px).
- Aviso de cookies más pequeño. Alejandro, 23-dic-2026, por voz: «podemos hacer que ese anuncio sea más chiquito […] se ve todo grande y tosco y como que tapa». Texto corto (propuesto por la IA): «Usamos cookies para medir la web y los anuncios, y para grabar cómo la recorres. Solo si aceptas. Ver detalle» (enlace a la sección 9 de la política, donde siguen los mapas de calor y cómo cambiar de opinión desde el pie). Botones de 36 px a la vista y 44 de zona táctil. Celular: franja pegada abajo y el WhatsApp sube por encima mientras está abierta (97 px de alto en 390 × 844, antes 183; 113 en 360 × 640, antes 200). Computadora: tarjeta baja abajo a la izquierda (76 px, antes 237).

## 2026-12-22 · desplegables y Plan Parejas en la lista de planes (publicado el 23-dic-2026)

Alejandro, 22-dic-2026, por voz, relayado por el chat orquestador: «cuando le doy clic a que incluye dos sesiones, hay como que un desplegado tosco»; al abrir Plan Parejas con «Qué incluye» abierto, «de golpe se cierra». Comparó en vivo «a la vez» con «en secuencia» y descartó la secuencia («se ve un poco raro»). Después pidió resolver lo que se abre fuera de la vista y la jerarquía de Plan Parejas.

- «Qué incluye», Plan Parejas y «Todos los planes incluyen» se abren igual: crecen desde su botón en 0,28 s y se cierran en 0,2 s, con la misma curva.
- Al abrir Plan Parejas, «Qué incluye» se recoge (antes desaparecía de golpe) y el botón tocado se queda en su sitio (antes subía hasta 391 px en celular).
- En «Todos los planes incluyen», abrir una línea con otra abierta ya no hace saltar la que tocaste.
- Con «menos movimiento» no se anima; sin JavaScript, los tres quedan abiertos. «Qué incluye» pasa a ser un botón accesible, como los otros dos.
- Si lo que se abre queda bajo el borde de la pantalla, la página sube un poco mientras se abre, lo justo para que asome (Alejandro eligió «Asoma» entre tres, 22-dic-2026). Se detiene si la persona toca o desliza; descuenta el botón de WhatsApp y la barra del navegador.
- Plan Parejas y sus opciones van en una sola caja. Las opciones se llaman «7 sesiones en 3 meses» y «5 sesiones en 3 meses» (antes «Parejas · 2 sesiones al mes» y «Parejas · 1 sesión al mes», que escondían la tercera sesión del primer mes), con «3 el primer mes, luego 2 al mes» o «luego 1 al mes» debajo; la de un mes, «3 sesiones en 1 mes». Alejandro, 22-dic-2026: «si» a la A con «7 sesiones en 3 meses». Precios e identificadores, sin cambio.

## 2026-12-22 · publicado (orden visual: contraste, esquinas, sombras y letra a la escala)

Alejandro, 22-dic-2026, por voz, relayado por el chat orquestador, tras revisar lado a lado cada cambio (del 5.1 al 5.8): «Sí, esos 5 ajustes están bien. Publica.» (18:41). Antes: «Sí, la web pasa a ser la oficial» (17:00), y el subtítulo del video se queda.

- Botón flotante de WhatsApp: el texto pasa de blanco a casi negro sobre el verde (contraste de 2,0 a 9,5). El ícono sigue blanco.
- Calendario: los días sin horario se leen (contraste 3,0, antes 1,7), sin tachado y claramente apagados frente a los días con horario.
- Reserva: unos 30 tamaños de letra pasan a los 8 de la portada, y las esquinas de 10 y 12 px pasan a 14.
- Video del paso 1: subtítulo en el azul de la marca y en tamaño de apoyo, esquina de 14 px y sin el fondo negro que asomaba como raya.
- Casi imperceptible: notas y guías en un gris más oscuro (contraste 5,0), bolitas de los pasos con el borde de los campos, sombras negras y verdes pasadas a las azules de la escala, burbuja «¿No sabes cuál elegir?» en píldora, una sola tinta sobre amarillo, y la caja de la evaluación con su tono de hoy, ahora con nombre en la paleta (`--crema-hondo`).
- No cambia ningún texto ni precio.

## 2026-12-22 · publicado (ahorro bajo el precio y «Recomendado» discreto)

Alejandro, 22-dic-2026, por voz, relayado por el chat orquestador: pidió ver el ahorro («Sigo sin ver lo que me ahorro»); de las maquetas, «me gusta la sombra abajo del precio de cuánto ahorras», «ese recomendado está un poquito chillón», el tamaño del ahorro «muy grande con respecto al precio». Publicación, a las 16:59: «Sí, súbelo con el fondo, lo que acabas de recomendar» (tamaño «Chico», fondo crema y «Recomendado» discreto).

- Bajo el precio de cada plan, «Ahorras S/…»: lo que se ahorra en toda la duración marcada frente a pagar mes a mes, con la misma cuenta del cobro. A 3 meses S/150, S/240 y S/270; a 6 meses S/420, S/690 y S/792. En 1 mes no aparece. Va en una píldora crema, más chica que el precio.
- Bajo la barra de meses, una sola aclaración: «Ahorro por los N meses, frente a pagar mes a mes».
- «Recomendado» pasa de amarillo sólido a azul con borde fino; el amarillo queda para el botón.
- Igual en la portada y en el paso 1 de /reservar/ (es la misma lista).

## 2026-12-22 · publicado (cajas «Ver cómo funciona» y «Ver en qué consiste»)

Alejandro, 22-dic-2026, por voz: la caja de «Ver cómo funciona» de Plan Parejas «es extremadamente delgadita y súper larga y llega … hasta el módulo de nos encontramos en Lince». Publicación, relayada por el chat orquestador: «Publica ese cambio.»

- «Ver cómo funciona» de Plan Parejas y «Ver en qué consiste» de la evaluación se abren en su lugar, a todo el ancho de su caja, y empujan lo de abajo. Antes la de Parejas medía 111 px de ancho y 2.535 px de alto y bajaba más de 2.000 px fuera de los planes.

## 2026-12-22 · publicado (pulido de la portada, propuesta B)

Alejandro, 22-dic-2026, después de comparar en vivo la versión publicada con las propuestas A y B: «si me gustaria optar por la opcion mas delgada» (la B). Publicación: «hazlo», en respuesta a «¿Publico la B ya?». Reemplaza la lista de planes centrada de 720 px en computadora (arreglo del 22-dic, «Sí, ármalo») por dos columnas desde 1.000 px; se le avisó antes de elegir.

- Letra menos gruesa en la portada y en la reserva: títulos y nombres en 600, el precio en 700 (antes 700 a 800). El precio queda como lo único en negrita.
- Botones en frase (sin mayúsculas), sin brillo y en forma de píldora, también en la reserva.
- Sin los cinco rótulos chicos sobre los títulos de sección; los títulos van al borde izquierdo, salvo el cierre.
- En computadora: planes en dos columnas desde 1.000 px, con «Todos los planes incluyen» fijo al bajar; preguntas y ubicación en dos columnas desde 1.200 px. En celular el orden no cambia.
- El cierre va sobre una banda azul.
- Una sola escala de letra, esquinas y sombras: 7 tamaños de letra en vez de 27, un solo tamaño de título de sección y 4 redondeos.
- Los títulos no dejan una palabra sola en el último renglón.
- Arreglo: el carrusel de testimonios arranca en el primero y alineado con el título (antes arrancaba corrido).
- Arreglo: el botón flotante de WhatsApp ya no tapa «Elegir mi primera sesión» en pantallas medianas ni el aviso legal del pie.

## 2026-12-22 · publicado (perfil de la nutricionista en una hoja)

Alejandro, 22-dic-2026: en el celular, al tocar la foto de una nutricionista, la tarjeta del perfil «llena toda la pantalla» y había que bajar para marcar la fecha. Probó cuatro versiones en el celular, eligió la B y pidió quitar «Ver perfil» bajo cada foto («ya no sería necesario»). Publicación: «deployea porfa».

- Al tocar una foto (reserva, agenda y reubicar) ya no se abre la tarjeta grande: aparece una franja de una línea, «Horas de Nico», con su especialidad y «Ver perfil». El calendario queda a la vista (en un celular de 844 px pasa de empezar fuera de la pantalla a empezar cerca de la mitad).
- «Ver perfil» abre el perfil completo en una hoja que sube desde abajo, con «Ver horas de Nico» y «Ver horas de todo el equipo». Se cierra con la ×, tocando afuera, con Esc o arrastrándola hacia abajo; el foco vuelve a «Ver perfil». Con movimiento reducido aparece sin animación.
- Debajo de cada foto ya no dice «Ver perfil» ni «Elegido»: la elegida se reconoce por el aro dorado, la foto más grande y la franja.
- La frase sobre las fotos dice «Toca una foto para ver sus horas y su perfil» en lugar de «Toca una foto para conocer a cada nutricionista», que ya no describía lo que pasa (Alejandro, 22-dic-2026: «correcto»).

## 2026-12-22 · publicado (web remasterizada, partes 1 a 7, y confirmación sin espera del pago mensual)

Publicación aprobada por Alejandro el 22-dic-2026, por voz: «puedes hacer el branch, el merge y publicar y deployar la página web».

### Parte 7 · Texto de «Tus sesiones» (22-dic-2026)

- En «Todos los planes incluyen» (portada y reserva), el detalle de «Sesiones uno a uno con tu nutricionista» dice «Un o una nutricionista de nuestro equipo tendrá una sesión uno a uno contigo para entender tu vida: …» en lugar de «Alguien de nuestro equipo de nutricionistas conversa contigo a solas…».

### Parte 7 · «Continuar» en el horario (22-dic-2026)

- En /reservar/, tocar una hora ya no salta a los datos: la marca (en azul) y enciende «Continuar», que aparta la hora y abre los datos. En celular, si el botón queda fuera de la pantalla, sale abajo la misma barra amarilla «Continuar» que al elegir un plan. Cambiar de día, modalidad o nutricionista desmarca la hora y apaga el botón. Agenda con link y reubicar siguen eligiendo con un toque.

### Parte 7 · «Qué incluye» propio de cada plan (22-dic-2026)

- Bajo los planes para ti, un enlace cerrado «Qué incluye 2 sesiones al mes» que sigue al plan marcado. Cada texto empieza por las sesiones que se prometen cada mes («4 sesiones cada mes: …») y luego las desglosa; los controles dicen «donde ajustamos tu plan». En 2 y 4 sesiones: «El primer mes, además: 1 evaluación al cierre del mes». Reemplaza la línea «Con 2 sesiones al mes: …» del primer beneficio.
- Sale «Atención prioritaria» del plan de 4 sesiones.
- Cada detalle termina con «Seguimiento diario con el equipo de nutricionistas: …por WhatsApp, y 2 asesorías grupales cada semana: …», y las sesiones dicen «presencial o por videollamada».
- Condiciones, punto 2 (versión 2026-12-22.3): incluye las dos asesorías grupales por semana (su horario puede cambiar avisando). Versión 2026-12-22.2: qué cambia en el plan en cada sesión. Las de 60 min pueden cambiar la estrategia; los controles de 30 min ajustan alimentos sin cambiarla; las evaluaciones no cambian el plan.

### Web remasterizada, partes 1 a 7 (encargo del 20-dic-2026)

- **Parte 1 · Colores y tipografía, opción D.** Toda la web pública pasa de verde y terracota a base clara (fondo `#fdfbf6`, crema `#f8f3e6`), azul marino `#202a4d` en títulos y tarjetas puntuales, y dorado `#d4a843` para botones (con texto oscuro) y `#8a6a1f` para texto dorado. La letra es Poppins, servida desde la propia web (`public/fuentes/`): ya no se pide nada a Google Fonts. Colores y letra viven en un solo archivo, `src/styles/tokens.css`. No cambia ningún precio, texto ni la lógica de cobro. No se tocó el panel del equipo ni las páginas fijas de `public/` (privacidad, reclamaciones).
- **Parte 2 · Portada.** La foto del equipo completa va como imagen junto al título (en celular, debajo), ya no de fondo con un velo. El título aparece subiendo en medio segundo; quien tiene «menos movimiento» activado lo ve quieto. Bajo el botón: «+1 000 pacientes atendidos · Nutricionistas en Lince, presencial y virtual» (antes «+800», en tres frases sueltas). Encabezado nuevo con la marca y, en computadora, un menú (Cómo trabajamos, Planes, Testimonios) con el botón «Agendar»; antes la web no tenía menú. La frase «Te mostramos cuánto cuesta…» sube sobre el botón y ahora también se ve en celular. Se quitan el brillo y el halo del botón y el movimiento de la foto con el cursor. La medición del botón principal (`hero_cta`, `ajl_ab_hero`) no cambia. El clic a «Agendar» se cuenta aparte, como `menu_agendar`. De paso empieza a contarse el clic al cupón de Navidad (`hero_navidad`): el script lo buscaba antes de que existiera en la página y nunca lo encontraba. La cifra de pacientes vive en `src/data/confianza.js`.
- **Parte 3 · Planes.** Cada plan es una tarjeta con un solo precio al mes; el selector «1 mes · 3 meses · 6 meses» cambia el de las tres a la vez (entra marcado 6 meses), con el resaltado que se desliza y los precios que cuentan hasta el nuevo valor. Antes era una tabla con las tres duraciones a la vista. Franja «Todos los planes incluyen» con tres ideas numeradas y «Ver qué incluye», que abre una ventana con el detalle; reemplaza la lista de cuatro íconos (salen de la web las clases grupales y «en la app»). Las tarjetas ya no llevan el globo «i» con sesiones y controles. La recomendada es blanca con borde dorado y la cinta encima. Las formas de pago pasan a una frase. Los precios no cambian: las tarjetas los leen de `preciosAlMes()` (`src/data/duraciones.js`), la misma cuenta de `/reservar/` y del servidor; se quita `perMes`, que los repetía como texto. «Una sola sesión» y el Plan Parejas quedan igual.
- **Parte 4 · Reserva.** Barra de cuatro bolitas (Plan · Horario · Datos · Pago) en lugar de «Paso n de 4»; elegir plan y elegir duración son la misma bolita. En la pantalla de datos: arriba, un resumen con plan y duración, día y hora, nutricionista y precio; cada campo muestra un ✓ verde cuando lo escrito es válido (las mismas reglas con que el servidor acepta los datos) y una ayuda corta debajo; el botón dice «Pagar S/… con Mercado Pago» (en pago mensual, «Pagar S/… al mes con Mercado Pago», antes «Suscribirme con Mercado Pago»); la nota de privacidad va al final en letra chica. Mismo estilo en los datos de otra persona, del Plan Parejas, de `/agenda/` y de `/suscribirse/`. No se quita ningún campo ni casilla, no cambia lo que se manda al servidor y los conteos del embudo (`reservar_p1`, `reservar_p3`, `reservar_hora` y los del paso 4) siguen igual. El calendario de mes con caras ya era el mismo en reservar, agenda y cambiar cita; no cambia.
- **Parte 5 · Después del pago.** Con el pago aprobado se pasa directo a la página final, con la etiqueta «✓ Pago aceptado»; ya no se muestra antes «Estamos confirmando tu pago… No cierres esta página» (mientras llega la primera respuesta se ve «Un momento…»). La pantalla de espera queda solo para el pago que Mercado Pago deja en revisión: «Recibimos tu pedido… Puedes cerrar esta página». Caja «Lo que sigue» (revisa tu correo · escríbenos por WhatsApp · te recordamos tu sesión 24 horas antes) y botón dorado «Escribir ahora por WhatsApp» (antes verde, «Avisar al equipo por WhatsApp»), en la página final y en la cita agendada de `/agenda/` (en la página final lo reemplaza «Termina tu registro aquí»: ver el punto siguiente). La regla que decide la pantalla vive en `src/data/destino-pago.js`: «Pago aceptado» solo sale con la reserva confirmada; con un estado desconocido o sin respuesta se ve la espera. La espera dura como máximo 2 minutos y dice «Estamos confirmando tu pago… Puede tardar hasta 2 minutos»; si se agota sin respuesta clara, «Todavía no podemos confirmar tu pago» con el pedido de no pagar de nuevo sin escribirnos. Una reserva con el plazo vencido pero con el pago todavía en camino ya no manda a elegir la hora otra vez (el servidor la revive si el pago se aprueba). En el rechazo, el número de operación va en su propia caja. No cambia el cobro ni lo que responde el servidor.
- **Parte 5 · Después del pago · unida con la confirmación sin espera (#10).** Decisión de Alejandro del 21-dic-2026 («Fusionemos, hagamos el tercero»): la pantalla con el pago aceptado conserva el diseño de la parte 5 («✓ Pago aceptado», resumen, requisitos y «Lo que sigue») con **un solo botón, dorado, «Termina tu registro aquí»**, que abre WhatsApp de pacientes con el mensaje de registro del #10 (individual y Plan Parejas). Salen «Agregar a Google Calendar» y «Otro calendario (Apple, Outlook)», también en Parejas. Se queda la nota de recibos del pago mensual. En «Lo que sigue» de esta página, el paso 2 se llama «Termina tu registro por WhatsApp»; `/agenda/` sigue con «Escríbenos por WhatsApp», el botón «Escribir ahora por WhatsApp» y sus botones de calendario (los pasos son parámetro de `LoQueSigue.astro`). El servidor del #10 no cambia.
- **Parte 6 · Detalles.** Los botones suben 1 px con el cursor encima y se encogen 1,5 % al presionar (antes el principal subía 2 px y no hacía nada al presionar); quietos para quien pidió menos movimiento y en celular no se quedan «subidos» tras tocar. Una sola hoja lo define para todos: `src/styles/botones.css`. Las cajas de «Código de operación» (pago rechazado) y «Pago mensual activo» (`/suscribirse/listo/`) van centradas; el código no se parte nunca y un nombre de plan largo baja en dos renglones parejos en vez de cortarse. `/suscribirse/listo/` gana la etiqueta «✓ Listo» y el título «Tu pago mensual está activo.» (antes «¡Listo! Tu suscripción está activa.»).
- **Parte 6 · Paso 4 con campos propios (mockup aprobado por Alejandro el 21-dic-2026).** La fecha de nacimiento va en una sola caja «DD / MM / AAAA» en lugar de las tres listas de día, mes y año, con un teclado de números propio (1–9, ⌫, 0, «Listo») que nace desde el punto del clic en 140 ms. Cada parte salta sola a la siguiente, Backspace vuelve atrás y, junto a la caja, sale «✓ 27 de marzo de 1990» o «Esa fecha no existe». En celular no se abre el teclado del teléfono; en computadora se escribe con el teclado físico. Vale para quien paga, el paciente, los dos del Plan Parejas y `/agenda/`. Al servidor llega lo mismo que antes (AAAA-MM-DD, `src/data/fecha-nacimiento.js`).
- **Parte 6 · Listas propias de documento y país.** «Documento» (DNI, Carné de Extranjería, Pasaporte) y el código de país del WhatsApp abren una lista propia que nace desde el campo tocado, con la misma animación del teclado de la fecha, en lugar de la lista del sistema. Se usan con el teclado (flechas, Enter, Esc, Tab y una letra para saltar: «c» lleva a Chile, Colombia, Canadá). En el paso 4 de `/reservar/` (quien paga, el paciente, el Plan Parejas y quien paga por la pareja), `/agenda/` y `/suscribirse/`. Lo que se manda no cambia: la lista del sistema sigue en la página, oculta, y guarda el valor.
- **Parte 7 · Un solo catálogo (opción B, aprobada por Alejandro el 21-dic-2026).** En la sección de planes de la portada, debajo de los tres planes individuales, una fila «Planes familiares · Nuevo» («Plan Parejas: para venir de a dos. Pronto, más opciones.», «Ver ▾») que se despliega en 200 ms (quieta con «menos movimiento») con el Plan Parejas en las mismas tarjetas (1 mes, 7 sesiones recomendada, 5 sesiones; precio por persona y el de los dos debajo) y la misma franja «Todos los planes incluyen · para cada uno» con «Ver qué incluye». Los botones de Parejas de la portada siguen yendo a WhatsApp con la misma medición (`parejas`). Sale el bloque grande del Plan Parejas de la portada y la pastilla «Nuevo · Plan Parejas · Ver ↓». Los familiares son una lista en `src/data/plans.js` (`planesFamiliares.opciones`), hoy solo Parejas. «Una sola sesión» deja de ofrecerse en la portada y en el paso 1 de `/reservar/` (un link viejo a `?plan=basico` sigue sirviendo y el servidor la sigue cotizando). Textos alineados al 20-dic: sin clases ni sesiones grupales, sin comunidad, sin «en la app» (paso `pp` de `/reservar/`, recuadro «Incluye» de la pantalla 2, FAQ, «Así funciona»); el paso `pp` cambia «Entre sesión y sesión» por la misma franja. La cinta de la recomendada de Parejas pasa a «El que recomendamos». Con `NAVIDAD = true` la oferta sigue en lugar de la fila familiar.
- **Parte 6 · Listas propias de documento y país.** «Documento» (DNI, Carné de Extranjería, Pasaporte) y el código de país del WhatsApp abren una lista propia que nace desde el campo tocado, con la misma animación del teclado de la fecha, en lugar de la lista del sistema. Se usan con el teclado (flechas, Enter, Esc, Tab y una letra para saltar). En el paso 4 de `/reservar/` (quien paga, el paciente, el Plan Parejas y quien paga por la pareja), `/agenda/` y `/suscribirse/`. Lo que se manda no cambia: la lista del sistema sigue en la página, oculta, y guarda el valor.
- **Parte 6 · Todos los países en el WhatsApp.** La lista de códigos pasa de 13 países a 200, con buscador por nombre (sin importar tildes), por código («507») o por otros nombres («Inglaterra», «USA», «Qatar»). Perú sigue elegido y los 8 más usados van primero (Perú, Estados Unidos, España, Canadá, Reino Unido, Chile, México, Panamá). En computadora el cursor cae en el buscador; en celular el teclado no se abre hasta tocarlo. Sale la opción «Otro»: un número escrito con + se sigue aceptando tal cual. Vale para los cuatro formularios (`/reservar/`, Plan Parejas, `/agenda/` y `/suscribirse/`). La base maestra recibe lo mismo que antes para los países de la lista corta (+1 sigue como «EE.UU.»); los demás ahora llegan con su nombre y con el código separado, en lugar de vacíos. `src/data/paises.js`, `src/scripts/desplegable-pais.js`.
- **Parte 6 · «¿Para quién es la sesión?» y dos fechas (mockup aprobado por Alejandro el 21-dic-2026).** La casilla «La sesión es para mí» pasa a ser una pregunta con dos botones, «Para mí» y «Para otra persona», sin ninguno marcado al inicio; el fondo azul se desliza entre ellos. La fecha de quien paga se pide siempre, y tiene que ser mayor de edad pague para quien pague (antes, con otra persona, no se comprobaba). Con «Para otra persona» se abren con suavidad los datos del paciente: nombres, apellidos en un solo campo, documento y su propia fecha; su correo es opcional y está siempre a la vista. Casilla obligatoria nueva: «Tengo la autorización de esta persona para compartir sus datos con AJL Nutrición»; si el paciente es menor de 14, va en su lugar la del padre, madre o tutor. El panel muestra la fecha de quien paga en «Paga: …» y el Excel suma al final dos columnas: quién paga y su fecha. **Migración `0030_pagador_nacimiento` (columna `clientes.pagador_fecha_nacimiento`): correrla en producción ANTES de publicar; sin ella no se puede guardar ningún pago y el panel no carga.**
- **Parte 7 · Parejas se compra en línea desde la portada, y textos (aprobado por Alejandro el 21-dic-2026).** Los «Quiero este» del Plan Parejas llevan a `/reservar/?plan=parejas&opcion=…`: las de 3 meses abren el paso de Parejas con su tarjeta marcada, para elegir pago completo o mensual; la de 1 mes entra igual, ya elegida. Con la venta cerrada (`PAREJAS_ABIERTAS`) el paso ofrece WhatsApp, como antes. «¿Dudas? Escríbenos» queda como enlace secundario. **Medición: esos clics dejan de contar como contacto por WhatsApp (`whatsapp_click`, Lead de Meta); solo cuenta el enlace de dudas, así que la sección `parejas` va a bajar.** La evaluación dice «no incluye plan de alimentación» en el paso 1. «La misma nutricionista» y «una nutricionista» pasan a «la misma persona del equipo» y «alguien de nuestro equipo de nutricionistas» (condiciones 3d y 4, `/reservar/`, reubicar, panel y «Ver qué incluye»).
- **Parte 7 · La evaluación sale de la portada, y texto de «Lo que sigue» (aprobado por Alejandro el 21-dic-2026).** La portada ya no tiene la sección «¿Todavía no te decides? · Evaluación Nutricional Personal». La evaluación se sigue vendiendo al final del paso 1 de `/reservar/`, con su aviso «no incluye plan de alimentación», y en `/reservar/?plan=evaluacion`. Ningún enlace apuntaba a esa sección. Para que no queden dos secciones seguidas del mismo color, «Preguntas frecuentes» y el cierre pasan a crema y «Dónde estamos» al fondo claro. En «Lo que sigue» (`/reservar/listo/` y `/agenda/`), el paso 2 dice «Mándanos un mensajito para notificar al equipo sobre tu reserva.»
- **Parte 7 · Parejas se elige con las tarjetas de los planes individuales (aprobado por Alejandro el 21-dic-2026).** El paso de Parejas de `/reservar/` muestra tres tarjetas, una debajo de otra (7 sesiones con «El que recomendamos», 5 sesiones y 1 mes), cada una con un solo precio y «Elegir» / «Elegido». Después sale «¿Cómo quieren pagar?» (mensual o completo, sin nada marcado) con el total de los dos; la de 1 mes no lo pregunta. «Ver qué incluye» tiene textos nuevos. Tomar las dos sesiones seguidas, el mismo día, con la misma persona y la misma modalidad pasa de regla a recomendación: se separan pidiéndolo por WhatsApp (condiciones 3d). En la web se siguen reservando juntas.
- **Parte 7 · Datos de Parejas, una persona a la vez (mockup aprobado por Alejandro el 21-dic-2026).** El paso 4 del Plan Parejas son tres bloques, uno abierto a la vez: «Tus datos», «Los datos de tu pareja» y «¿Quién paga?». Cada uno se pliega al terminar con ✓, el nombre y «Editar»; no se avanza con un dato inválido y el error aparece en su bloque, con el cursor en el campo. «¿Quién paga?» son tres botones (Yo, Mi pareja, Otra persona). «Otra persona» pide también su fecha de nacimiento, tiene que ser mayor de edad y se guarda en `pagador_fecha_nacimiento` (migración `0030`, que va antes de publicar). Un error del servidor abre el bloque que hay que corregir.
- **Parte 7 · La evaluación: en qué consiste, y devolución de los S/80 (aprobado por Alejandro el 21-dic-2026).** Al final del paso 1 de `/reservar/`, la evaluación usa la misma tarjeta que Parejas («Evaluación · 30 minutos», «No incluye plan de alimentación», S/80, «Elegir») y suma «Ver en qué consiste». **Regla nueva, que reemplaza la del 29-nov-2026:** quien al terminar la evaluación, en la misma cita y antes de la entrevista a profundidad, se suscribe por 3 o 6 meses, recibe de vuelta los S/80 después de confirmar el pago del paquete. Más tarde ese día ya no aplica; el plan de 1 mes no la tiene. Está en las condiciones (punto 2), su resumen y las preguntas frecuentes. La devolución la hace el equipo a mano: no cambia nada en los cobros ni en Mercado Pago.
- **Parte 7 · Ajustes del 21-dic-2026 (aprobados por Alejandro).** `/privacidad/` pasa de HTML suelto en `public/` (pedía `/checkout/checkout.css`, que no existe, y en 390 px se desbordaba) a `src/pages/privacidad.astro` con el Layout y los colores del sitio, como `/condiciones/`; las tablas que no caben se desplazan dentro de su caja. Mismo texto, versión 1.12. `/reclamaciones/` y su página de gracias dejan el verde y terracota: azul, dorado, crema y Poppins de la opción D, y botón principal amarillo `#ffcc4d` con letra `#0d1020`. Condiciones, punto 9: «Usamos tus datos solo para atenderte» (contradecía la política, que tiene otros usos con consentimiento) pasa a «Cómo usamos y cuidamos tus datos, y cómo ejercer tus derechos, lo explica nuestra política de privacidad.»; `CONDICIONES_VERSION` 2026-12-21.2. «Escríbenos por WhatsApp» del cierre de la portada pasa a verde de WhatsApp con letra oscura, sin mayúsculas y en una línea en celular. La cabecera va en crema. En celular, los botones flotantes de WhatsApp (portada y `/reservar/`) se apartan mientras un botón principal o el pie está en la parte baja de la pantalla (`src/scripts/flotante-se-aparta.js`); no cuentan los botones del aviso de cookies.
- **Parte 7 · Política de privacidad 1.12 (texto aprobado por Alejandro el 21-dic-2026; falta la revisión de un abogado antes de publicar; el 21-dic-2026 Alejandro decidió publicar sin esa revisión).** Dice qué datos se piden cuando la sesión es para otra persona y que de quien paga se pide siempre la fecha de nacimiento: para comprobar que es mayor de edad y para conocer, en conjunto, las edades de quienes compran. Ese uso se suma a la tabla de finalidades y al resumen que se abre en el paso 4. No cubre publicidad dirigida a cada persona ni subir datos a Meta.
- **Parte 7 · Ajustes del 22-dic-2026 (pedidos por Alejandro en su auditoría).** «Todos los planes incluyen» deja la caja con «Ver qué incluye» y pasa a ser una lista de tres líneas con check; cada línea se toca y abre su detalle debajo. Va bajo el título de la sección de planes, en el paso «¿Por cuánto tiempo?» de `/reservar/` (en lugar del recuadro «Incluye») y en el paso de Parejas; los planes familiares de la portada ya no la repiten. Textos: «Tu plan te dice qué pedir en la calle» y «Seguimiento continuo entre sesiones». En «¿Cómo quieres pagar?», «Un cobro cada mes» va primero y ya marcado (antes, «Todo ahora»), también en Parejas. La etiqueta del plan sugerido dice «Recomendado» en toda la web. 12 px entre tarjetas de planes en portada y reserva. El botón flotante de WhatsApp se encoge a círculo al mover la página y no tapa «Continuar» en los planes. Pantalla final: los textos de las tarjetas arrancan en el mismo borde, los requisitos de la consulta virtual caben en dos renglones, y el Plan Parejas muestra una sola tarjeta con los dos nombres y la hora de cada uno. Condiciones 2026-12-22: el punto 1 pasa a «Quién presta el servicio» y dice que las sesiones las atenderá el o la nutricionista del equipo que selecciones al momento de reservar.
- **Parte 7 · Un solo paso para plan y meses, y la forma de pago al final (mockup C2, aprobado por Alejandro el 22-dic-2026: «construyámoslo de esa forma»).** La portada y el paso 1 de `/reservar/` muestran la misma lista (`ListaPlanes.astro`): «Todos los planes incluyen», una sola barra «1 mes · 3 meses · 6 meses» que entra en 6 y cambia el precio de todas las filas, «Planes para ti» (1, 2 y 4 sesiones al mes) y «Planes para venir de a dos», donde el Plan Parejas es una fila recogida («desde S/275 al mes cada uno») que al tocarla muestra sus opciones nombradas como las demás («Parejas · 2 sesiones al mes», «Parejas · 1 sesión al mes»; con 1 mes, «Parejas · 3 sesiones en el mes») y pasa la barra a 3 meses, porque Parejas solo existe en 1 y 3 meses. Un solo botón, «Elegir mi primera sesión ›», lleva al calendario con lo marcado; debajo queda la caja de la evaluación. **Desaparecen la pantalla «¿Por cuánto tiempo?» y la pantalla propia del Plan Parejas**: la reserva queda en plan y meses · horario · datos · pago. Al marcar un plan, el detalle de «Sesiones uno a uno…» dice qué sesiones trae cada mes. **«¿Cómo quieres pagar?» pasa al paso de datos**, junto al botón de pagar, con «Un cobro cada mes» marcado y «Todo ahora» como alternativa; al cambiarla se repintan el resumen, la casilla de los cobros, los avisos de tarjeta y Yape, el botón y «Pagar por transferencia». La hora se aparta sin forma de pago y el servidor fija la forma y el monto al tocar «Pagar» (`formas` y `forma_fija` en `/api/reservas/apartar` y `/estado`; `forma` en `/pagar` y `/transferencia`); una vez empezado el pago, para cambiar de forma hay que volver a elegir la hora. Links: `?plan=constancia` abre el paso 1 con ese plan marcado, `?plan=parejas&opcion=…` va directo al calendario de esa opción, `?plan=parejas` abre el paso 1 con Parejas desplegado, y `&forma=mensual` de un link viejo se ignora (los dos botones «Copiar» del panel llevan ahora al mismo recorrido). Con la venta web de Parejas cerrada, su «Continuar» abre WhatsApp. `NAVIDAD` queda en `false` también en esta rama, y `/reservar/` ya no lleva el código de la oferta. Sin migración de D1. Para leer el embudo: desde esta versión `reservar_p1` incluye elegir los meses, así que el paso 1 → calendario no se compara tal cual con lo anterior.
- **Parte 7 · Precio a la derecha y lista más grande en computadora (mockup aprobado por Alejandro el 22-dic-2026).** En cada fila de la lista de planes (portada y paso 1 de `/reservar/`) el precio pasa a la derecha, en negrita y más grande que el nombre («S/325», con «al mes» o «al mes, cada uno» debajo, en una sola línea); «Recomendado» va junto al nombre. Antes el precio iba gris y chico bajo el nombre (13,4 px, menos que el texto normal). En computadora (desde 900 px) la lista y «Todos los planes incluyen» pasan de 560 a 720 px de ancho, el nombre del plan de 15,7 a 17,9 px y el precio a 22,4 px; las filas, la barra de meses y el botón quedan algo más altos. En celular solo cambia el precio.

### Confirmación sin espera del pago mensual (#10)

- Pago mensual: la reserva se confirma apenas Mercado Pago deja la suscripción autorizada, sin esperar el primer cobro. Al volver a `/reservar/listo/` la persona ve su cita, su Meet y el botón de WhatsApp; antes la página esperaba el cobro 2 minutos y, si no llegaba, solo decía «Recibimos tu autorización…». Se crean el evento y los correos de la cita en ese momento; cuando llega el primer cobro se registra el pago y salen el recibo y «Suscripción nueva», sin repetir la cita. Vale desde el webhook, el regreso con `preapproval_id` o con `sync=1`. Plan Parejas igual (las dos citas). Si la hora se ocupó mientras pagaba, «pagada sin hora» como siempre.
- El correo al equipo de esa reserva dice «pago mensual autorizado» y pide emitir el comprobante cuando llegue «Suscripción nueva».
- Aviso nuevo al equipo (Romina, Irene, Alejandro), «Cita confirmada sin primer cobro», una vez por suscripción: si Mercado Pago rechaza el primer cobro, si la suscripción se cancela antes de cobrar o si el cobro no llega en 1 h (lo revisa la revisión de cada 15 min). La cita no se cancela sola: la decide el equipo por WhatsApp. Plazo de 1 h: los 24 primeros cobros medidos desde el 01-oct-2026 llegaron a menos de 16 min.
- Pantalla de confirmación (pago completo, mensual y Parejas): un solo botón, **«Termina tu registro aquí»** (Alejandro, 16-dic-2026), que abre WhatsApp de pacientes con el mensaje ya escrito («Hola, acabo de reservar mi primera sesión en la web y quiero terminar mi registro: …»). Se quitan «Agregar a Google Calendar» y «Otro calendario (Apple, Outlook)»; la invitación llega por correo y `/api/reservas/ics` se queda. Se quedan fecha y hora, modalidad, nutricionista, Meet o dirección, requisitos, plan, monto y la nota de recibos. Con la web remasterizada, esta pantalla toma el diseño de la parte 5 (ver arriba, «Después del pago · unida con la confirmación sin espera»).
- Sin migración de D1 ni secretos nuevos (las marcas del aviso van en `sync_estado`). Spec: `docs/superpowers/specs/2026-12-16-confirmacion-sin-espera-design.md`; plan: `docs/superpowers/plans/2026-12-16-confirmacion-sin-espera.md`.

## 2026-12-20 · publicado (conteo de los pasos de la reserva)

- `/reservar/`: cuenta anónima de los pasos de antes del 4: llegó al paso 1 (elegir acompañamiento), llegó al calendario y tocó una hora. Una vez por pestaña; no cambia nada a la vista y no viaja nada de lo elegido ni de lo escrito. Experimentos `reservar_p1`, `reservar_p3` y `reservar_hora` en `ab_eventos`; sin migración. Hasta ahora solo se contaba desde el paso 4 y no se sabía cuántos empezaban ni cuántos se iban en el calendario.
- Consulta del embudo por día (paso 1 → calendario → hora → paso 4 → enviado): `scripts/embudo-reserva.sql`. Pedido por Alejandro el 20-dic-2026; se publica con su OK del mismo día.

## 2026-12-13 · publicado (pagos rechazados: nombre y validación de tarjeta)

- «Pagos rechazados»: si el rechazo no trae datos, toma nombre y correo de otro pago de la misma cuenta de Mercado Pago (aprobado o devuelto) y junta los intentos con la misma tarjeta y concepto desde otra cuenta. Caso que lo motivó: 3 intentos del 19-nov-2026 que salían «Sin datos en la web» y eran de una persona registrada.
- Los intentos de hasta S/5 se muestran como «validación de tarjeta al suscribirse (no es un cobro)»: Mercado Pago cobra unos soles para validar la tarjeta y los devuelve (Alejandro: «sí, agrega las dos mejoras y publícalo», 13-dic-2026).

## 2026-12-13 · publicado (pagos rechazados en el panel)

- Panel, apartado nuevo «Pagos rechazados», debajo de «Por agendar»: todo lo que Mercado Pago rechazó en 30 días (pagos de la web, links del panel y planes hechos a mano en Mercado Pago), junto por persona. Muestra quién es (nombre, correo y WhatsApp que tenga la base), el plan, cuántos intentos, el motivo en palabras simples, si la tarjeta es de crédito o de débito y cuándo vuelve a cobrar Mercado Pago una cuota mensual. Antes los rechazos de los planes hechos a mano no se veían en ninguna parte.
- Sale como resuelto si después pagó por Mercado Pago. El equipo marca «contactado» y «resuelto» (si pagó por otra vía) en cada caso. Lo ve todo el equipo (Alejandro, 13-dic-2026).
- Igual que «Por agendar» (Alejandro: «¿Podemos alinear ambos?», 13-dic-2026): lo nuevo sale en verde con la etiqueta «Nuevo rechazo» y la campana «🔔 N rechazos nuevos» hasta que alguien toca «Visto» o lo marca contactado o resuelto. Si vuelven a rechazarle un pago después, se resalta otra vez, y si estaba resuelto a mano, se reabre.
- Base: tabla nueva `rechazos_marcas` (migraciones `0028` y `0029`), aplicadas en producción antes de unir.

## 2026-12-12 · publicado (cupón en una línea, botón grande y WhatsApp «Te ayudamos a elegir»)

- Portada, Navidad: el cupón grande se cambia por una línea («−40 % · Navidad de a dos: quien traigas paga 40 % menos, hasta el 21-dic. Ver →»). Con el cupón grande, los clics al botón principal bajaron de 19,5 % a 6,3 % de las visitas. El cupón grande sigue en `/reservar/`.
- Portada, celular: el botón «Mira nuestros planes» ocupa todo el ancho y es un poco más alto. Se queda cuando se apague Navidad.
- Botón flotante de WhatsApp: vuelve a tener texto, ahora «Te ayudamos a elegir» (menos imperativo que el «Escribir ahora» de antes del 29-nov). Con el círculo, los toques bajaron de 5,1 % a 3,2 % de las visitas. Se queda cuando se apague Navidad.
- Mensaje que se escribe solo al tocar el WhatsApp flotante o el del final de la portada: «Hola, vengo de la web y quiero ayuda para elegir mi plan.» (antes «…y quiero agendar una cita.»). Mantiene el comienzo «Hola, vengo de la web y» que lee el equipo.
- Medición: el clic al cupón de la portada se cuenta en `ab_eventos` (experimento `hero_navidad`); antes no se contaba. Sin migración.
- Desde ahora, con `NAVIDAD = false` la portada ya no es igual al tag `default-2026-12-07`: quedan el botón grande en celular y el WhatsApp con texto.
- Diagnóstico de donde sale: `ailab/02-comercial/rediseno-web-conversion/diagnostico-sin-ventas-2026-12-11/REPORTE.md`. Pedido por Alejandro el 12-dic-2026; se publica con su OK.

## 2026-12-08 · publicado (condiciones y apagado automático de Navidad)

- Condiciones de la oferta: la primera cita de los dos se agenda **y se realiza** antes del 31 de diciembre (antes decía «se agenda para este año»). Alejandro confirmó el 8-dic el resto de las condiciones tal como están.
- Apagado automático: el workflow `.github/workflows/apagar-navidad.yml` corre el 22-dic-2026 a las 00:05 de Lima. Pone `NAVIDAD = false`, corre las pruebas y el build, y hace push a main. Comprobado antes de subirlo: con `NAVIDAD = false`, el HTML de `/` y de `/reservar/` es igual al del tag `default-2026-12-07`; solo cambian los nombres de los archivos de `_astro/`.

## 2026-12-07 · publicado (gorros con volumen)

- Portada, Navidad: gorros redibujados con volumen (ala de piel que rodea la cabeza, pliegue, textura y sombra en la frente) y puestos debajo del velo verde de la foto para que tomen su misma luz. Aprobado por Alejandro («actualiza eso en producción», 7-dic-2026).

## 2026-12-07 · publicado (Navidad de a dos)

- Versión de Navidad, prendida con `NAVIDAD = true` en `src/data/temporada.js`. Portada: gorros sobre la foto del equipo, nieve ligera solo en la primera pantalla y un cupón «40 % menos · Navidad de a dos · hasta el 21 de diciembre» con los días que quedan. La sección del Plan Parejas se cambia por la oferta: lo que paga la persona que traes (S/192, 264 y 360 al mes), un ejemplo y las condiciones.
- `/reservar/`, paso 1: banda verde con nieve y el mismo cupón arriba; el video queda igual. La tarjeta del Plan Parejas pasa a ser la oferta, y su detalle (paso `pp`) muestra la oferta. Nuevo link `?plan=navidad`, que abre la oferta.
- La compra de la oferta va por WhatsApp: la reserva no cobra el 40 % a la segunda persona.
- Para volver al diseño de siempre: `NAVIDAD = false`, o el tag `default-2026-12-07` (producción antes de Navidad).
- Aprobado por Alejandro («súbelo a producción y despliega», 7-dic-2026).

## 2026-12-05 · publicado (venta del Plan Parejas abierta)

- `/reservar/?plan=parejas`: se abre la compra en la web (`PAREJAS_ABIERTAS = "1"` en producción). El WhatsApp queda como vía para dudas.
- Sigue apagado el cambio de monto en Mercado Pago (`MP_CAMBIO_MONTO = "0"`): si en una pareja mensual sale una persona, el equipo arma a mano la membresía de quien sigue.
- Aprobado por Alejandro («hazlo», 5-dic-2026).

## 2026-12-05 · publicado (medición del paso 4 de la reserva)

- `/reservar/`, paso 4: cuenta anónima de hasta dónde llega cada hora apartada: llegó al formulario, escribió algo, dejó nombre y WhatsApp, tocó «Pagar», datos aceptados. No cambia nada a la vista y no viaja nada de lo escrito. Experimentos `reservar_p4`, `reservar_p4_escribe`, `reservar_p4_contacto` y `reservar_p4_enviado` en `ab_eventos`; sin migración.
- Para qué: decidir con datos si conviene pedir nombre y WhatsApp en una pantalla previa al formulario de pago. Del 11-oct al 29-nov-2026, 79 horas apartadas vencieron sin que se enviara el formulario y no se sabe si esas personas llegaron a escribir.
- Con el Plan Parejas no cuenta «dejó nombre y WhatsApp» (ese formulario tiene otros campos); hoy su venta está cerrada.
- Aprobado por Alejandro («publicala», 5-dic-2026).

## 2026-12-04 · publicado (condiciones del Plan Parejas)

- Condiciones, 3d «Plan Parejas»: quién paga; la penalidad por mes con su monto (S/145 Acompañamiento, S/95 Constancia; 0 desde el tercer cobro); si sale una persona, la otra sigue con una membresía propia, que hay que autorizar hasta 24 h antes del siguiente cobro o el plan termina sin otra penalidad; antes del primer cobro o a menos de 24 h solo se cancela a las dos; un cobro fallido o la cancelación desde Mercado Pago cancela a las dos. El resumen del paso 4 suma el punto «Plan Parejas». `CONDICIONES_VERSION` 2026-12-04.2. Pedido por Alejandro (4-dic-2026).

## 2026-12-04 · publicado (error «de el documento» en la compra para otra persona)

- /reservar/, sesión para otra persona: con un carnet o pasaporte mal escrito, el error decía «Revisa el número de el documento del paciente.»; ahora dice «Revisa el número del documento del paciente.». Aprobado por Alejandro (4-dic-2026).

## 2026-12-04 · publicado (Plan Parejas pagable en la web, con la venta cerrada)

- Llega todo lo necesario para vender el Plan Parejas en /reservar/: bloque de 2 h seguido con la misma nutricionista, datos de Paciente 1 y Paciente 2, un solo pago o una sola autorización mensual, correos para cada uno, una fila por persona en el panel y en la Base Maestra, «Link de pareja» para las citas siguientes, y cancelación de una persona o de las dos con su penalidad. Detalle en `docs/superpowers/specs/2026-12-02-parejas-compra-web-design.md`.
- **La venta sigue cerrada:** `PAREJAS_ABIERTAS = "0"` en producción, así que /reservar/?plan=parejas termina en WhatsApp como hasta hoy. Se abre poniéndolo en "1".
- `MP_CAMBIO_MONTO = "0"`: no se hizo la prueba de cambio de monto en Mercado Pago (Alejandro, 4-dic-2026). Si sale una persona de una pareja mensual, el equipo arma a mano la membresía de quien sigue (traspaso).
- Condiciones: sección «3d. Plan Parejas» (borrador), `CONDICIONES_VERSION` 2026-12-04.
- Migraciones `0025_parejas`, `0026_traspaso_por` y `0027_traspaso_explicito`, aplicadas en producción antes del merge.
- Pedido y aprobado por Alejandro («subelo a produccion directamente», 4-dic-2026).

## 2026-12-03 · publicado (fin de Black Friday)

- Termina Black Friday: se quitan de la portada y de /reservar/ la franja con cuenta regresiva, la estrella, los tachados, los porcentajes, la nota y el texto «Ver los planes con descuento», también del código (ya estaban ocultos desde el 02-dic a medianoche). El servidor deja de tener el 10 % del mes suelto: cobra siempre el precio regular. Los precios no cambian. Se queda lo que llegó en la misma rama y no era de la campaña (WhatsApp en círculo, Plan Parejas en el paso 1, paso 2 ordenado, video en el paso 1). Pedido por Alejandro (3-dic-2026). Para reusar el diseño: tag `black-friday-hasta-1dic-2026-11-29`.

## 2026-12-02 · publicado (play blanco y brillo del «Nuevo»)

- Testimonios (portada y /testimonios/): el botón de reproducir pasa a blanco, para que el terracota quede solo en los botones que llevan a los planes.
- /testimonios/: el testimonio «Nuevo» tiene un halo que late en el borde, un reflejo que cruza la portada (se apaga al reproducir) y la estrella destella.

## 2026-12-02 · publicado (testimonio de Frank Hurtado, «Nuevo» y botón a planes en /testimonios/)

- Nuevo testimonio en video (Frank Hurtado).
- /testimonios/: el último testimonio subido sale primero, con borde de color y la etiqueta «Nuevo».
- /testimonios/: botón flotante «Ellos ya empezaron. Mira cómo empezar tú →» que lleva a los planes (evento `testimonios_planes`).
- /testimonios/: sin el WhatsApp flotante, para que no compita con el botón a planes (sigue en la portada).

## 2026-12-02 · publicado (testimonio de Adriana y botón «Ver todos»)

- Nuevo testimonio en video (Adriana).
- Portada en computadora: botón «Ver todos los testimonios» bajo el carrusel, que lleva a la cuadrícula de /testimonios/.

## 2026-12-02 · publicado (testimonio de Jesús Dueñas)

- /testimonios/ y portada: se suma el video de Jesús Dueñas.

## 2026-12-02 · publicado (cartel de WhatsApp: círculo desde la entrada, se abre a los 10 s)

- El círculo está desde que se entra a la reserva (ya no espera a que se vea un precio). En celular entra solo el círculo y a los 10 s el cartel se abre y no se recoge. En computadora, abierto desde el inicio.

## 2026-12-02 · publicado (cartel de WhatsApp de la reserva: verde y siempre abierto)

- El cartel «¿No sabes cuál elegir? Escríbenos» es todo verde con texto casi negro, y en celular queda abierto en todos los pasos (ya no se recoge). Reemplaza lo de los 5 s de la entrada de abajo. Pedido y aprobado por Alejandro (2-dic-2026).

## 2026-12-02 · publicado (botón de la portada y WhatsApp dentro de la reserva)

- El botón principal de la portada dice «Mira nuestros planes →» para todos. Termina la prueba de textos entre «Descubre tu plan» y «Mira precios aquí».
- `/reservar/`: botón flotante de WhatsApp con la etiqueta «¿No sabes cuál elegir? Escríbenos». Hasta ahora la reserva no tenía ninguno. En computadora la etiqueta queda fija; en celular entra el círculo y la etiqueta sale a los 5 s en cada paso y se recoge. En el paso 1 aparece cuando el primer precio ya estuvo en pantalla. No sale en el detalle del Plan Parejas ni mientras se escribe en el formulario (celular).
- Mensaje: «Hola, vengo de la web y tengo una duda sobre los planes.» (decisión del 22-nov-2026). Sección `reservar_dudas`.
- Pedido y aprobado por Alejandro (2-dic-2026).

## 2026-11-30 · publicado (cambios y devoluciones, titular RUC 10; requisitos de Culqi)

- Condiciones, punto 7b «Cambios y devoluciones» (requisito de Culqi para aprobar el comercio): qué datos mandar (DNI, nombres completos, correo, servicio, fecha de pago y de cita), por WhatsApp o ajlnutricion@gmail.com, devolución procesada en 72 horas por el medio que prefiera el paciente, y horario de atención. Pie de página con «Términos y condiciones» (el enlace «Cambios y devoluciones» se quitó el mismo día a pedido de Joaquín). Titular legal: de FJ INVESTMENTS S.A.C. (RUC 20609894963) a Alejandro Juan Loayza Jordan (RUC 10745825694) en condiciones, privacidad (versión 1.11), Libro de Reclamaciones y schema, porque la cuenta Culqi es de su RUC 10. `CONDICIONES_VERSION` 2026-11-30. Pedido de Joaquín y Alejandro (30-nov-2026).

## 2026-11-30 · publicado («Por agendar»: documento y correo de quien paga)

- Panel, «Por agendar»: las suscripciones hechas a mano en Mercado Pago que siguen «sin asignar» muestran el documento y el correo de quien paga y a nombre de quién está la tarjeta, para reconocer de qué paciente son. El buscador también encuentra por DNI o correo. Los datos salen del pago (la suscripción solo trae el nombre de la cuenta) y se guardan con cada cobro; los cobros anteriores se completan solos, de a 3 por revisión de cada 15 min. No une a nadie: asignar sigue siendo con «Agendar». Migración `0024_quien_paga.sql` (solo agrega columnas).
- Corrección del mismo día: Mercado Pago pone como «documento de quien paga» el RUC de una empresa, igual en todos los cobros; ya no se muestra ni se guarda. El documento que identifica es el del titular de la tarjeta.
- Pedido y aprobado por Alejandro (30-nov-2026).

## 2026-11-30 · publicado (pestaña «Disponibilidad» del panel)

- Panel: pestaña nueva «Disponibilidad». Quien entra al panel cambia sin código ni publicación cuándo vende horas la web: un día o desde una fecha, por nutri (no viene, solo video, solo presencial, otras horas, segundo tramo) y para el equipo (cerrar el día, consultorio, almuerzo, topes). El mes muestra cuánto queda por vender cada día, y antes de guardar se ven las citas que quedan fuera; nada se mueve ni se cancela solo y no se avisa a nadie. Se puede deshacer lo recién guardado y hay historial. Los cambios de un día (de una nutri, cierre o consultorio) dejan un evento de aviso «(panel)» en el Google Calendar, solo en producción (variable `DISPONIBILIDAD_CALENDARIO`): la versión de prueba no escribe en el calendario ni permite aplicar la migración de eventos. Horarios, consultorio, almuerzo y topes salen del código y pasan a D1 (migración `0023`): si la web no puede leerlos, no muestra horas y avisa. Los eventos con hora de Google siguen bloqueando como antes; los de día completo con palabras clave («no viene», «solo virtual», «feriado») dejan de contar cuando se corra la migración de los eventos. Pedido de Alejandro (26 a 28-nov-2026). **Antes de publicar, seguir «Puesta en marcha de Disponibilidad» en `DESARROLLO.md`.** Todavía sin publicar ni probar con Google real.
- Pedido y aprobado por Alejandro (30-nov-2026); pidió publicarlo sin esperar al cierre de Black Friday. Pendiente: migrar los eventos de Google (paso 6 de la puesta en marcha).

## 2026-11-29 · publicado (video en el paso 1 de la reserva)

- `/reservar/`, paso 1: el video «cómo trabajamos» entra solo y en silencio, en el lugar del recuadro «Todos incluyen». Se maneja con los controles normales del navegador al tocarlo; encima solo lleva un ícono para activar el sonido (arriba a la derecha) y los subtítulos van debajo. Sin el fondo crema alrededor de los planes.
- Medición anónima nueva en `ab_eventos` (`video_reservar`, `video_reservar_silencio`); sin migración. Cuenta también a quien entra directo a `/reservar/` sin pasar por la portada (variante `-`).
- En una campaña se puede cambiar el video: el paso 1 y la portada usan hoy el mismo archivo; los pasos están en la cabecera de `src/components/VideoPaso1.astro`.
- Pedido y aprobado por Alejandro (29-nov-2026); pidió publicarlo sin esperar al cierre de Black Friday. Falta probarlo en un teléfono real y en el navegador de Instagram.

## 2026-11-29 · publicado (planes: las sesiones primero y «+ acompañamiento continuo» debajo)

- Portada, tabla de planes: cada fila dice primero «N sesiones al mes» y debajo «+ acompañamiento continuo»; antes era un rótulo en mayúsculas encima. Nombre, precio y botón quedan alineados (también durante Black Friday). Sin cambios de precios ni de enlaces.
- Pedido y aprobado por Alejandro (29-nov-2026).

## 2026-11-29 · publicado (cambios y cancelación de paquetes, y S/80 por mover tarde)

- Mover una cita con menos de 48 horas cuesta S/80 (antes S/40), en condiciones, en el paso 4 de la reserva y en su resumen. Quien compró antes aceptó S/40.
- `CONDICIONES_VERSION` final: 2026-11-29.3. Pedido y aprobado por Alejandro (29-nov-2026).
- Condiciones, punto 3c: la política de cambios y cancelación aprobada el 11-nov-2026. Resumen del paso 4 y preguntas frecuentes dicen lo mismo. `CONDICIONES_VERSION` 2026-11-29.2.

## 2026-11-29 · publicado (limpieza de la portada, evaluación sin descuento y preguntas frecuentes)

- Planes: fuera la tarjeta de Black Friday, su estrella y la nota explicativa (repetían la franja de arriba). Los tachados y porcentajes siguen; en `/reservar/` la nota se mantiene.
- Evaluación: el texto termina en «Empieza por acá.» y se quita el recuadro de «Los S/80 se descuentan…».
- Preguntas frecuentes: «Resuelve tus dudas antes de escribirnos.» Ubicación: «Nos encontramos en Lince».
- **La evaluación ya no se descuenta de ningún plan:** fuera de `/reservar/` («30 minutos con el equipo»), del resumen del checkout y de las condiciones del servicio. `CONDICIONES_VERSION` sube a 2026-11-29; quien compró antes aceptó la versión anterior.
- Preguntas frecuentes: «decides con tu nutricionista» y la respuesta sobre cancelar ahora dice lo mismo que las condiciones (pago mensual con diferencia; sesión única y evaluación, hasta 48 horas antes).
- Pedido y aprobado por Alejandro (29-nov-2026).

## 2026-11-29 · publicado («Una sola sesión» debajo del Plan Parejas en la portada)

- Portada: el orden de la sección de planes queda como en `/reservar/`: planes con acompañamiento → Plan Parejas → una sola sesión → formas de pago. Dentro de la tarjeta de Parejas ya no se repiten las formas de pago (siguen en `/reservar/`).
- Pedido y aprobado por Alejandro (29-nov-2026). No depende de la campaña.

## 2026-11-29 · publicado (Black Friday, hasta el 1-dic-2026)

- Portada y `/reservar/` (pasos 1 y 2): franja dorada con la cuenta regresiva en bloques grandes, estrella «Hasta 26 %», precios tachados y porcentajes, en negro y dorado. El Plan Parejas, la sesión única y la evaluación no llevan descuento.
- Mes a mes: 10 % menos (S/288, S/396, S/540) en el pago único; el servidor cobra ese monto. Paquetes de 3 y 6 meses, pago mensual y penalidad, sin cambios. Los links del panel que no pasan por «apartar» no cambian.
- **Extendida un día el mismo 29-nov (Alejandro): cierra el martes 1-dic a las 11:59 p. m.**, no el lunes 30.
- Termina sola el 2-dic a las 00:00 (Lima): la campaña deja de verse y el servidor vuelve a cobrar el precio regular, sin publicar nada. Después queda retirar su código (a mano; ver `docs/superpowers/plans/2026-11-29-black-friday.md`).
- Pedido y aprobado por Alejandro (29-nov-2026). Sin migraciones ni secretos nuevos.

## 2026-11-29 · publicado (WhatsApp en círculo, Plan Parejas en el paso 1 y orden del paso 2)

- Botón flotante de WhatsApp: queda solo el círculo con el ícono, sin «Escribir ahora» (Alejandro, 29-nov-2026).
- `/reservar/`, paso 1: el Plan Parejas va antes de la sesión única y la evaluación, muestra «desde S/275 al mes, cada uno» y abre su detalle (paquetes, precios y botón a WhatsApp) en vez de mandar directo a WhatsApp. Link directo: `/reservar/?plan=parejas`. Sigue sin checkout para dos personas. Ojo: el 22-nov se había quitado el «desde S/275» del aviso de la portada; ese aviso no cambia.
- `/reservar/`, paso 2: las duraciones van de la más barata al mes a la más cara (6 meses, 3 meses, mes a mes) y ninguna lleva «Recomendado» (decisiones de Alejandro del 23-nov-2026, que solo habían llegado a la versión de prueba). Los paquetes dicen «Puedes pagarlo mes a mes o en cuotas» mientras el pago mensual esté abierto.
- Textos: el cobro mensual automático es solo con tarjeta de crédito o débito, sin Yape (decisión del 23-nov-2026); `CONDICIONES_VERSION` sube a 2026-11-23.
- Pedido y aprobado por Alejandro (29-nov-2026). Estos cambios no dependen de la campaña: se quedan cuando termine.

## 2026-11-27 · publicado («Por agendar»: conteo solo, aviso de pago nuevo y vistas)

- Panel, «Por agendar»: ya no pide «Revisar». Las citas usadas se cuentan solas a partir de las agendadas en la web para ese paciente y plan; «Ajustar» queda para lo que no se reconozca.
- La sección es plegable y su título avisa «pagos nuevos» hasta que se agendan las citas o alguien pulsa «Visto».
- Vistas «Por agendar», «Cobran pronto» y «Todas», buscador por nombre, columna «Próximo cobro» y orden por fecha en ambos sentidos. Salen también las hechas a mano que aún no cobran.
- «Renovación Constancia» es un pago aparte: sus citas no cuentan contra una suscripción.
- Pedido y aprobado por Alejandro (27-nov-2026), directo a producción. Requirió la migración 0022; el worker de tareas programadas no cambia.

## 2026-11-26 · publicado (citas por agendar con cada cobro)

- Panel: nueva sección «Por agendar», arriba de todo. Dice a quién le faltan citas de sus cobros mensuales (de la web y de los planes hechos a mano en Mercado Pago), permite agendar desde la fila con el link de un solo uso (queda unido a esa suscripción) y ajustar la cuenta a mano. Las suscripciones que ya habían cobrado salen «por revisar» hasta que el equipo anota una vez cuántas citas llevan. Lo pidió Alejandro (26-nov-2026).
- Correo a Romina, Irene y Alejandro en cada cobro mensual: los intermedios de la web (el primero y el último ya avisaban) y los de planes hechos a mano. Los planes hechos a mano no reciben recibo, baja ni penalidad de la web.
- Revisión de cobros cada 15 minutos (respaldo del aviso de Mercado Pago). El respaldo diario ahora espera entre consultas y reintenta, para evitar los errores 429 del 13 al 24-nov.
- Publicado con aprobación de Alejandro (26-nov-2026), directo a producción. Requirió la migración 0021 y volver a desplegar el worker de tareas programadas.

## 2026-11-25 · publicado (sábado 28-nov sin tope)

- Agenda web y links: el sábado 28-nov-2026 no tiene tope de horas, ni el del equipo (480 min) ni el de cada nutricionista (300 min). Siguen las demás reglas: horario de cada una, consultorio, almuerzo, ausencias y cruces. Nueva lista `SIN_TOPE_FECHAS` en `server/reservas/constantes.mjs`; pasada la fecha se puede borrar. Pedido y aprobado por Alejandro el 25-nov-2026.

## 2026-11-23 · publicado (bugs del pago en /reservar/)

- /reservar/: si la hora apartada se vencía justo al tocar «Pagar» (el servidor responde que el plazo terminó), la página volvía al calendario pero, al elegir otra hora, el botón «Pagar» del paso 4 quedaba desactivado y no respondía hasta recargar, y al recargar se perdía lo escrito. Ahora el paso 4 siempre abre con «Pagar» activo. Encontrado en la auditoría de la web del 23-nov-2026; arreglo autorizado por Alejandro el 23-nov-2026. Publicado con aprobación de Alejandro.
- /reservar/ y /reservar/reubicar/: un doble toque en una hora del calendario mandaba dos pedidos de «apartar»; la primera hora quedaba retenida sin que nadie la pagara hasta que vencía su plazo, y otra persona no la podía elegir. Ahora, mientras se aparta (o se guarda) una hora, los demás toques en horas se ignoran; al terminar, con éxito o con error, se puede volver a elegir. Encontrado en la auditoría de la web del 23-nov-2026; arreglo autorizado por Alejandro el 23-nov-2026. Publicado con aprobación de Alejandro.

## 2026-11-23 · publicado

- La web deja de decir «vida real» hacia afuera (decisión del ADN, 22-nov-2026: es palabra interna; hacia afuera, «sin renunciar a tu vida»). Cambian la descripción para Google (`SITE_DESCRIPTION` y la de `Layout.astro`), el pie de página, la llamada final, la pregunta sobre restaurantes, el título «Estructura sin renunciar a tu vida» y la página de condiciones. Publicado con aprobación de Alejandro.

## 2026-11-22 · publicado (evaluación, Plan Parejas sin «desde», cookies)

- Plan Parejas: el aviso «Nuevo» de la portada y la tarjeta de /reservar/ ya no dicen «desde S/275 al mes cada uno» (justo debajo aparecía el plan individual de 3 meses a S/270 y la pareja parecía más cara). El aviso dice «Plan Parejas · para venir de a dos» y la tarjeta, «Lo coordinamos por WhatsApp». Aviso de cookies en el celular más compacto (márgenes, letra y botones), con el mismo texto y los dos botones iguales, para que tape menos la portada del video. Alejandro, 22-nov-2026.
- Portada, preguntas frecuentes y /reservar/: ya no se anuncia la evaluación del primer mes de los planes de 2 y 4 sesiones (la etiqueta «+ 1 evaluación el primer mes», la nota «La evaluación: al cierre del primer mes…», la frase de la pregunta «¿En qué se diferencia cada plan?», la línea del detalle del plan y la de «Incluye» y las tarjetas del paso 2 de /reservar/). La evaluación sigue existiendo y la agenda la sigue contando (`firstMonthEval`). Decisión de Alejandro, 22-nov-2026. El banner de WhatsApp y el guion todavía la mencionan.

## 2026-11-22 · publicado (video y plan parejas)

- Plan Parejas en la web, como producto de lanzamiento con la etiqueta «Nuevo» (decisión de Alejandro del 22-nov-2026). Portada: un aviso «Nuevo · Plan Parejas» arriba de los planes, que lleva al bloque nuevo, justo debajo de los planes individuales. Los textos son los del banner aprobado (`banner-parejas`): 5 sesiones a S/275 al mes cada uno, 7 sesiones ★ Recomendado a S/325, y 1 mes sin paquete a S/420 cada uno. /reservar/ (paso 1): una tarjeta «Para venir de a dos». Se compra por WhatsApp, con el mensaje «Hola, vengo de la web y quiero el Plan Parejas.» y la conversión registrada como `parejas` / `reservar_parejas`. El checkout no lo vende: todavía no registra a dos personas. Publicado con aprobación de Alejandro (22-nov-2026).
- Portada: sale «Así funciona» (los 5 pasos con dibujos; `HowItWorks.astro` queda en el repo por si se vuelve) y entra el video «cómo trabajamos» (1:24, el mismo de la F6 del WhatsApp), horizontal en todos los tamaños (lo eligió Alejandro; el vertical queda en el repo sin usarse), con el título «Mira cómo te acompañamos» arriba del video y el botón «Ver los planes →». Antes del play, el video tiene una portada: un cuadro del propio video (Alejandro y la foto del equipo) con velo oscuro, «Así es nuestro asesoramiento», «Tu sesión, tu plan y cómo te acompañamos», el play al centro y la duración. Los textos los propuso la IA y están por confirmar. Sin autoplay, no baja nada hasta el play (solo la imagen de portada), subtítulos en español activables y una portada que asoma en la primera pantalla del celular (390 × 844 y 390 × 620). Mide play, 50 % y 100 % en GA4 (`video_start`, `video_progress`, `video_complete`) y en `ab_eventos` (experimento `video_como_trabajamos`, por `/api/ab`, con la versión del botón del hero). Migración `db/d1/0020_ab_video.sql` aplicada en prueba y en producción el 22-nov-2026, con respaldo previo de la tabla. Publicado con aprobación de Alejandro. Lo pidió Alejandro (22-nov-2026).

## 2026-11-22 · publicado

- /reservar/ y /agenda/: se puede reservar para pacientes desde los 5 años (antes, desde los 10). La lista de años de la fecha de nacimiento empieza 5 años atrás y la web y el servidor aceptan de 5 a 100 años, tanto si la sesión es para quien paga como si es para otra persona. Antes un padre no podía pagar en la web la sesión de un hijo de 5 a 9 años. Lo pidió Alejandro (decisión 3 del rediseño web: se atiende desde los 5 años, siempre con un adulto).
- /reservar/ y /agenda/: si el paciente tiene menos de 14 años aparece una casilla obligatoria, «Soy su padre, madre o tutor y doy mi consentimiento para el tratamiento de sus datos», que la web y el servidor validan. En /reservar/ quien paga tiene que ser mayor de edad: con «La sesión es para mí» marcada y menos de 18 años, el error pide desmarcarla y escribir primero los datos de un adulto (Alejandro, 22-nov-2026). Política de privacidad 1.10: la sección 10 dice que se atiende desde los 5 años con un adulto presente, que quien paga en la web tiene que ser mayor de edad, que el consentimiento de un menor de 14 lo da su padre, madre o tutor y que, entre 14 y 17, también consiente el adulto que lo acompaña. Publicado con aprobación de Alejandro (22-nov-2026); el texto legal queda pendiente de revisión de Joaquín.

## 2026-11-21 · publicado

- Selector de horas de /reservar/, /reservar/reubicar/ y /agenda/: si la persona mueve el calendario o toca un filtro antes de que carguen los horarios, la página ya no se rompe. Se queda en «Buscando horarios…» (o en el aviso de error) hasta que llegan. Si cambia de filtro dos veces seguidas, la respuesta vieja ya no pisa a la nueva. Y si el servidor devuelve una respuesta incompleta, se muestra «No pudimos cargar los horarios» en vez de un error. El error («e.datos.nutricionistas») se vio en Clarity el 21-nov-2026. Publicado con aprobación de Alejandro.

## 2026-11-19 · publicado

- /reservar/ y /agenda/: topes de lunes a viernes más altos. Cada nutricionista atiende hasta 4 horas por día (antes 3) y el equipo hasta 6 horas por día entre todas (antes 5). El sábado sigue igual: 5 horas por nutricionista y 8 el equipo. Lo pidió Alejandro.
- Política de privacidad 1.9: la sección 2.7 pasa a cubrir los mensajes por WhatsApp y TikTok, además de Messenger e Instagram, y dice que el resumen de cada conversación se guarda en Supabase. La tabla 4 suma a OpenRouter (Gemini y DeepSeek resumen las conversaciones y transcriben audios), que ya se usaba y no estaba nombrado; Supabase y Contabo se actualizan. El aviso de respuestas automáticas y la fila de Anthropic quedan para cuando el agente de ventas empiece a responder (borrador en `ajl-crm/docs/app-review/2026-11-19-borrador-politica-respuestas-automaticas.md`). Aprobado por Alejandro.

## 2026-11-16 · publicado

- Aviso si la agenda web se cae: cada 15 minutos, el cron revisa lo mismo que usa /reservar/ (Google Calendar y las reservas). Si falla dos veces seguidas (con 20 segundos entre una y otra), les manda un correo a Joaquín y a Alejandro (secreto `AVISOS_RESPALDO`) con el error. Si es `invalid_grant`, el correo agrega cómo reautorizar. Mientras siga caída, el aviso se repite cada 3 horas, y llega otro cuando vuelve. El 14-nov venció el permiso de Google y la agenda estuvo caída casi un día sin que nadie se enterara. Lo pidió Alejandro.

## 2026-11-13 · publicado

- Pago único: si se devuelve el total del pago en Mercado Pago, la cita se cancela sola, igual que con «Cancelar» del panel: la hora queda libre, se borra el evento del calendario y el equipo recibe «Cita cancelada» con el motivo (devolución y número de pago). En el panel queda «Cancelada por devolución», hecha por «Mercado Pago (devolución)». Al paciente no se le escribe. No cancela si la devolución es parcial, si era el pago duplicado (la reserva tiene otro pago aprobado), si la cita ya pasó, ni en pagos mensuales (las suscripciones se ven a mano). El 12-nov se devolvió la evaluación de prueba de Nico Borda y su cita siguió viva hasta que Romina la canceló a mano. Lo pidió Alejandro.
- Suscripciones: si Mercado Pago avisa un cobro cuando todavía está pendiente, la web vuelve a preguntar a los 15 segundos (antes se quedaba como no pagado y el paciente no recibía su recibo; pasó con el cobro de prueba del 12-nov). Vale también para el pago único de reservas.
- Suscripciones: un plan que se paga más de 24 h después de que la web lo creó, en un link que nadie había pagado, ya no se asigna al paciente de ese link: el equipo recibe «Pago en un link viejo: asignarlo a mano» con titular y correo de quien pagó, y al paciente del link no le llega nada. El 12-nov un paciente pagó con un link a mano el plan del link de otra paciente de 5 días antes, y la web le mandó a ella el recibo. No cancela nada en Mercado Pago.
- Suscripciones: respaldo diario a las 8:00 (mismo cron que el resumen). Revisa los cobros de las suscripciones activas y registra los que Mercado Pago aprobó sin avisar (manda el recibo como siempre). Si recupera algo o falla, avisa solo a Joaquín y a Alejandro (secreto `AVISOS_RESPALDO`); sin novedades no manda nada. Lo pidió Alejandro.

## 2026-11-12 · publicado

- /reservar/: el mismo día solo se ofrecen horas que empiezan dentro de 1 hora o más (a las 3:10 p. m., la primera es la de las 5:00). El panel del equipo, al editar una cita, sigue sin margen. Lo pidió Alejandro.
- /reservar/ y /reservar/reubicar/: se puede reservar el mismo día. El calendario empieza hoy y ofrece las horas de hoy que aún no empiezan (con los mismos topes y bloqueos de siempre). Antes la primera fecha era mañana. Lo pidió Alejandro.

## 2026-11-11 · publicado

- Panel: «Cobrar con suscripción» pasa a ser la tercera forma de pago de «Generar link de reserva»: «Mensual, ya tiene cita (no agenda)». Pide el nombre del paciente y crea el mismo link de un solo uso de antes (`/suscribirse/?l=…`, vence en 7 días, no agenda cita), para quien ya tiene su cita, como una renovación. Mismas cuotas que «Mensual automático» (comprobado en los 6 casos) y el resumen avisa la penalidad. Se apaga igual que el mensual: 1 mes, sueltas o pago mensual cerrado. Lo pidió Alejandro: 3 de las 7 suscripciones activas salieron de ese módulo, así que no se borró, se unificó.
- Panel: la tabla «Suscripciones» pasa al final del panel, plegada («casi nunca lo usamos», Alejandro). Junto al título dice cuántas están activas o, en rojo, cuántas tienen cobro fallido o penalidad pendiente, para que no se pierdan estando plegada.
- Pagos rechazados por `cc_rejected_time_out` (el banco o Mercado Pago no respondieron a tiempo): ahora dicen «reintentar con la misma tarjeta», al paciente en /reservar/listo y al equipo en «Intento de pago», en vez de «otra tarjeta o Yape». El 10-nov-2026 un cobro de S/270 pasó así al segundo intento. En «Intento de pago» también sale el código tal cual lo da Mercado Pago (lo pide su soporte), y un código desconocido ya no dice «Rechazado · Rechazado».
- Pago único: la preferencia de Mercado Pago lleva `items.category_id = services`, uno de los campos que Mercado Pago recomienda para su calidad de integración y la aprobación de pagos.

## 2026-11-10 · publicado

- /reservar/, paso 4 «Datos de pago»: arriba los datos de quien paga (son los que recibe Mercado Pago, para que su antifraude reconozca a quien paga) y la casilla «La sesión es para mí», marcada; desmarcada, se despliega «¿Para quién es la sesión?» con los datos del paciente (correo opcional: si no lo pone, la invitación le llega a quien paga). Antes del botón, 4 advertencias de soporte de Mercado Pago (tu dispositivo y tu red, compras por internet y cupo, entrar con tu cuenta o Yape, no repetir enseguida); en pago mensual, «solo tarjeta». Se carga el script de seguridad de Mercado Pago (Device ID). Si pagó otra persona, también recibe la confirmación, y el correo al equipo dice quién pagó. La suscripción (recibos, cancelar, penalidad) es de quien paga, y la deuda previa se revisa por el DNI del paciente y el de quien paga.
- /reservar/listo, pago único rechazado: dice el motivo real («No es tu banco: fue un filtro de seguridad de Mercado Pago», cupo, datos de tarjeta…), qué revisar antes de reintentar, el n.º de operación y otras formas de pagar: «Volver a pagar (Yape u otra tarjeta)» y «Pagar por WhatsApp (Yape o transferencia)». En pago mensual no cambia: el rechazo y el reintento con otra tarjeta los maneja Mercado Pago en su página, porque sigue reintentando la misma tarjeta y ofrecer otro medio arriesga un cobro doble. En el panel, un rechazo mensual lo advierte.
- /suscribirse: las mismas advertencias antes de pagar; se corrige «tarjeta o Yape» (el pago mensual es solo con tarjeta).
- Panel: «Generar link de reserva» con selectores (plan, duración, forma de pago: un solo pago o mensual automático) en lugar de la tabla de 11 links; el link es el mismo de antes y generarlo no crea nada en Mercado Pago. En «No pagaron», la columna «Intento de pago» con el motivo real del último intento, qué hacer y el n.º de operación con «Copiar»; si pagó otra persona, aparece bajo el paciente.
- Base: migración `0019_pagador_y_motivo.sql` (datos de quien paga en `clientes`; `detalle` = status_detail en `pagos` y `suscripcion_cobros`). Spec: `docs/superpowers/specs/2026-11-10-datos-de-pago-y-rechazos-design.md`.
- Agenda: solo el jueves 12-nov-2026, Jussara atiende también a las 9 a. m., presencial o por video. Es una «apertura» con fecha (campo nuevo `aperturas` en `src/data/nutricionistas.js`): esa hora el consultorio abre para ella, y los demás jueves sigue desde las 10. Lo pidió Alejandro.
- Agenda: los miércoles Jussara atiende de 9 a. m. a 5 p. m. (antes desde las 10), presencial o por video. Para eso el consultorio abre a las 9 los miércoles en el motor de horas (web, links de agenda y panel). No cambia a nadie más: ese día nadie empieza antes de las 11. El horario público del sitio sigue diciendo 10 a. m. Lo pidió Alejandro.
- Política de privacidad, versión 1.8: sección 2.7 sobre los mensajes por Facebook Messenger e Instagram (qué recibimos, para qué y dónde se guardan: Chatwoot en nuestro servidor de Contabo en Estados Unidos), su finalidad en la tabla 3, Contabo en la tabla 4, su plazo en la sección 5 y la sección 7.1 «Cómo pedir que borremos tus datos» (ancla `#borrar-datos`, para la URL de instrucciones de borrado del panel de Meta). En 4.1 ya no se afirma cifrado en reposo para ese servidor. Lo pide el App Review de la app AJL para responder desde Chatwoot.

## 2026-11-09 · publicado

- Termina la campaña Cyber Wow: se quitan de la portada y de /reservar/ la franja, la estrella, los tachados y los porcentajes, también del código (ya estaban ocultos desde el 08-nov a medianoche). Los precios no cambian. Para reusar el diseño: tag `cyber-wow-2026-11-02`.

## 2026-11-07 · publicado

- Panel de reservas, columna «Pago» de los pagos web: arriba va lo que recibe AJL tras la comisión de Mercado Pago («Recibimos S/257,70») y debajo lo que pagó el cliente («Cliente pagó S/270»). Los pagos sin neto guardado (los de antes del 26-oct-2026) muestran el bruto con «Neto sin dato: ver en Mercado Pago». El CSV y la copia para la base maestra no cambian (bruto en O, neto en P).
- Panel: ya no se puede cobrar el mes a mes con suscripción, porque cobraría cada mes sin fin hasta que alguien lo cancele. En «Cobrar con suscripción» solo quedan 3 y 6 meses (el servidor también rechaza el mes a mes), y en «Links de reserva web» las filas de mes a mes ya no tienen «Copiar (mensual)», solo el link de pago único.
- /reservar/: el plan de 1 mes (1, 2 o 4 sesiones) se paga una sola vez, con tarjeta (en cuotas si es de crédito) o Yape. Al elegir «1 mes» ya no aparece «¿Cómo quieres pagar?»: pasa directo al calendario. Un link con `meses=1&forma=mensual` abre el pago único, y el servidor rechaza el cobro automático en 1 mes. Los paquetes de 3 y 6 meses siguen con las dos formas. Condiciones del servicio, versión 2026-11-06: el punto 3b ya no ofrece cobro automático en el plan de 1 mes.
- Panel, suscripciones: la columna «Cuota» muestra arriba lo que nos dejó Mercado Pago en el último cobro aprobado («Recibimos S/257,70») y debajo lo que se le cobra al cliente («Cliente paga S/270»). Sin cobro aún, «Aún sin cobro»; con cobro pero sin neto guardado, «Neto sin dato: ver en Mercado Pago».
- Citas virtuales: el Meet de cada cita nueva (web, links y cambio a virtual desde el panel) queda con acceso abierto, así el paciente con Hotmail u otro correo sin cuenta de Google entra sin esperar a que lo acepten. La nutricionista de la cita va como invitada del evento (correo del secreto `CORREOS_EQUIPO`); si el panel la reasigna, la invitación pasa a la nueva y se conservan los demás invitados. Requiere la Google Meet API (activada el 02-nov-2026 en el proyecto `ajl-nutricion-forms`) y el permiso nuevo `meetings.space.settings`: Alejandro volvió a autorizar con `scripts/google-oauth.mjs` el 07-nov-2026, con el cliente OAuth `ajl-agenda`. Sin el permiso, el Meet queda como antes y la cita se crea igual (probado en la versión de prueba: Google responde 403 y la cita sale con su Meet).

## 2026-11-03 · publicado

- Links de agenda: el paso de identificación pide el tipo de documento (DNI, carné de extranjería o pasaporte). Antes solo aceptaba DNI de 8 dígitos y un paciente con carné de extranjería no podía agendar. Un paciente se reconoce por el tipo y el número.

## 2026-11-02 · publicado

- Campaña Cyber Wow (hasta el domingo 8 de noviembre de 2026, 11:59 p. m. hora de Lima; se apaga sola al vencer): franja fija con contador y «Ver ofertas»; estrella naranja «Hasta 26% de descuento» en la portada, en los planes y en los pasos 1 y 2 de /reservar/ (no en el calendario ni después); en la tabla de planes, el mes regular tachado y el porcentaje de cada cuota de 3 y 6 meses, más «Hasta −X% con Cyber Wow» en cada plan; en el paso 1, el tachado y la insignia por plan; en el paso 2, la insignia con el porcentaje en cada paquete. El botón de la portada dice «Ver los planes con descuento →» (las dos versiones de la prueba A/B). Los precios no cambian; los porcentajes salen de la misma cuenta de «Ahorras …». Además, los nombres de plan ya no llevan «+» delante («1 sesión al mes», no «+ 1 sesión al mes»).

- Condiciones del servicio (versión 2026-11-02): mover una cita con menos de 48 horas cuesta S/40 (antes S/80, también en /reservar/). La evaluación y la sesión única se devuelven si se cancelan hasta 48 horas antes; después solo se mueven. Si el paciente no agenda, el equipo le escribe hasta 4 veces; sin respuesta, la sesión se da por usada y no se devuelve. Si pidió hora a tiempo y AJL no tuvo ninguna, se le alarga el plazo. Si suben los precios, quien renueva dentro del mes siguiente a terminar su plan mantiene su precio. El resumen del paso 4 dice lo mismo.

- Links de agenda: al reconocer al paciente por DNI, el correo se muestra con 3 letras al inicio y 3 al final del usuario (p. ej. luc••••••mos@gmail.com); con usuarios cortos, menos, para que siempre queden ocultas al menos 2.

## 2026-10-30 · publicado

- Calendario: un evento que diga «solo virtual» y nombre a una nutricionista (p. ej. «Nico solo virtual») hace que ese día (evento de día completo) o ese tramo (evento con hora) solo se le ofrezca por video. Sin nombre, vale para todas. Una cita a mano que solo diga «virtual» sigue ocupando la hora.
- Tabla de planes de la portada: cada duración muestra lo que se paga al mes (S/320, 270, 250; 440, 360, 325; 600, 510, 468) con «al mes» debajo, como el banner «Cuánto pagas al mes». Ya no muestra el total del paquete.
- /reservar/ paso 3 más corto en celular: sin el texto de entrada ni el recuadro «Próxima hora disponible»; burbujas en una sola fila con «Ver perfil» y aviso «Toca una foto para conocer a cada nutricionista»; en presencial solo la dirección.

## 2026-10-29 · publicado

- Perfil de cada nutricionista en /reservar/ (opción 1 elegida por Romi, 2026-10-29): las fotos del equipo son burbujas que laten; al tocar una crece, aparece su perfil (tema y descripción) y el calendario muestra solo sus horas. «Ver horas de todo el equipo» quita el filtro. Fotos nuevas de Nico, Paola y Jussara con el encuadre de Paolo.

## 2026-10-13 a 2026-10-29 · publicado

Links de agenda, panel unificado, editar y cancelar citas, tope por nutricionista, precios en /reservar/, links directos, base maestra y pagos con suscripción. El más reciente arriba.

- Congelamiento con pago mensual: es manual. El paciente avisa, los cobros siguen en su fecha y el equipo le suma al final 1 semana (3 meses) o 2 semanas (6 meses). Dicho en /reservar/ y en condiciones 3b.
- Pago mensual abierto a pacientes en producción (`SUSCRIPCIONES_ABIERTAS = "1"`), tras la prueba interna de S/5. El producto de prueba ya no se puede crear desde el panel.
- «Cancelar mi plan»: se quitó el botón «Cancelar sin pagar ahora» cuando hay penalidad (decisión de Joaquín, 2026-10-29, para ver la respuesta de los pacientes). La baja desde la cuenta de Mercado Pago sigue dejando la penalidad pendiente.
- Interruptor del pago mensual: con `SUSCRIPCIONES_ABIERTAS` distinto de "1" (producción hasta que Joaquín lo active), /reservar/ no muestra «¿Cómo quieres pagar?» y va directo al calendario con pago completo, `&forma=mensual` se ignora, el servidor rechaza el pago mensual y el panel no ofrece los planes mensuales ni «Copiar (mensual)». Solo la versión de prueba lo tiene encendido. Producto interno «prueba» (S/5 al mes, se cancela tras el primer cobro) que solo los administradores pueden crear en «Cobrar con suscripción», para probar en producción. Si el paciente reintenta pagar y su plan ya tiene una suscripción autorizada, se le dice que se espera el primer cobro en vez de crear otro plan.
- Pagos con suscripción: en /reservar/ los planes se pueden pagar con «Pago mensual automático» (cuota del paquete cada mes, 3 o 6 cobros sin renovación; mes a mes hasta cancelar) o completos como antes. Con pago mensual, el paso 4 pide aceptar los cobros automáticos, el botón dice «Suscribirme con Mercado Pago» y /reservar/listo/ entiende la vuelta de la suscripción. `&forma=mensual` en el link abre el calendario con pago mensual; el panel tiene «Copiar (mensual)» en cada plan mensual de «Links de reserva web». Cada recibo trae «Cancelar mi plan»: pagar la penalidad (la diferencia entre lo que pagaste y el precio que corresponde a los meses usados: con el precio mes a mes, o con el paquete de 3 si ya pasaron 3 en el de 6) y cancelar, o cancelar sin pagar y queda pendiente; el link para pagarla llega al correo del paciente y debe pagarla antes de volver a reservar. El panel tiene «Cobrar con suscripción» (link de un solo uso, 7 días) y la lista «Suscripciones». Condiciones del servicio y política de privacidad actualizadas (versión de condiciones 2026-10-28).
- Pagos con suscripción, ajustes de la revisión final: si alguien usa un documento con una penalidad pendiente, la web ya no muestra el monto («Hay un pago pendiente de un plan anterior con este documento…») y el correo al deudor sale como máximo una vez al día (requiere la migración 0017). /reservar/listo/ ya no dice «No completaste el pago» mientras espera el primer cobro mensual. Tras pagar la penalidad, «Cancelar mi plan» espera la confirmación y no vuelve a ofrecer pagar. Un cobro que llega después de la baja, o de una suscripción duplicada, no manda recibo y avisa al equipo para devolverlo; lo mismo un pago de penalidad repetido o con otro monto. Si el paciente cancela desde Mercado Pago, se registra como baja suya y no como cobro fallido. La política de privacidad describe el link de pago mensual, el uso del documento para la penalidad y los plazos. En el panel, el filtro «Terminan este mes» ahora se llama «Les falta 1 cobro».
- Pagos con suscripción con plan de Mercado Pago: cada suscripción (de /reservar/ o del link del panel) crea su propio plan y el paciente autoriza en el link del plan, así puede pagar con cualquier cuenta de Mercado Pago (antes el correo que escribía tenía que ser el de su cuenta). El correo se sigue pidiendo para los recibos. Cuando el paciente autoriza, el plan se desactiva y su link ya no sirve. /reservar/listo/ busca la suscripción por el plan si Mercado Pago vuelve sin su id. Requiere la migración 0018.
- Panel: «Links de reserva web» se pliega y empieza cerrado; se abre tocando el título (pedido de Romina).
- Links directos a /reservar/: `?plan=constancia&meses=3` abre directo el calendario de ese producto y duración (sin `meses`, las duraciones; plan desconocido, el paso 1). La barra de direcciones se actualiza al elegir producto y duración, así se puede copiar. El panel tiene «Links de reserva web» con los 11 links (3 planes × 3 duraciones, Básico y Evaluación) y un botón «Copiar» en cada uno.
- Panel, «Copiar para la base maestra»: N pega «2/7» sin fórmula. Romina dejó la columna N en Texto sin formato; antes estaba en fecha y la sesión no se veía.
- /reservar/, paso 1: cada plan muestra «desde S/… al mes», el mensual del paquete más largo (S/250, S/325 y S/468), y el botón dice «Elegir». Las opciones sin seguimiento muestran su precio y textos parejos: «Una sola sesión · Tu plan, sin seguimiento · S/250» y «Una evaluación · Se resta del plan ese día · S/80». Los precios salen de `plans.js`.
- Panel, «Copiar para la base maestra»: la fila llega hasta la AB y ya no borra las fórmulas. J (última consulta), K (tiempo transcurrido), L (condición) y U (días de monitoreo) van con su fórmula, apuntando a la fila donde se pega. M lleva el nombre de la lista de la base (CONSTANCIA, ACOMPANAMIENTO, C.ACOMPANAMIENTO, BÁS - S/S…). N lleva la sesión sobre el total («2/7»; en la web siempre la 1ra). I, Q, T, V, X, Y, NOTA, SALUDOS y CICLO van en blanco.
- Panel, tarjetas de links: cada tarjeta ofrece solo sus productos. Control de 30 min virtual: Constancia, Renovación Constancia y Transformación. Control de 30 min presencial o virtual: Constancia, Renovación Constancia y Transformación. Sesión de 1 hora: todos, más el nuevo «Control Acompañamiento», que funciona igual que Acompañamiento (1, 3 o 6 meses, una cita al mes). El servidor rechaza un producto que no va con la tarjeta.
- Panel, Reservas: «Editar» también en Citas pasadas, para reagendar al paciente que no vino. La nueva hora siempre es futura (desde hoy hasta 60 días), mueve el mismo evento de Google Calendar (Google avisa al paciente) y avisa al equipo. En las pasadas no hay «Cancelar cita».
- /reservar/ y /agenda/: tope por nutricionista. Cada una atiende como máximo 3 horas por día de lunes a viernes y 5 el sábado, sumando citas de la web y de los links. Llena, ese día ya no se le ofrece y la hora pasa a otra nutricionista libre. «Editar cita» desde el panel puede pasarlo.
- Requisitos para la consulta: el correo de confirmación al paciente (web y link) y la pantalla de cita confirmada muestran los requisitos según la modalidad. Presencial: venir aseado(a) y la ropa para las mediciones. Virtual: pesarse y tallarse antes, de preferencia en ayunas. Texto en `src/data/requisitos.js`. Si el equipo cambia la modalidad desde el panel, el paciente recibe «Tu cita ahora es virtual/presencial» con el Meet o la dirección y los requisitos nuevos. Los requisitos también van al final de la descripción del evento de Google Calendar, así salen en la invitación y en el aviso de Google cuando cambia la modalidad.
- Horario de Paolo: los jueves atiende de 2 a 8 p. m. (antes de 10 a 5). Sigue igual: lunes y viernes de 2 a 8, y alterna martes de 2 a 8 con sábado de 10 a 5.
- /reservar/ y /agenda/: se puede agendar hasta seis semanas adelante (antes tres). El calendario recorre los meses que toque esa ventana.
- Correos al equipo: cada cita agendada (web o link), cambiada o cancelada desde el panel avisa a Romina, Irene, Alejandro y la nutricionista de la cita, con paciente, fecha, modalidad, plan, cita y WhatsApp. Si se cambia de nutricionista, la anterior recibe «Ya no atiendes a …». Los correos están en el secreto `CORREOS_EQUIPO` de Cloudflare (no en el código). Si un correo falla, la cita sigue igual.
- Panel, Reservas: botón «Cancelar cita» junto a «Editar» en cada cita confirmada que no pasó. Pide confirmar, libera la hora (web, links y tope), borra el evento de Google Calendar (Google avisa al paciente) y la fila se queda en rojo con «Cancelada por …». Si Google falla, la cita igual queda cancelada y el equipo recibe una alerta para borrar el evento a mano.
- Panel, Reservas: botón «Editar» en cada cita confirmada que no pasó. Cambia fecha, hora, nutricionista y modalidad (presencial o virtual) entre las horas libres de esa nutricionista, aunque el día esté lleno, nunca encima de otra cita. Actualiza el mismo evento de Google Calendar (Google avisa al paciente) y la fila muestra quién la editó y qué cambió. Requiere la migración 0015.
- /reservar/ y /agenda/: tope diario en minutos en lugar de 3 primeras sesiones. Suman las citas de la web y de los links por su duración: 300 minutos de lunes a viernes (5 de una hora, 10 de media o cualquier mezcla) y 480 el sábado. Con el día lleno no se agenda ni por la web ni por link. Los eventos con hora puestos a mano en Google Calendar vuelven a bloquear su tramo, sin sumar al tope: si el título nombra a una nutricionista (nico, paola, jussara o yuyu, paolo), solo a ella; si no nombra a nadie, a todas.
- Panel, Reservas: los pagos de la web muestran el neto que deja Mercado Pago después de su comisión («Neto S/1045,12»), también en el CSV. Solo para pagos nuevos; los links pagan por fuera y no llevan neto. «Copiar para la base maestra» lo pega en la columna P, al lado del bruto (O), sin mover las demás columnas. Requiere la migración 0014.
- Panel, links: nuevo producto «Renovación Constancia», de pago único y con 2 citas («1 de 2» y «2 de 2»).
- Panel y calendario: se quita la revisión automática de Google Calendar (cada 10 min y al abrir el panel). Los cambios hechos a mano en el calendario ya no pasan solos al panel.
- Panel: al abrirlo, las citas agendadas desde tu última visita salen resaltadas en verde con «Nueva», y arriba de Reservas dice cuántas son. Cada persona del equipo tiene su propia última visita (la primera vez se marcan las de las últimas 24 horas). Requiere la migración 0013.
- /reservar/ y /agenda/: las horas que se ofrecen dependen solo de las citas hechas por la web o por un link. Los eventos con hora que el equipo pone a mano en Google Calendar ya no bloquean horas ni cuentan para el tope de 3 primeras sesiones por día. Siguen contando los eventos de día completo: «cerrado» o «feriado» cierran el día y uno con el nombre de una nutricionista la saca ese día.
- Panel y calendario: si alguien cambia a mano en Google Calendar la hora, la duración o si una cita es presencial o virtual, la reserva se actualiza sola en 10 minutos o al abrir el panel, y la fila muestra «Editada en calendario» con el cambio. Si borran el evento o lo mueven a una hora ocupada, la fila queda marcada para revisar con los botones «Cancelar reserva» (libera la hora; la fila se queda en rojo y no se copia a la base maestra) y «Mantener». Requiere la migración 0012 y desplegar el Worker del cron.
- Google Calendar: el evento de cada cita nueva (web y link) se titula «Nombre · 2 sesiones al mes · 2 de 7» (pago único: «Nombre · 1 de 1»). La descripción lleva producto con nombre interno y meses, cita, nutricionista, WhatsApp, correo, procedencia (web o link) y el id de la reserva. El paciente invitado también lo ve.
- Portada: ya no aparece el pop-up del newsletter (10% OFF). Las rutas de confirmar y darse de baja siguen funcionando para quienes ya se suscribieron.
- Panel del equipo: cada persona entra con su correo y su propia contraseña, y el navegador puede guardarlas. El código por correo se pide solo la primera vez (para crear la contraseña), si la olvidó o al entrar desde un celular o computadora nueva (o tras 30 días). Requiere la migración 0011.
- Panel del equipo: todo en una página, /panel/ (/panel/links/ lleva ahí). Arriba se crean los links, al medio Links creados y abajo Reservas, una sola lista con las citas agendadas con link y las pagadas en la página web, la última agendada primero. Cada tabla muestra 4 filas y el resto con scroll adentro. Las columnas de Reservas siguen el orden de la base maestra (Apellidos, Nombres, DNI, Correo, Número, Nacimiento, País y Fecha; el país sale del código del número), la cita entra en una línea y «Copiar para la base maestra» deja las elegidas listas para pegar en la columna A. «No pagaron (30 días)» es una pestaña de Reservas.
- Panel /panel/links/: Agendados y su CSV salen en el orden en que se agendaron, la última primero, en vez de por fecha de la cita.
- /agenda/: si el paciente abre otra vez un link ya usado, debajo de su cita sale la dirección del consultorio con Google Maps o el link de Google Meet.
- /agenda/ y /reservar/: la modalidad dice «Presencial» o «Virtual»; debajo sale la dirección del consultorio con link a Google Maps o el aviso de Google Meet, y lo mismo en el paso de pago y en la pantalla final (con el link de Meet cuando ya existe).
- Panel /panel/links/: el plan se elige en tres listas que dependen una de otra (producto, duración y qué cita es, como «2 de 7»; Constancia y Transformación suman una cita más el primer mes); «Seguimiento» pasa a llamarse «Acompañamiento» y ya no está «Otro».
- Links: cualquier tipo de evento admite la primera cita; la sesión de 1 hora se ofrece solo en hora en punto y los controles de 30 min también a la media.
- /agenda/: la página abre con una nutricionista ya elegida, repartida por turnos entre el equipo en cada link nuevo.

- Portada: «dietas» se tacha con una línea al cargar y aparece «Aprende a comer.».
- Portada: la foto del equipo tiene un paralaje suave (mouse en computadora, scroll en todos).
- Portada: el botón «Quiero empezar →» tiene un brillo que lo recorre y un halo que late.
- Todo se queda quieto si el dispositivo pide reducir movimiento.
- Interno: motor de horarios preparado para citas de 30 min y para impedir cruces de horario; sin cambios para el paciente.
- Links de agenda de un solo uso para pacientes que pagaron por otro medio: panel /panel/links/ y página /agenda/.
- Usuarios del equipo: los súper usuarios dan y quitan acceso al panel en /panel/usuarios/.
- Links: el paciente avisa al equipo por WhatsApp al agendar; el equipo puede borrar links sin usar.
- Panel /panel/links/: la tabla «Agendados» se actualiza junto con la de links (al crear o reactivar uno y al volver a la pestaña); antes podía decir «No hay citas» con un link ya «Agendado».
- Panel /panel/links/: botón «Borrar» en los links sin usar o vencidos (pide confirmación); el link borrado abre «Este link no existe».
- Panel /panel/links/: al crear un link se elige el plan del paciente y qué cita es; se ven en la lista de links, en «Agendados», en el CSV (columnas «Plan» y «Cita») y en el evento del calendario.

## 2026-10-12

- Panel del equipo en `/panel/` (Romi, Alejandro, Joaquín): quién pagó, quién dejó datos sin pagar (30 días), marcar «contactado» y descargar Excel. Acceso con código de 6 dígitos por correo.
- Reserva, pantalla 2: recuadro «Incluye» con todo lo del plan (sesiones, evaluación, plan en la app, seguimiento por WhatsApp, clases en vivo y comunidad).
- Reserva: la evaluación del primer mes se presenta como sesión numerada («3ra sesión de evaluación al final de tu primer mes»; 5ta en el plan de 4 sesiones).
- Portada: prueba A/B del botón principal. Al azar, «Descubre tu plan →» (A) o «Mira precios aquí →» (B); se cuentan vistas, clics y reservas pagadas por versión, sin identificar a nadie.
- Reserva, pantalla final: botón verde «Avisar al equipo por WhatsApp» con el mensaje de la cita ya escrito.
- Reserva, pantalla 3: el filtro dice «Elige a tu nutricionista».
- Reserva: la hora de 1 a 2 p. m. (almuerzo del equipo) ya no se ofrece ningún día.

- Portada: el botón principal pasa a «Quiero empezar →» y lleva a `/reservar/`.
- Reserva, pantalla 3: calendario del mes con la próxima hora disponible, horas separadas en mañana y tarde, y filtro opcional por nutricionista con foto (Nico, Paola, Jussara, Paolo).
- Reserva, pantalla final: «Agregar a Google Calendar» abre Google con la cita cargada; «Otro calendario» descarga el `.ics` para Apple u Outlook.
- El resumen diario lo dispara el Worker `ajl-resumen-cron` (8:00 en Lima), sin URL pública.

## 2026-10-10 · lanzamiento de la reserva con pago

- Reserva y pago en la web con Mercado Pago (producción): plan, duración, hora, datos y pago.
- Paquete de 6 meses: S/1.500, S/1.950 y S/2.808; la tabla de la landing suma la columna «6 meses».
- Pantalla 2 con las duraciones en tarjetas lado a lado (opción B) y el ahorro de cada paquete.
- Cuotas hasta 12 con tarjeta de crédito; los intereses los cobra el banco del paciente.
- Datos del paciente: nombres, apellidos (materno opcional), fecha de nacimiento y documento (DNI, Carné de Extranjería o pasaporte).
- Condiciones y privacidad se abren en una ventana desde el formulario.
- Elegir otra hora suelta la anterior; cada hora apartada se libera sola a los 15 minutos (30 si llegó a Mercado Pago).
- Resumen diario al equipo de quienes dejaron datos y no pagaron (desde el último envío, sin perder días).
- Los botones de planes llevan a `/reservar/`; `/checkout/*` redirige ahí. Sin recargo por tarjeta.
- Condiciones del servicio 2026-10-09 y política de privacidad v1.5.

## 2026-10-01

- El sitio pasa de Vercel a Cloudflare Pages (`www`); el apex sigue redirigiendo desde Vercel.
