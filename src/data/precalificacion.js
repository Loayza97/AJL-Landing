// ─── Precalificación de «Quiero mi plan» (prototipo, 25-dic-2026) ───────────
// La comparten /quiero-mi-plan/ (navegador) y /api/quiero-mi-plan (servidor).
//  · intento: médico y entrenador por separado.
//  · urgencia: cuándo quiere empezar; ningún texto habla de fechas de resultados.
// No se vuelven a pedir nombre, correo, WhatsApp ni reto: ya están en `personas`.
import { plans } from './plans.js';

export const PREGUNTAS = [
  {
    id: 'intento',
    texto: '¿Ya has intentado bajar de peso?',
    ayuda: 'Marca lo más reciente. Aquí no hay respuesta mala.',
    opciones: [
      { id: 'por_mi_cuenta', texto: 'Sí, por mi cuenta' },
      { id: 'nutricionista', texto: 'Sí, con nutricionista' },
      { id: 'entrenador', texto: 'Sí, con entrenador' },
      { id: 'medico', texto: 'Sí, con médico' },
      { id: 'no', texto: 'No, esta es la primera vez' },
    ],
  },
  {
    id: 'como_le_fue',
    texto: '¿Cómo te fue?',
    soloSiIntento: true, // solo si marcó un «sí»
    opciones: [
      { id: 'mantengo', texto: 'Bajé y me mantengo' },
      { id: 'recupere', texto: 'Bajé, pero volví a subir' },
      { id: 'estanque', texto: 'Bajé un poco y me estanqué' },
      { id: 'sin_resultados', texto: 'No vi resultados' },
      { id: 'no_sostuve', texto: 'No pude sostenerlo' },
    ],
  },
  {
    id: 'urgencia',
    // Sin fechas de resultados en ningún texto.
    texto: '¿Cuándo te gustaría empezar a bajar de peso?',
    porConfirmar: true,
    opciones: [
      { id: 'esta_semana', texto: 'Esta semana' },
      { id: 'este_mes', texto: 'Este mes' },
      { id: 'mas_adelante', texto: 'Más adelante' },
      { id: 'mirando', texto: 'Solo estoy viendo opciones' },
    ],
  },
  {
    id: 'presupuesto',
    texto: '¿Cuánto podrías invertir al mes en asesoría y acompañamiento?',
    ayuda: 'Así te mostramos la opción que va contigo.',
    porConfirmar: true,
    // Los tramos no se pisan: «más de 600» es estrictamente mayor.
    opciones: [
      { id: 'menos250', texto: 'Menos de S/250' },
      { id: '250a349', texto: 'De S/250 a S/349' },
      { id: '350a600', texto: 'De S/350 a S/600' },
      { id: 'mas600', texto: 'Más de S/600' },
    ],
  },
];

// ¿Marcó que ya lo intentó? Entonces le toca «¿Cómo te fue?».
export const yaLoIntento = (r = {}) => !!r.intento && r.intento !== 'no';

export const preguntaDe = (id) => PREGUNTAS.find((p) => p.id === id) || null;
export const opcionValida = (pregunta, valor) => !!preguntaDe(pregunta)?.opciones.some((o) => o.id === valor);

// Las preguntas que le tocan según lo que ya respondió.
export const preguntasPara = (r = {}) => PREGUNTAS.filter((p) => !p.soloSiIntento || yaLoIntento(r));

// Avance de las bolitas de «Quiero mi plan». Siempre una bolita por pregunta de PREGUNTAS, en su sitio. Depende de la
// lista, no de un caso: toda pregunta que las respuestas dejan fuera (hoy solo «¿Cómo te fue?») y que ya quedó atrás se
// marca recorrida y «no aplica». actual: índice de la pregunta en pantalla; con camino, todas recorridas.
export function avanceDe(r = {}, visible = null, camino = false) {
  const aplican = new Set(preguntasPara(r).map((p) => p.id));
  const n = PREGUNTAS.length;
  const actual = camino ? n : Math.max(PREGUNTAS.findIndex((p) => p.id === visible), 0);
  return {
    n, actual, hecho: n > 1 ? Math.min(actual, n - 1) / (n - 1) : 0,
    pasos: PREGUNTAS.map((p, i) => ({
      id: p.id, numero: i + 1, on: i <= actual, actual: i === actual && !camino,
      estado: i < actual ? (aplican.has(p.id) ? 'respondida' : 'no aplica') : null,
    })),
  };
}

export function siguientePregunta(r = {}) {
  return preguntasPara(r).find((p) => !(p.id in r))?.id || null;
}

export const CAMINOS = ['clase', 'clinica', 'planes', 'videollamada', 'whatsapp'];
export function caminoDe(presupuesto) {
  return { menos250: 'clase', '250a349': 'clinica', '350a600': 'planes', mas600: 'videollamada' }[presupuesto] || null;
}

// Quien «solo está viendo opciones» no va al calendario: va a los planes de la web.
// El camino guardado no cambia (planes o videollamada), así las cifras viejas y nuevas se comparan igual.
export const soloViendo = (r = {}, camino = '') => r.urgencia === 'mirando' && (camino === 'planes' || camino === 'videollamada');

