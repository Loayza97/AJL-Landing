// Versiones de los textos que el paciente acepta en el paso 4. Se guardan con
// cada reserva: si el texto cambia, sube la versión.
export const CONDICIONES_VERSION = '2026-12-21.2'; // 2026-12-21.2: punto 9, «Usamos tus datos solo para atenderte» contradecía la política de privacidad (que tiene otros usos, p. ej. novedades con consentimiento): ahora remite a ella. 2026-12-21: punto 2, lo que incluye cada acompañamiento (sin «en la app» ni clases grupales; «un o una nutricionista») y la evaluación no incluye plan de alimentación; puntos 3d y 4, «la misma persona del equipo de nutricionistas» en lugar de «la misma nutricionista» (mismo sentido); punto 3d, que las dos sesiones de Parejas vayan seguidas, el mismo día, con la misma persona y la misma modalidad pasa de regla a recomendación (se separan pidiéndolo por WhatsApp; en la web se siguen reservando juntas). Punto 2, si al terminar la evaluación, en la misma cita y antes de la entrevista a profundidad, la persona se suscribe por 3 o 6 meses, se le devuelven los S/80 (reemplaza la regla del 29-nov-2026: la evaluación no se descuenta). La regla anterior de Parejas también estaba en «Ver qué incluye» y en `planParejas.nota` (src/data/plans.js): cambiadas a la vez. 2026-12-04.2: Plan Parejas con la salida de una persona por membresía propia (sin bajar el monto en Mercado Pago), plazo de 24 h, solo las dos antes del primer cobro, cobro fallido, y punto en el resumen. 2026-12-04: sección «Plan Parejas» (cada persona es un paciente, penalidad por persona que sale, traspaso si quien paga se retira). 2026-11-30: punto 7b, cómo pedir un cambio o una devolución (requisito de Culqi), y el titular pasa a Alejandro Juan Loayza Jordan (RUC 10). 2026-11-29.3: mover una cita con menos de 48 h pasa de S/40 a S/80. .2: cambios y cancelación de paquetes (política del 11-nov-2026). 2026-11-29: la evaluación ya no se descuenta de un plan. 2026-11-23: el cobro mensual automático es solo con tarjeta (sin Yape). 2026-11-06: el plan de 1 mes ya no tiene cobro automático
export const NOVEDADES_TEXTO =
  'Quiero recibir novedades y promociones de AJL Nutrición por correo. (v2026-10-01)';

// Resumen en 9 puntos que se abre en una ventana desde el paso 4. Tiene que
// decir lo mismo que /condiciones/ y /privacidad/.
export const RESUMEN_CONDICIONES = [
  { t: 'Precio y pago', d: 'Los precios están en soles y no tienen recargo por tarjeta. Pagas en Mercado Pago con tarjeta, Yape o dinero en tu cuenta. Con tarjeta de crédito puedes pagar en cuotas; si hay intereses, los cobra tu banco.' },
  { t: 'Pago mensual automático', d: 'Sin renovación; si cancelas un paquete antes del último cobro, pagas la diferencia de los meses usados con el precio que les correspondía.' },
  { t: 'Cambios y cancelación', d: 'Puedes cambiar sesiones o duración, o cancelar. Si acortas o cancelas, los meses usados se recalculan y se paga la diferencia. No devolvemos dinero: un saldo a favor se descuenta de tus cuotas o de tu renovación, salvo que seamos nosotros quienes no podamos atenderte.' },
  { t: 'Tus citas', d: 'Al comprar eliges tu primera sesión. Las siguientes las coordinas con tu nutricionista dentro del plazo de tu plan. Si no agendas, te escribimos hasta 4 veces; si no respondes, esa sesión se da por usada y no se devuelve.' },
  { t: 'Plazo', d: 'El paquete de 3 meses se usa en 3 meses y el de 6 meses en 6, desde que recibes tu plan. Puedes congelarlo 1 semana en el de 3 meses y 2 semanas en el de 6. Si pediste hora a tiempo y no tuvimos ninguna, te alargamos el plazo.' },
  { t: 'Evaluación', d: 'No incluye plan de alimentación. Si al terminarla, en la misma cita y antes de la entrevista a profundidad, te suscribes por 3 o 6 meses, te devolvemos los S/80 después de confirmar el pago del paquete. Más tarde ese día ya no aplica.' },
  { t: 'Mover o cancelar', d: 'Mover una cita es gratis hasta 48 horas antes. Con menos de 48 horas cuesta S/80. La evaluación y la sesión única se devuelven si cancelas hasta 48 horas antes; después solo se pueden mover. Si no vienes, la sesión se pierde.' },
  { t: 'Si no podemos atenderte', d: 'Si AJL no puede darte el servicio, te devolvemos lo que no usaste.' },
  { t: 'Plan Parejas', d: 'Cada persona es un paciente distinto y paga una sola. Con pago mensual se puede cancelar a una persona o a las dos; la penalidad es por persona que sale y la asume quien paga. Si sale una, la otra sigue con una membresía propia con su cuota.' },
];

// La política tiene su propia versión y fecha (src/pages/privacidad.astro: 1.12, 21-dic-2026); con la reserva se
// guarda solo CONDICIONES_VERSION.
export const RESUMEN_PRIVACIDAD = [
  { t: 'Qué datos pedimos', d: 'Nombres, apellidos, WhatsApp, correo, fecha de nacimiento y documento de identidad.' },
  { t: 'Para qué', d: 'Para gestionar tu reserva y tu pago, enviarte la confirmación, emitir tu comprobante y preparar tu primera sesión. También miramos, en conjunto, las edades de quienes compran para orientar nuestros servicios y nuestra publicidad.' },
  { t: 'Si no completas tu pago', d: 'Podemos escribirte por WhatsApp para ayudarte con tu reserva. Si no pagas, borramos tus datos de contacto a los 30 días.' },
  { t: 'Con quién se comparten', d: 'Mercado Pago procesa el pago, Google Calendar guarda tu cita y usamos proveedores para alojar el sitio y enviar correos (Cloudflare y Resend). Tus datos de tarjeta no pasan por nosotros.' },
  { t: 'Tus derechos', d: 'Puedes pedir acceder, corregir o eliminar tus datos escribiendo a reclamos@ajlnutricion.com.' },
];
