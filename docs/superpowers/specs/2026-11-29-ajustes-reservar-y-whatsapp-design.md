# Ajustes de WhatsApp, Plan Parejas y paso 2 de /reservar/ (29-nov-2026)

Pedido de Alejandro (29-nov-2026), junto con Black Friday pero independiente de la campaña.

## Qué cambia
- **Botón flotante de WhatsApp:** solo el círculo con el ícono (52 px), sin «Escribir ahora». Motivo: quienes
  escriben desde la web casi siempre salen de ese botón (109 de 113 toques, 12-oct a 20-nov-2026) y, según
  Alejandro, la mayoría no vio los precios. Sigue visible desde el inicio.
- **Plan Parejas en el paso 1:** muestra «desde S/275 al mes, cada uno» (la cuota más baja por persona,
  `planParejasDesde()`) y abre el paso `pp` con el bloque completo de `PlanParejas.astro`. Se sigue
  comprando por WhatsApp (`data-wa-section="reservar_parejas"`). `/reservar/?plan=parejas` abre ese detalle.
  Black Friday no se muestra en ese paso: el Plan Parejas no lleva descuento.
- **Paso 2:** duraciones de la más barata al mes a la más cara (`ordenDuraciones`), sin «Recomendado» en
  ninguna, y «Puedes pagarlo mes a mes o en cuotas» en los paquetes cuando el pago mensual está abierto.

## Decisiones previas que toca
- 22-nov-2026: se quitó «desde S/275» del aviso de la portada (parecía más caro que el individual de S/270).
  Ese aviso no cambia; el «desde» vuelve solo en el paso 1, a pedido de Alejandro. Queda avisado.
- 23-nov-2026: «más barato primero» y «Recomendado solo en el plan de 2 sesiones» ya estaban decididos;
  aquí llegan al sitio.

## Fuera de alcance
Checkout para dos personas, ocultar el botón de WhatsApp hasta los planes y captura de datos de visitantes.
