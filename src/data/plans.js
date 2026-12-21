// ─── Fuente única de verdad de los 5 productos ──────────────────────────────
// Cualquier cambio de precio, features o link de pago se hace acá y se
// propaga al landing (matriz comparativa) y a las páginas de checkout.

export const plans = {
  evaluacion: {
    id: 'evaluacion',
    name: 'Evaluación Nutricional Personal',
    tagline: 'Primer paso',
    price: 80,
    period: 'pago único',
    culqiLink: 'https://express.culqi.com/pago/CE455B801E',
    checkoutSummary: [
      'Evaluación personalizada de 30 minutos con el equipo de nutricionistas',
      'Diagnóstico completo de hábitos y composición corporal',
    ],
  },
  // ─── Modelo C (18-sep-2026) ─────────────────────────────────────────────────
  // Los planes NO llevan nombre de cara al paciente: se identifican por cada
  // cuánto nos vemos. Los ids se conservan (URLs de checkout, anuncios,
  // analítica); lo que cambia es `name`. Columnas: 1, 3 y 6 meses (hoja
  // «Paquetes por permanencia», 2026-10-09). En la landing, bajo cada total va
  // su equivalente mensual, sin tachados; el ahorro se muestra solo en /reservar.
  basico: {
    id: 'basico',
    // Nombre que usa el equipo en el panel; nunca se muestra al paciente.
    internalName: 'Básico',
    name: 'Una sola sesión',
    tagline: 'Sin acompañamiento continuo',
    price: 250,
    period: 'compra única',
    culqiLink: 'https://express.culqi.com/pago/D1100F369A',
    sessionsPerMonth: 1,
    single: true,
    badge: null,
    highlight: false,
    programs: null,
    // Lo que incluye: globo «i» de «Una sola sesión» en la portada y resumen del checkout.
    // Fuente: PACK-KOC, handoff §14 (07-sep).
    checkoutSummary: [
      '1 sesión de 60 min, en Lince o por videollamada',
      'Tu plan nutricional en la app',
      'Sin seguimiento después de la sesión',
    ],
  },
  acompanamiento: {
    id: 'acompanamiento',
    // Nombre que usa el equipo en el panel; nunca se muestra al paciente.
    internalName: 'Acompañamiento',
    name: '1 sesión al mes',
    tagline: 'Con acompañamiento continuo',
    price: 320,
    period: 'mes',
    culqiLink: 'https://express.culqi.com/pago/DD1BE52C10',
    sessionsPerMonth: 1,
    single: false,
    badge: null,
    highlight: false,
    programs: [
      { label: '3 meses', months: 3, total: 'S/810', totalSoles: 810 },
      { label: '6 meses', months: 6, total: 'S/1.500', totalSoles: 1500 },
    ],
    consultasMes: ['1 sesión de 60 min · recibes o actualizas tu plan'],
    // Lo que incluye: globo «i» de la tabla y resumen del checkout.
    // Fuente: PACK-KOC, handoff §14 (07-sep).
    checkoutSummary: [
      '1 sesión de 60 min al mes, en Lince o por videollamada',
      'Tu plan nutricional en la app',
      'Equipo de nutricionistas por WhatsApp (L–V 9–18 h, S 9–13 h)',
      '2 clases grupales en vivo por semana y comunidad',
    ],
  },
  constancia: {
    id: 'constancia',
    // Nombre que usa el equipo en el panel; nunca se muestra al paciente.
    internalName: 'Constancia',
    name: '2 sesiones al mes',
    tagline: 'Con acompañamiento continuo',
    price: 440,
    period: 'mes',
    culqiLink: 'https://express.culqi.com/pago/D4E12ED399',
    sessionsPerMonth: 2,
    single: false,
    badge: 'El que recomendamos',
    highlight: true,
    programs: [
      { label: '3 meses', months: 3, total: 'S/1.080', totalSoles: 1080 },
      { label: '6 meses', months: 6, total: 'S/1.950', totalSoles: 1950 },
    ],
    consultasMes: ['1ª sesión de 60 min · recibes o actualizas tu plan', '2ª control de 30 min'],
    firstMonthEval: true,
    // Lo que incluye: globo «i» de la tabla y resumen del checkout.
    // Fuente: PACK-KOC, handoff §14 (07-sep).
    checkoutSummary: [
      '1 sesión de 60 min al mes, en Lince o por videollamada',
      '1 control virtual de 30 min a mitad de mes',
      'Tu plan nutricional en la app',
      'Equipo de nutricionistas por WhatsApp (L–V 9–18 h, S 9–13 h)',
      '2 clases grupales en vivo por semana y comunidad',
    ],
  },
  transformacion: {
    id: 'transformacion',
    // Nombre que usa el equipo en el panel; nunca se muestra al paciente.
    internalName: 'Transformación',
    name: '4 sesiones al mes',
    tagline: 'Con acompañamiento continuo',
    price: 600,
    period: 'mes',
    culqiLink: 'https://express.culqi.com/pago/8F6B63FDF7',
    sessionsPerMonth: 4,
    single: false,
    badge: null,
    highlight: false,
    programs: [
      { label: '3 meses', months: 3, total: 'S/1.530', totalSoles: 1530 },
      { label: '6 meses', months: 6, total: 'S/2.808', totalSoles: 2808 },
    ],
    consultasMes: ['1ª y 3ª sesión de 60 min · recibes o actualizas tu plan', '2ª y 4ª control de 30 min'],
    firstMonthEval: true,
    // Lo que incluye: globo «i» de la tabla y resumen del checkout.
    // Fuente: PACK-KOC, handoff §14 (07-sep).
    checkoutSummary: [
      '2 sesiones de 60 min al mes, en Lince o por videollamada',
      '2 controles virtuales de 30 min al mes',
      '2 planes nutricionales en la app',
      'Equipo de nutricionistas por WhatsApp (L–V 9–18 h, S 9–13 h)',
      '2 clases grupales en vivo por semana y comunidad',
      'Atención prioritaria',
    ],
  },
};

