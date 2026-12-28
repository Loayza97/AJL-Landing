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
      'No incluye plan de alimentación',
    ],
    // «Ver en qué consiste», en el paso 1 de /reservar/. Textos literales de Alejandro (21-dic-2026). Desde ese día, a quien
    // se suscribe al terminar la evaluación se le devuelven los S/80 (condiciones, punto 2): la devolución la hace el
    // equipo a mano. Reemplaza la regla del 29-nov-2026 (la evaluación no se descuenta de ningún plan).
    detalle: [
      { titulo: 'En qué consiste', detalle: 'Revisamos tus hábitos, tu composición corporal y lo que ya probaste antes. Te decimos qué cambiar, por dónde empezar y qué acompañamiento te conviene.' },
      { titulo: 'Si te suscribes al terminar', detalle: 'Si eliges cualquier suscripción de 3 o 6 meses al terminar la evaluación, se te devuelven los S/80. Cuando acaban los 30 minutos de evaluación, ahí mismo puedes elegir la membresía que más te acomode y confirmas tu reserva. Después seguimos con la entrevista a profundidad que necesitamos para armar tu plan de alimentación.' },
    ],
  },
  // ─── Modelo C (18-sep-2026) ─────────────────────────────────────────────────
  // Los planes NO llevan nombre de cara al paciente: se identifican por cada
  // cuánto nos vemos. Los ids se conservan (URLs de checkout, anuncios,
  // analítica); lo que cambia es `name`. Columnas: 1, 3 y 6 meses (hoja
  // «Paquetes por permanencia», 2026-10-09). En la landing, bajo cada total va
  // su equivalente mensual, sin tachados; bajo cada precio, el ahorro en soles de la
  // duración marcada (ListaPlanes, desde el 22-dic-2026, en la portada y en /reservar/).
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
    // Ya no se ofrece en la web (Alejandro, 21-dic-2026: «quiero no darles muchas opciones a las
    // personas»). Se queda en los datos porque el servidor, el panel y las reservas viejas lo usan,
    // y un link viejo a /reservar/?plan=basico sigue sirviendo.
    // Textos alineados al 20-dic-2026: sin «en la app».
    checkoutSummary: [
      '1 sesión de 60 min, en Lince o por videollamada',
      'Tu plan con tus comidas favoritas',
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
    // «Qué incluye» de la lista de planes: empieza por las sesiones que se prometen cada mes y luego las desglosa
    // (Alejandro, 22-dic-2026). Los detalles de qué cambia en cada sesión van en las condiciones, punto 2.
    incluyeMes: { total: '1 sesión cada mes', desglose: 'una sesión de 60 min, presencial o por videollamada, donde recibes o actualizas tu plan alimenticio.' },
    // Lo que incluye: globo «i» de la tabla y resumen del checkout.
    // Fuente: PACK-KOC, handoff §14 (07-sep).
    checkoutSummary: [
      '1 sesión de 60 min al mes, en Lince o por videollamada',
      'Tu plan con tus comidas favoritas',
      'Equipo de nutricionistas por WhatsApp (L–V 9–18 h, S 9–13 h)',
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
    badge: 'Recomendado',
    highlight: true,
    programs: [
      { label: '3 meses', months: 3, total: 'S/1.080', totalSoles: 1080 },
      { label: '6 meses', months: 6, total: 'S/1.950', totalSoles: 1950 },
    ],
    consultasMes: ['1ª sesión de 60 min · recibes o actualizas tu plan', '2ª control de 30 min'],
    incluyeMes: { total: '2 sesiones cada mes', desglose: '1 sesión de 60 min, presencial o por videollamada, donde recibes o actualizas tu plan alimenticio, y 1 control de 30 min por videollamada a mitad de mes, donde ajustamos tu plan.' },
    firstMonthEval: true,
    // Lo que incluye: globo «i» de la tabla y resumen del checkout.
    // Fuente: PACK-KOC, handoff §14 (07-sep).
    checkoutSummary: [
      '1 sesión de 60 min al mes, en Lince o por videollamada',
      '1 control virtual de 30 min a mitad de mes',
      'Tu plan con tus comidas favoritas',
      'Equipo de nutricionistas por WhatsApp (L–V 9–18 h, S 9–13 h)',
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
    incluyeMes: { total: '4 sesiones cada mes', desglose: '2 sesiones de 60 min, presencial o por videollamada, donde recibes o actualizas tu plan alimenticio, y 2 controles de 30 min por videollamada, donde ajustamos tu plan.' },
    firstMonthEval: true,
    // Lo que incluye: globo «i» de la tabla y resumen del checkout.
    // Fuente: PACK-KOC, handoff §14 (07-sep).
    checkoutSummary: [
      '2 sesiones de 60 min al mes, en Lince o por videollamada',
      '2 controles virtuales de 30 min al mes',
      '2 planes nutricionales con tus comidas favoritas',
      'Equipo de nutricionistas por WhatsApp (L–V 9–18 h, S 9–13 h)',
    ],
  },
};

// Planes con acompañamiento continuo, de menor a mayor frecuencia.
export const monthlyPlans = [
  plans.acompanamiento,
  plans.constancia,
  plans.transformacion,
];


// «Todos los planes incluyen» (web remasterizada, 20-dic-2026): tres ideas en la franja de la portada
// y, al tocar cada una, su detalle. Fuera por ahora: el recurso gratis (Alejandro, 20-dic-2026). Las asesorías
// grupales salieron el 20-dic-2026 y volvieron el 22-dic-2026, dentro del detalle del tercer beneficio. No decir «en la app».
/** @typedef {{ idea: string, titulo: string, detalle: string }} IncluidoEnTodos */
/** @type {IncluidoEnTodos[]} */
export const incluyenTodos = [
  {
    idea: 'Sesiones uno a uno con tu nutricionista',
    titulo: 'Tus sesiones',
    // Alejandro, 22-dic-2026, por voz: «un nutricionista de nuestro equipo tendrá una sesión uno a uno contigo para
    // entender tu vida», en lugar de «Alguien de nuestro equipo de nutricionistas conversa contigo a solas…»; luego
    // eligió «un o una» (regla del 21-dic-2026: «un o una nutricionista del equipo»).
    detalle: 'Un o una nutricionista de nuestro equipo tendrá una sesión uno a uno contigo para entender tu vida: tu rutina, cómo comes hoy, lo que te gusta y tu objetivo.',
  },
  {
    // Alejandro, 22-dic-2026: «lo que la gente quiere saber es cómo manejar su dieta cuando están en la calle»;
    // eligió «Tu plan te dice qué pedir en la calle» (242 px: entra en una línea en cualquier celular).
    idea: 'Tu plan te dice qué pedir en la calle',
    titulo: 'Tu plan',
    detalle: 'Todo el equipo lo arma con lo que conversamos en tu sesión: tu rutina y lo que te gusta comer, incluidas opciones para cuando comes en la calle. Cada comida tiene varias opciones, así no comes lo mismo todos los días.',
  },
  {
    // Alejandro, 22-dic-2026: «más punche»; «ya no hay que especificar que es de lunes a sábado»; luego, por voz,
    // «pondría seguimiento diario, entre sesiones» y las asesorías grupales «dentro de la descripción». Con WhatsApp
    // de lunes a sábado y la grupal del domingo, hay alguien del equipo todos los días.
    idea: 'Seguimiento diario entre sesiones',
    titulo: 'Tu seguimiento diario',
    detalle: 'Escríbenos cuando tengas cualquier duda: qué pedir en un restaurante, cómo hacer un reemplazo o qué hacer si te saliste del plan. Nuestro equipo de nutricionistas te atiende por WhatsApp de lunes a viernes de 9 a. m. a 6 p. m. y los sábados de 9 a. m. a 1 p. m. Además, hay dos asesorías grupales cada semana: los miércoles de 7 a 8 p. m. y los domingos de 8 a 9 p. m.',
  },
];

// ─── Plan Parejas (producto de lanzamiento, 22-nov-2026) ─────────────────────
// A propósito NO está dentro de `plans`: el checkout (server/reservas/catalogo.mjs,
// suscripciones/calculo.mjs, duraciones.js) vende cualquier clave de `plans`, y
// registrar a dos personas necesita su propio paso (`pp` de /reservar/). Se compra ahí; con
// la venta cerrada (PAREJAS_ABIERTAS), por WhatsApp.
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
  // La versión corta, bajo el título de la pantalla del Plan Parejas de /reservar/ (aprobada el 21-dic-2026; esa pantalla salió el 22-dic-2026).
  bajada: 'Un plan pensado para la vida en pareja.',
  // 3 meses, en cuotas mensuales. `cadaUno` y `losDos` son la cuota de cada mes.
  // `alMes`: sesiones al mes después del primero (que trae 3). La lista de planes las nombra por el total,
  // «7 sesiones en 3 meses», con «3 el primer mes, luego 2 al mes» debajo (pago-parejas.js, 22-dic-2026).
  paquetes: [
    { id: 'pareja_acompanamiento', internalName: 'Pareja Acompañamiento', alMes: 1, sesiones: 5, frecuencia: ['3 el primer mes,', 'luego 1 al mes'], cadaUno: 275, losDos: 550, totalLosDos: 1650, highlight: false },
    { id: 'pareja_constancia', internalName: 'Pareja Constancia', alMes: 2, sesiones: 7, frecuencia: ['3 el primer mes,', 'luego cada 15 días'], cadaUno: 325, losDos: 650, totalLosDos: 1950, highlight: true },
  ],
  // Igual que en los planes individuales: un solo catálogo (21-dic-2026). Antes, «★ Recomendado» del banner.
  badgeRecomendado: 'Recomendado',
  // 1 mes, sin paquete.
  mesSuelto: { id: 'pareja_mes', internalName: 'Pareja 1 mes', sesiones: 3, detalle: 'Un mes de seguimiento', cadaUno: 420, losDos: 840 },
  // Lo que incluye (21-dic-2026): las mismas tres ideas de `incluyenTodos`, «para cada uno», y aquí el
  // detalle de «Ver qué incluye», uno por idea y en el mismo orden. Las asesorías grupales, en el detalle del tercero (22-dic-2026). Sin «en la app».
  // Textos literales de Alejandro (21-dic-2026): tomarlas juntas es una recomendación, no una regla.
  incluye: [
    {
      titulo: 'Sus sesiones',
      detalle: 'Les recomendamos tomarlas el mismo día, una después de la otra. La primera es como una sesión conjunta de 2 horas, una hora para cada uno: así conocemos mejor cómo come cada uno, sus rutinas y lo que comparten. Si les conviene más, también podemos separarlas. En Lince o por videollamada.',
    },
    {
      titulo: 'Su plan',
      detalle: 'Cada uno tiene su propio plan, según su objetivo y lo que le gusta comer. Los armamos pensando también en lo que comparten: sus rutinas, las comidas juntos y los días que salen.',
    },
    {
      titulo: 'Su seguimiento diario',
      detalle: 'Cada uno con su chat con nuestro equipo, para dudas como qué pedir en un restaurante o qué hacer si se salieron del plan. De lunes a viernes de 9 a. m. a 6 p. m. y los sábados de 9 a. m. a 1 p. m. Además, tienen dos asesorías grupales cada semana: los miércoles de 7 a 8 p. m. y los domingos de 8 a 9 p. m.',
    },
  ],
  // Mensaje del botón: «vengo de la web» es la marca de origen de todos los CTA
  // (ver WA_DEFAULT_MESSAGE en src/config.js) y nombra el producto porque ya lo eligió.
  waMensaje: 'Hola, vengo de la web y quiero el Plan Parejas.',
};

