<!--
Esta descripción es el diario del cambio: lo que quede aquí es lo que se sabrá de él dentro de seis meses.
Escríbela para alguien que no estuvo en la conversación. Borra estos comentarios al terminar.
Guía: DESARROLLO.md, «Flujo de trabajo».
-->

## Qué se buscaba

<!-- Una o dos frases: el encargo o el problema. -->

## Qué se cambió

<!-- Por tema, no commit por commit. Nombra páginas y archivos. -->

-

## Qué se decidió y por qué

<!-- Cada decisión con su porqué y «decidido por <quién>, <fecha>». -->

-

## Qué quedó pendiente

<!-- Lo que es de otra persona va como issue asignado; aquí solo se enlaza: «#12 (Joaquín)». -->

-

<!-- Si resuelve un issue, escribe «Closes #N»: se cierra solo al unir. -->

## Antes de unir a main (unir = publicar en www.ajlnutricion.com)

- [ ] La rama está al día con `main` (`git pull origin main`) y no hay choques.
- [ ] `npm test` y `npm run build` sin errores.
- [ ] Probado en la versión de prueba (`reservas-pago`) o, si no aplica, dicho aquí por qué.
- [ ] Si toca la base (D1): migración aplicada en producción **antes** de unir.
- [ ] `CHANGELOG.md`: la entrada pasa a «AAAA-MM-DD · publicado».
- [ ] Aprobado por Joaquín o Alejandro.
- [ ] Sin claves ni datos de pacientes (el repo es público).

## Después de unir

- [ ] `npm run smoke -- https://www.ajlnutricion.com` en verde.
- [ ] Tag `<nombre>-AAAA-MM-DD` si es una versión a la que se querría volver.
