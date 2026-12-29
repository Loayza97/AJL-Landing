# Respuesta automática a «plan» en Stories

Preparado el 25-dic-2026. **No se creó ni se activó nada en ManyChat**: se arma cuando `/plan-2-dias/` esté publicada. La API de ManyChat no crea ni edita flujos; va a mano en la pantalla.

## Pasos (uno por Story)

1. Antes: comprobar que `https://www.ajlnutricion.com/plan-2-dias/` abre.
2. Automatización **nueva, desde cero** (no copiar una: al publicar una copia se vuelven a prender sus disparadores).
3. Disparador: «El usuario responde a tu historia» → **historia específica** (la de ese día) → palabra clave `plan`, como palabra exacta, no «contiene». Así «plan parejas» no cae aquí.
4. Primer paso: mensaje de Instagram marcado **«como Respuesta privada»** (con «dentro de la ventana de 24 horas» ManyChat no deja publicar).
5. Texto: «¡Listo! Aquí pides tu plan de 2 días gratis, hecho con tus datos: un día en casa y uno en la calle.»
6. Botón: «Quiero mi plan» → `https://www.ajlnutricion.com/plan-2-dias/ig-story-AAMMDD/{{Contact Id}}`
   - `{{Contact Id}}` no se escribe a mano: se inserta con el selector de variables del campo del enlace (ID de contacto). Si ManyChat no lo rellena, la página ignora el `{{…}}` y todo funciona igual.
   - AAMMDD = fecha de la Story (`ig-story-261228`). Dos Stories el mismo día: `ig-story-261228a`, `ig-story-261228b`.
   - El código va en la ruta, no después de `?`.
7. Publicar y probar desde una cuenta personal: responder «plan», tocar el botón y ver que abre la página. En el Panel de leads, la ficha debe traer ese código.

## Comprobado sobre el enlace

- `origenValido` acepta `ig-story-261228` e `ig-story-261228a`.
- `/plan-2-dias/ig-story-261228?mcp_token=…` redirige a `/plan-2-dias/?o=ig-story-261228` (probado en la vista previa). Lo que ManyChat agrega después de `?` se descarta; el código no se pierde.
- ManyChat acorta los enlaces de los botones; al abrirse llegan a la ruta completa. **Falta probarlo** con un flujo real hacia esta página (paso 7).

## ID de contacto de ManyChat

- Va en la ruta, después del código de la Story. La web acepta solo dígitos (5 a 25), lo quita de la dirección antes de la analítica, lo guarda con la visita y con la persona, y lo muestra en el Panel de leads.
- No se usa para escribir ni se manda a terceros. Un enlace reenviado lleva el ID de quien lo recibió primero: sirve de pista, no de identidad.
- **FALTA PROBAR en ManyChat** que el ID de contacto se rellena en el enlace de un botón en Instagram. El 15-dic se probó con un campo propio (`{{campo}}`), no con el ID de contacto.

Antes de activar, revisar en ManyChat que ningún otro flujo escuche respuestas a historias con la misma palabra.
