// Links directos a /reservar/ por producto y duración (Joaquín, 2026-10-26): con
// `meses` caen en el calendario. Los usa /reservar/ para leerlos y escribirlos en
// la barra de direcciones, y el panel para la lista «Links de reserva».
import { plans, monthlyPlans, planParejas } from './plans.js';
import { duracionesDe } from './duraciones.js';

const meses = (n) => (n === 1 ? 'Mes a mes' : `${n} meses`);

export const linkReserva = (plan, n, forma) => `/reservar/?plan=${plan}${n ? `&meses=${n}` : ''}${forma === 'mensual' ? '&forma=mensual' : ''}`;

// Un link que se paga con Culqi (29-dic-2026) es el de siempre más el código que da el panel.
export const conCodigo = (ruta, k) => `${ruta}&k=${encodeURIComponent(k)}`;
// Lo que acompaña al link en el mensaje de WhatsApp.
export const consejoPago = (pasarela) => `Para que tu pago pase a la primera: hazlo desde tu celular, con tu wifi o tus datos${
  pasarela === 'culqi' ? '.' : ', y si tienes cuenta de Mercado Pago entra con ella.'}`;

const OPCIONES_PAREJAS = [...planParejas.paquetes, planParejas.mesSuelto].map((o) => o.id);
export const linkParejas = (opcion) => `/reservar/?plan=${planParejas.id}&opcion=${opcion}`;

// Qué paso abre un link (22-dic-2026: ya no hay pantalla de duración ni pantalla propia del Plan Parejas, y la forma
// de pago se elige en el paso 4, así que `&forma=` de un link viejo se ignora):
//   - plan mensual con duración válida → calendario; sin ella → paso 1 con ese plan marcado;
//   - plan de pago único (la evaluación) → calendario;
//   - Plan Parejas con `opcion` (lo que manda «Continuar» de la portada) → calendario de esa opción, que ya dice sus
//     meses; sin opción (o ?plan=navidad, la oferta que terminó) → paso 1 con el grupo de Parejas abierto;
//   - plan desconocido → paso 1.
const MESES_PAREJA = { [planParejas.mesSuelto.id]: 1 };
export function destinoLink(plan, n, _forma, opcion) {
  if (plan === planParejas.id && OPCIONES_PAREJAS.includes(opcion)) return { paso: 'p3', plan: opcion, pareja: true, meses: MESES_PAREJA[opcion] ?? 3 };
  if (plan === planParejas.id || plan === 'navidad') return { paso: 'p1', parejas: true };
  if (!plan || !Object.hasOwn(plans, plan)) return { paso: 'p1' };
  const durs = duracionesDe(plan);
  if (!durs) return { paso: 'p3', plan };
  const d = durs.find((x) => String(x.meses) === String(n));
  return d ? { paso: 'p3', plan, meses: d.meses } : { paso: 'p1', plan };
}

export const LINKS_RESERVA = [
  ...monthlyPlans.flatMap((p) => duracionesDe(p.id).map((d) => ({
    producto: p.internalName, detalle: `${p.name}, ${meses(d.meses).toLowerCase()}`, ruta: linkReserva(p.id, d.meses), // Sin «Copiar (mensual)» en el mes a mes: cobraría sin fin (Alejandro, 2026-11-06).
    rutaMensual: d.meses > 1 ? linkReserva(p.id, d.meses, 'mensual') : null,
  }))),
  { producto: plans.basico.internalName, detalle: plans.basico.name, ruta: linkReserva('basico') },
  { producto: 'Evaluación', detalle: 'Una evaluación', ruta: linkReserva('evaluacion') },
];