// ─── A dónde va cada persona ───────
//   clase       la clase y los recursos gratis.
//   web         una pantalla puente y de ahí a los planes de la web.
//   calendario  el calendario de la videollamada.
// Una pasada vieja guardada con camino «whatsapp» (antes se podía salir a WhatsApp a media pregunta) no rompe nada:
// sin presupuesto vuelve a las preguntas; con presupuesto, sigue a su destino.
export const VISTAS = ['clase', 'web', 'calendario'];
// La página de los planes: la misma que abre el botón «Mira nuestros planes» de la portada (Hero.astro).
export const PLANES_WEB = '/reservar/';
// «Prefiero ver los planes y sus precios» en el calendario: a qué caminos se les muestra.
export const PLANES_EN_CALENDARIO = ['planes', 'videollamada'];
export function vistaDe(r = {}, camino = '') {
  const c = CAMINOS.includes(camino) && camino !== 'whatsapp' ? camino : caminoDe(r.presupuesto);
  if (!c) return null;
  if (c === 'clase') return 'clase';
  if (c === 'clinica' || soloViendo(r, c)) return 'web';
  return 'calendario';
}

const precio = (id) => plans[id]?.price;
export const PRECIO = { acompanamiento: precio('acompanamiento'), constancia: precio('constancia'), transformacion: precio('transformacion') };
// Cuota mensual del programa de 3 meses (total ÷ 3), leída de plans.js.
const tresMeses = (id) => plans[id]?.programs?.find((x) => x.months === 3);
const cuota3 = (id) => { const x = tresMeses(id); return x ? Math.round(x.totalSoles / 3) : null; };
export const PRECIO_3M = {
  acompanamiento: { cuota: cuota3('acompanamiento'), total: tresMeses('acompanamiento')?.total },
  constancia: { cuota: cuota3('constancia'), total: tresMeses('constancia')?.total },
  transformacion: { cuota: cuota3('transformacion'), total: tresMeses('transformacion')?.total },
};

// ─── Mensaje para WhatsApp ──────────────────────────────────────────────────
// En primera persona, sin signos de pregunta y con la edad, para que quien lo lea no lo confunda con el formulario.
// Frases que se mantienen literales para reconocer estos mensajes: «Vengo de mis 2 días de comida»,
// «videollamada» y «la clase». Si llegó sin enlace, va sin nombre ni edad.
export const MARCA_WHATSAPP = 'Vengo de mi plan de 2 días.';

const INTENTO = {
  por_mi_cuenta: 'Ya lo intenté por mi cuenta',
  nutricionista: 'Ya lo intenté con nutricionista',
  entrenador: 'Ya lo intenté con entrenador',
  medico: 'Ya lo intenté con médico',
};
const RESULTADO = {
  mantengo: 'bajé y me mantengo',
  recupere: 'bajé, pero volví a subir',
  estanque: 'bajé un poco y me estanqué',
  sin_resultados: 'no vi resultados',
  no_sostuve: 'no pude sostenerlo',
};
const EMPEZAR = {
  esta_semana: 'Quiero empezar esta semana',
  este_mes: 'Quiero empezar este mes',
  mas_adelante: 'Quiero empezar más adelante',
  mirando: 'Por ahora estoy viendo opciones',
};
const MONTO = {
  menos250: 'menos de S/250 al mes',
  '250a349': 'de S/250 a S/349 al mes',
  '350a600': 'de S/350 a S/600 al mes',
  mas600: 'más de S/600 al mes',
};
export const MOTIVO_WHATSAPP = {
  clase: 'Quiero que me avisen cuando abran la clase.',
  clinica: 'Quiero saber cómo trabajan.',
  planes: 'Quiero una videollamada antes de elegir mi plan.',
  videollamada: 'Quiero agendar una videollamada.',
  sin_horario: 'Quiero agendar una videollamada, pero no encontré horario.',
  whatsapp: 'Prefiero conversarlo por aquí.',
};

export function mensajeWhatsapp(r = {}, { nombre = '', edad = null, camino = '' } = {}) {
  const frases = [];
  const quien = String(nombre || '').trim();
  const anios = Number.isInteger(edad) && edad > 0 && edad < 120 ? `tengo ${edad} años` : '';
  frases.push(quien ? `Hola, soy ${quien}${anios ? `, ${anios}` : ''}.` : (anios ? `Hola, ${anios}.` : 'Hola.'));
  frases.push('Quiero bajar de peso.');
  frases.push(MARCA_WHATSAPP);
  if (INTENTO[r.intento]) frases.push(`${INTENTO[r.intento]}${RESULTADO[r.como_le_fue] ? `: ${RESULTADO[r.como_le_fue]}` : ''}.`);
  else if (r.intento === 'no') frases.push('Es la primera vez que lo intento.');
  const empezar = EMPEZAR[r.urgencia];
  const monto = MONTO[r.presupuesto];
  if (empezar && monto) frases.push(`${empezar} y puedo invertir ${monto}.`);
  else if (empezar) frases.push(`${empezar}.`);
  else if (monto) frases.push(`Puedo invertir ${monto}.`);
  frases.push(MOTIVO_WHATSAPP[camino] || MOTIVO_WHATSAPP.whatsapp);
  return frases.join(' ');
}