// Planes con acompañamiento continuo, de menor a mayor frecuencia.
export const monthlyPlans = [
  plans.acompanamiento,
  plans.constancia,
  plans.transformacion,
];

// La sesión suelta, fuera del bloque de acompañamiento.
export const singlePlan = plans.basico;

// «Todos los planes incluyen» (web remasterizada, 20-dic-2026): tres ideas en la franja de la portada
// y, en «Ver qué incluye», el detalle de cada una. Fuera por ahora: el recurso gratis y la sesión
// grupal (Alejandro, 20-dic-2026). No decir «en la app».
/** @typedef {{ idea: string, titulo: string, detalle: string }} IncluidoEnTodos */
/** @type {IncluidoEnTodos[]} */
export const incluyenTodos = [
  {
    idea: 'Sesiones uno a uno con tu nutricionista',
    titulo: 'Tus sesiones',
    detalle: 'Una nutricionista conversa contigo a solas para entender tu vida: tu rutina, cómo comes hoy, lo que te gusta y tu objetivo.',
  },
  {
    idea: 'Tu plan con tus comidas favoritas, y alternativas para cuando comes fuera',
    titulo: 'Tu plan',
    detalle: 'Todo el equipo lo arma con lo que conversamos en tu sesión: tu rutina y lo que te gusta comer, incluidas opciones para cuando comes en la calle. Cada comida tiene varias opciones, así no comes lo mismo todos los días.',
  },
  {
    idea: 'Acompañamiento por WhatsApp, de lunes a sábado',
    titulo: 'Tu acompañamiento por WhatsApp',
    detalle: 'Escríbenos cuando tengas cualquier duda: qué pedir en un restaurante, cómo hacer un reemplazo o qué hacer si te saliste del plan. Nuestro equipo de nutricionistas te atiende de lunes a viernes de 9 a. m. a 6 p. m. y los sábados de 9 a. m. a 1 p. m.',
  },
];