// ─── Planes familiares (catálogo único, opción B, Alejandro 21-dic-2026) ──────
// Desde el 22-dic-2026 la portada ya no lee esto: el Plan Parejas va en la lista única de planes
// (ListaPlanes.astro, con OPCIONES_PAREJA de pago-parejas.js). Queda para cuando haya más opciones familiares.
// En la portada, debajo de los planes individuales, una fila «Planes familiares · Nuevo» que se
// despliega. `opciones` es una lista: hoy solo Parejas; «más adelante vamos a sacar más opciones
// ahí». Cada opción trae su presentación, la franja (`incluye`, mismo orden que `incluyenTodos`) y
// sus tarjetas. Las cifras salen de su plan; aquí no se escribe ningún precio.
const tarjetasParejas = () => {
  const m = planParejas.mesSuelto;
  // Como en los individuales, la recomendada va al medio: 1 mes, la recomendada y la otra de 3 meses.
  const paquetes = [...planParejas.paquetes.filter((o) => o.highlight), ...planParejas.paquetes.filter((o) => !o.highlight)];
  return [
    { id: m.id, nombre: `${m.sesiones} sesiones · 1 mes`, detalle: m.detalle, precio: m.cadaUno, unidad: 'cada uno',
      losDos: m.losDos, unidadLosDos: 'los dos', highlight: false },
    ...paquetes.map((o) => ({ id: o.id, nombre: `${o.sesiones} sesiones · 3 meses`, detalle: o.frecuencia.join(' '),
      precio: o.cadaUno, unidad: 'al mes, cada uno', losDos: o.losDos, unidadLosDos: 'al mes los dos', highlight: o.highlight })),
  ];
};

export const planesFamiliares = {
  titulo: 'Planes familiares',
  badge: 'Nuevo',
  resumen: 'Plan Parejas: para venir de a dos. Pronto, más opciones.',
  opciones: [
    {
      id: planParejas.id,
      etiqueta: 'Parejas',
      intro: planParejas.tagline,
      nota: 'para cada uno',
      incluye: planParejas.incluye,
      badge: planParejas.badgeRecomendado,
      tarjetas: tarjetasParejas(),
    },
  ],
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
