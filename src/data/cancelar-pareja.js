// Opciones de «Cancelar mi plan» de una pareja (spec 2026-12-02, «Cancelación y penalidad»), a partir de `pareja`
// del GET /api/suscripciones/cancelar. Pura: la usan /suscripcion/cancelar/ y sus pruebas.
// - Una opción por persona que sigue; «los dos» solo si siguen las dos (si ya salió una, ambos_penalidad_centimos
//   es la de quien queda y no se ofrece como «los dos»).
// - solo_ambos (antes del primer cobro, o sin tiempo para el traspaso): solo «los dos».
// - puede_traspaso: quien paga es paciente y se retira; la otra persona pasa a una membresía propia.
// - salida_por_traspaso (Mercado Pago no deja bajar el monto): toda salida de una persona va por el traspaso, así
//   que la opción avisa del límite (si vence, el plan termina sin otra penalidad: no es el traspaso que pide quien
//   paga), y la de quien paga no se repite junto a «Me retiro y … paga lo suyo», que sí avisa de la segunda.
import { formatoSoles } from './duraciones.js';

const soles = (c) => formatoSoles(Math.round(c / 100));
const fmt = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', day: 'numeric', month: 'long' });

// «14 de enero»: el día del límite del traspaso en Lima.
export function fechaLimite(iso) {
  const ms = Date.parse(iso ?? '');
  return Number.isFinite(ms) ? fmt.format(new Date(ms)) : null;
}

export function opcionesCancelarPareja(d) {
  const p = d?.pareja;
  if (!p) return [];
  const personas = p.personas ?? [];
  const siguen = personas.filter((x) => x.sigue);
  const ambos = { quien: 'ambos', titulo: 'Cancelar el plan de los dos', penalidad_centimos: p.ambos_penalidad_centimos };
  if (siguen.length === 2 && p.solo_ambos) return [ambos];
  if (siguen.length < 2) {
    // Queda una sola persona: cancelar su plan es cancelar el plan entero, con la penalidad que cobra el servidor.
    return siguen.map((x) => ({ quien: x.orden, titulo: `Cancelar el plan de ${x.nombre}`, penalidad_centimos: p.ambos_penalidad_centimos }));
  }
  const fecha = fechaLimite(p.traspaso_limite);
  const otra = (orden) => personas.find((x) => x.orden !== orden);
  const traspaso = p.puede_traspaso && p.quien_paga_orden ? personas.find((x) => x.orden === p.quien_paga_orden) : null;
  const ops = [];
  for (const x of personas) {
    // Con el monto fijo, «Cancelar el plan de <quien paga>» sería el mismo camino que el traspaso.
    if (p.salida_por_traspaso && traspaso && x.orden === traspaso.orden) continue;
    const op = { quien: x.orden, titulo: `Cancelar el plan de ${x.nombre}`, penalidad_centimos: x.penalidad_centimos };
    if (p.salida_por_traspaso && fecha) {
      // Traspaso implícito: si no se autoriza a tiempo, el plan solo termina (sin otra penalidad; spec «Si no
      // autoriza, ese cobro se pierde»). La autoriza quien sigue o quien paga.
      const sigue = otra(x.orden);
      const suya = sigue?.orden === p.quien_paga_orden;
      op.aviso = suya
        ? `Para bajar tu cobro, sigues con una membresía nueva con la cuota de una persona. Tienes que autorizarla antes del ${fecha}; si no, el plan termina, sin otra penalidad.`
        : `Para bajar tu cobro, ${sigue?.nombre ?? 'la otra persona'} sigue con una membresía nueva con la cuota de una persona. Hay que autorizarla antes del ${fecha}; si no, el plan termina, sin otra penalidad.`;
    }
    ops.push(op);
  }
  ops.push(ambos);
  if (traspaso && fecha) {
    const sigue = otra(traspaso.orden);
    ops.push({
      quien: traspaso.orden, traspaso: true, titulo: `Me retiro y ${sigue.nombre} paga lo suyo`, penalidad_centimos: traspaso.penalidad_centimos,
      aviso: `Si ${sigue.nombre} no autoriza su membresía nueva antes del ${fecha}, el plan se cancela`
        + (sigue.penalidad_centimos > 0 ? ` y cuenta como salida de los dos: asumes también su penalidad (${soles(sigue.penalidad_centimos)}).` : '.'),
    });
  }
  return ops;
}

// Texto sobre las opciones. Con «solo los dos», la causa que manda el servidor (motivo_solo_ambos): antes del primer
// cobro; a menos de un día del siguiente cobro sin poder bajar el monto; o sin cobro mensual en Mercado Pago.
const SIN_COBRO = 'Desde aquí solo se puede cancelar el plan de los dos. Si quieres que una persona siga, escríbenos por WhatsApp y lo vemos contigo.';
const MOTIVOS = {
  primer_cobro: 'Antes del primer cobro solo se puede cancelar el plan de los dos.',
  tarde: 'Tu siguiente cobro es en menos de un día: por ahora solo se puede cancelar el plan de los dos. Si quieres que una persona siga, escríbenos por WhatsApp.',
  sin_cobro: SIN_COBRO,
};
export function introCancelarPareja(d) {
  const p = d?.pareja;
  const siguen = (p?.personas ?? []).filter((x) => x.sigue);
  if (siguen.length === 1) {
    const salio = (p.personas ?? []).find((x) => !x.sigue);
    return `${salio ? `${salio.nombre} ya dejó el plan` : 'Una persona ya dejó el plan'}. Si cancelas el de ${siguen[0].nombre}, ya no se cobra nada más.`;
  }
  if (p?.solo_ambos) return MOTIVOS[p.motivo_solo_ambos] ?? SIN_COBRO;
  return '¿Quién deja el plan? Si sale una persona, la otra sigue con su plan y su cuota.';
}
