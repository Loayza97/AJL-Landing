# Black Friday: plan

Spec: `docs/superpowers/specs/2026-11-29-black-friday-design.md`. Ejecución en la misma sesión;
por el plazo (cierra el 30-nov) la revisión de Alejandro es sobre la versión de prueba.

1. `src/data/blackfriday.js` + `server/reservas/blackfriday.test.mjs`: ventana, porcentajes, precio del mes.
2. Cobro: `cotizarConOferta` en `catalogo.mjs`, usada solo en `handleApartar`; pruebas antes, en y después de la ventana.
3. Pantalla: `blackfriday.css`, `BfFranja.astro`, `BfEstrella.astro`; `Hero`, `Plans`, `index`, `reservar/index`, `reservar.js`.
4. `npm test`, `npm run build`, revisión en navegador (activa y vencida), CHANGELOG y rama de prueba.
Producción (`main`) solo con aprobación de Alejandro.

## Para retirar la campaña
Quitar a mano lo marcado `bf` (lista en la cabecera de `src/styles/blackfriday.css`) y `cotizarConOferta`.
No revertir los commits: después de la campaña entraron cambios que no son de Black Friday
(botón de WhatsApp, Plan Parejas en el paso 1, orden del paso 2).