// ─── Plan Parejas (producto de lanzamiento, 22-nov-2026) ─────────────────────
// A propósito NO está dentro de `plans`: el checkout (server/reservas/catalogo.mjs,
// suscripciones/calculo.mjs, duraciones.js) vende cualquier clave de `plans`, y
// registrar a dos personas en /reservar/ todavía no existe. Para el lanzamiento se
// compra por WhatsApp.
// Textos: iguales al banner aprobado (02-comercial/banners/banner-precios-v2/
// banner-parejas.html). Precios y sesiones: decisión del 22-nov-2026
// («Proceso de gestion de leads/4-decisiones/2026-11-22-plan-parejas-pricing.md»).
// Reglas: precio por persona en grande, sin tachados ni urgencia, nunca «el más
// elegido», sin promesas, voz en «nosotros».
export const planParejas = {
  id: 'parejas',
  // Nombres internos (Hoja de Asesorías): «Pareja Acompañamiento» y «Pareja Constancia».
  name: 'Plan Parejas',
  badge: 'Nuevo',
  tagline: 'Un plan pensado para la vida en pareja: comer juntos, salir y seguir disfrutando.',
  // 3 meses, en cuotas mensuales. `cadaUno` y `losDos` son la cuota de cada mes.
  paquetes: [
    { id: 'pareja_acompanamiento', internalName: 'Pareja Acompañamiento', sesiones: 5, frecuencia: ['3 el primer mes,', 'luego 1 al mes'], cadaUno: 275, losDos: 550, totalLosDos: 1650, highlight: false },
    { id: 'pareja_constancia', internalName: 'Pareja Constancia', sesiones: 7, frecuencia: ['3 el primer mes,', 'luego cada 15 días'], cadaUno: 325, losDos: 650, totalLosDos: 1950, highlight: true },
  ],
  badgeRecomendado: '★ Recomendado',
  // 1 mes, sin paquete.
  mesSuelto: { id: 'pareja_mes', internalName: 'Pareja 1 mes', sesiones: 3, detalle: 'Un mes de seguimiento', cadaUno: 420, losDos: 840 },
  entreSesiones: [
    { icon: 'chat',  text: 'Cada uno con su chat con nuestro equipo' },
    { icon: 'group', text: '2 sesiones grupales en vivo por semana' },
    { icon: 'phone', text: 'Un plan en la app para cada uno' },
    { icon: 'cal',   text: 'Sesiones 1 a 1 en Lince o virtuales, y controles virtuales' },
  ],
  nota: 'Cada uno tiene su sesión, una después de la otra.',
  // Mensaje del botón: «vengo de la web» es la marca de origen de todos los CTA
  // (ver WA_DEFAULT_MESSAGE en src/config.js) y nombra el producto porque ya lo eligió.
  waMensaje: 'Hola, vengo de la web y quiero el Plan Parejas.',
};

// La cuota mensual más baja por persona: el «desde» del paso 1 de /reservar/ (Alejandro, 29-nov-2026).
export const planParejasDesde = () => Math.min(...planParejas.paquetes.map((o) => o.cadaUno));

// Formas de pago. Sin recargo por tarjeta en ningún canal (D7.1, 30-sep-2026).
export const paymentMethods = [
  { id: 'yape',          label: 'Yape',          icon: '📱', note: null },
  { id: 'transferencia', label: 'Transferencia', icon: '🏦', note: null },
  { id: 'tarjeta',       label: 'Tarjeta',       icon: '💳', note: null },
];

// «Pagas con Yape, transferencia o tarjeta.»: las formas de pago en una frase.
export function formasDePagoTexto() {
  const n = paymentMethods.map((m, i) => (i === 0 ? m.label : m.label.toLowerCase()));
  return `Pagas con ${n.slice(0, -1).join(', ')} o ${n.at(-1)}.`;
}
