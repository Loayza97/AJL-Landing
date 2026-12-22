// Temporada de la web. Navidad 2026 (Alejandro, 07-dic-2026): oferta «Navidad de a dos» hasta el 21-dic.
//
// NAVIDAD = true  → gorros y nieve en la primera pantalla, cupón de la oferta, y la oferta en lugar
//                   del Plan Parejas (portada y /reservar/).
// NAVIDAD = false → la web vuelve al diseño de siempre (el de producción al 07-dic-2026, tag
//                   `default-2026-12-07`), con el Plan Parejas. Basta cambiar esto, commit y push a main.
export const NAVIDAD = false;

// La oferta: la persona que traes paga 40 % menos que el precio de 1 mes, en membresías de 3 o 6 meses.
// Decisión: ailab-enviador/02-comercial/Proceso de gestion de leads/4-decisiones/2026-12-07-descuento-segunda-persona.md
export const OFERTA_NAVIDAD = {
  nombre: 'Navidad de a dos',
  descuento: 0.40,
  fin: '2026-12-21T23:59:59-05:00',
  finTexto: '21 de diciembre',
  waMensaje: 'Hola, vengo de la web y quiero la oferta Navidad de a dos.',
};
