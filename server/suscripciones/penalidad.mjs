// Penalidad por cancelar a mitad del paquete (spec 2026-10-27). Se paga con una
// preferencia de pago único cuyo external_reference es «pen-<id de suscripción>».
// Al aprobarse: penalidad pagada y, si la suscripción seguía activa, se cancela.
import * as sus from './repo.mjs';
import { avisarBaja, cancelarEnMp } from './procesar.mjs';
import { avisarFijas } from '../reservas/aviso-equipo.mjs';
import { correoEquipoSuscripcion } from './correos.mjs';
import { correoEquipoAlerta } from '../reservas/correos.mjs';
import { formatoSoles } from '../../src/data/duraciones.js';
import { condicionesSuscripcion, penalidadAlCancelar } from './calculo.mjs';
import { siteUrl } from '../http.mjs';
import { pagadorMp } from '../reservas/mercadopago.mjs';
import { culqiAbierto, ventanaCulqi } from '../pagos/culqi.mjs';
import { esCulqi } from '../../src/data/pasarelas.js';

// Con qué se paga la penalidad: con la pasarela del plan. Si Culqi está apagado, con Mercado Pago, para que nadie se
// quede sin poder pagarla. → { url } o, para la ventana de Culqi, { culqi, s }.
export async function abrirPagoPenalidad(env, deps, s) {
  if (!esCulqi(s) || !culqiAbierto(env)) return { url: await urlPagoPenalidad(env, deps, s) };
  const monto = await fijarMonto(deps, s);
  const [nombres, ...apellidos] = String(s.nombre ?? '').split(' ');
  return { s: s.token, culqi: ventanaCulqi(env, { titulo: `Penalidad por cancelar · ${titulo(s)}`, montoCentimos: monto, email: s.email, nombres, apellidos: apellidos.join(' ') }) };
}
async function fijarMonto(deps, s) {
  const activa = ['pendiente', 'activa'].includes(s.estado);
  const monto = activa ? penalidadAlCancelar(s) : s.penalidad_centimos;
  if (activa) await sus.cotizarPenalidad(deps.db, s.id, monto, deps.ahora());
  return monto;
}

const titulo = (s) => condicionesSuscripcion(s.producto, s.duracion_meses)?.titulo ?? s.producto;

// Abre el pago de la penalidad (preferencia pen-<id>) y devuelve su url. En una activa la penalidad se calcula
// hoy y se guarda: el webhook valida el pago contra ese monto. En una cancelada, la que quedó guardada.
export async function urlPagoPenalidad(env, deps, s) {
  const ahora = deps.ahora();
  const monto = await fijarMonto(deps, s);
  const pref = await deps.mp.crearPreferencia({
    reservaId: `pen-${s.id}`, titulo: `Penalidad por cancelar · ${titulo(s)}`, montoCentimos: monto,
    pagador: pagadorMp({ nombres: s.nombre, email: s.email, whatsapp: s.whatsapp }),
    venceEn: new Date(ahora.getTime() + 24 * 3600000), ahora, urlRetorno: `${siteUrl(env)}/suscripcion/cancelar/?s=${s.token}&pago=1`,
    urlNotificacion: `${siteUrl(env)}/api/reservas/webhook-mp`,
  });
  return pref.init_point;
}

const avisarDevolver = (deps, env, detalle) => avisarFijas(deps, env, correoEquipoAlerta({ asunto: 'Devolver pago de penalidad', detalle }));

export async function procesarPagoPenalidad(deps, env, pago) {
  const s = await sus.porId(deps.db, String(pago.external_reference).slice(4));
  if (!s || pago.status !== 'approved') return { estado: 'ignorado' };
  const monto = `${pago.currency_id} ${pago.transaction_amount}`;
  if (pago.currency_id !== 'PEN' || Math.round(Number(pago.transaction_amount) * 100) !== s.penalidad_centimos) {
    console.error('penalidad con monto distinto', s.id, pago.id);
    await avisarDevolver(deps, env, `${s.nombre}: el pago ${pago.id} de la penalidad (${monto}) no coincide con lo que se le cobró (${formatoSoles(s.penalidad_centimos / 100)}). No se marcó como pagada. Devuélvelo y pídele que pague desde el link de su correo.`);
    return { estado: 'monto_invalido' };
  }
  if (!(await sus.marcarPenalidadPagada(deps.db, { id: s.id, mpPaymentId: String(pago.id), ahora: deps.ahora() }))) {
    // El reintento del mismo pago no alerta; un segundo pago distinto sí (pagó dos veces).
    const actual = await sus.porId(deps.db, s.id);
    if (String(pago.id) !== actual.penalidad_mp_payment_id) {
      await avisarDevolver(deps, env, `${s.nombre}: pagó otra vez la penalidad (pago ${pago.id}, ${monto}), que ya figuraba pagada. Devuelve este pago.`);
    }
    return { estado: 'ya_pagada' };
  }
  if (['pendiente', 'activa'].includes(s.estado)) {
    await cancelarEnMp(deps, env, s);
    const res = await sus.cancelar(deps.db, { id: s.id, motivo: 'paciente_boton', ahora: deps.ahora() });
    if (res.cambio) {
      await avisarBaja(deps, env, s.id, { tipoEquipo: 'cancelada_pagada', penalidad: s.penalidad_centimos, penalidadPagada: true });
    }
    // Si otro camino ganó la baja, ya la avisó como pagada: no se manda nada más.
    return { estado: res.cambio ? 'cancelada' : 'pagada' };
  }
  await avisarFijas(deps, env, correoEquipoSuscripcion('penalidad_pagada', await sus.porId(deps.db, s.id)));
  return { estado: 'pagada' };
}
