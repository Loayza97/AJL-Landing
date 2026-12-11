# Botón de WhatsApp para dudas dentro de `/reservar/` · diseño corto

**2-dic-2026:** publicado con OK de Alejandro. La etiqueta pasa a «¿No sabes cuál elegir? Escríbenos» todo en verde, el círculo está desde la entrada; en celular el cartel se abre a los 10 s de entrar y ya no se recoge (reemplaza lo que dice abajo, incluido el filtro de «ver un precio»).

**Estado (10-dic-2026):** está en `main` (`src/components/WhatsAppDudas.astro`, en `/reservar/`). La rama `wsp-dudas-reservar` se borró el 10-dic (etiqueta `archivo/wsp-dudas-reservar-2026-11-29`). Estado anterior (29-nov): construido en la rama, sin publicar, esperando el OK de Alejandro.
**Origen:** idea de Alejandro (29-nov-2026): «una vez estén en el paso 1/4 el botón de WhatsApp podría tener texto, como
"si tienes dudas adicionales, escríbenos"; ahí no es problema porque filtra a gente que ya vio el precio».

## Por qué

- Hasta hoy `/reservar/` no tiene ningún botón de WhatsApp (solo el del Plan Parejas). El círculo flotante vive en la
  portada y en testimonios.
- Del 11-oct al 29-nov-2026 la web apartó 156 horas: 29 se pagaron y 124 vencieron. De las vencidas, 33 son la misma
  persona cambiando de hora (la anterior se suelta y queda como vencida); 79 se fueron sin enviar el formulario y 12 lo
  enviaron y no pagaron. Quien duda en la reserva hoy no tiene a quién preguntar desde ahí. (Corregido el 29-nov-2026:
  la primera cuenta, «121 vencidas, 106 sin dejar datos», incluía los cambios de hora.)
- En la portada, 109 de 113 toques a WhatsApp salieron del botón flotante (12-oct a 20-nov-2026): los enlaces dentro
  del contenido casi no se tocan. Por eso es flotante y no una línea de texto bajo los botones.
- No reemplaza al botón de la portada, que trae chats que compran 17 % (12 de 69, 28-ago a 24-oct-2026).

## Caminos considerados

1. **Flotante con etiqueta (elegido).** Evidencia: precedente en computadora (GoDaddy «Contact Us» y QuickBooks «Chat
   with sales» en su checkout); ejemplo en celular (Polarsteps «Need help?» sobre el botón de comprar); Agoda y Zoom
   usan solo el círculo.
2. **Línea de ayuda bajo el botón de cada paso** (ejemplo: Apple, «Need more help? Chat now»). Descartado como único
   camino: en esta web los enlaces de WhatsApp dentro del contenido casi no se tocan.
3. **Barra fija abajo** (decisión 4 del 22-nov-2026, del rediseño de la portada). No se adelanta aquí: en la reserva
   cada paso ya tiene su botón principal y una barra le competiría.

## Qué hace

- El mismo círculo verde de la portada con una etiqueta blanca: «¿Dudas? Escríbenos».
- **Computadora:** etiqueta fija.
- **Celular:** entra solo el círculo. Si la persona sigue 15 s en el mismo paso, la etiqueta sale 6 s y se recoge.
  Una vez por paso. Opinión IA: a la entrada, la etiqueta tapaba el botón «Elegir» del paso 2.
- **Paso 1:** aparece cuando el primer precio ya estuvo en pantalla (el filtro que pidió Alejandro). En los demás pasos
  está desde el inicio.
- No sale en el detalle del Plan Parejas (tiene su propio botón) ni, en celular, mientras se escribe en el formulario.
- **Mensaje:** «Hola, vengo de la web y tengo una duda sobre los planes.» Es la frase aprobada el 22-nov-2026
  (decisión 5, opción C: mismo comienzo, final por botón). Sección `reservar_dudas` en `/api/conversion`.

## Cómo saber si sirvió o si le quitó ventas a la web

- Toques: `conversiones` (Supabase), `seccion = 'reservar_dudas'`.
- Chats y compras: conversaciones que empiezan con la frase nueva (Chatwoot).
- Riesgo sin medir: que alguien que iba a pagar solo prefiera escribir. Comparar pagos web por semana contra la base
  (12-oct a 29-nov-2026: 27 en 7 semanas, entre 2 y 7 por semana).

## Pendiente al publicar

- Anotar la decisión en `ailab/02-comercial/Proceso de gestion de leads/4-decisiones/`.
- Avisar al equipo qué significa la frase: la persona tiene los planes y precios delante.
- El extractor ya la reconoce como texto de link (patrón `vengo de la web`); el final nuevo no está en ninguna lista.
