// Pago mensual confirmado al autorizar, sin esperar el primer cobro (spec 2026-12-16-confirmacion-sin-espera).
// Si ese cobro sale rechazado, la suscripción se cancela antes de cobrar o el cobro no llega en HORAS_SIN_COBRO,
// el equipo recibe un aviso, una sola vez por suscripción. La cita no se cancela sola: la decide el equipo por WhatsApp.
// Sin migración: las marcas van en sync_estado (`sus_autorizada:<id>` y `sus_sin_cobro:<id>`).
import { avisarFijas } from '../reservas/aviso-equipo.mjs';
import { correoEquipoAlerta } from '../reservas/correos.mjs';
import { etiquetaLima } from '../reservas/tiempo.mjs';

// 24 de 24 primeros cobros (desde el 01-oct-2026) llegaron a menos de 16 min de abrir el pago: 1 h es casi
// cuatro veces eso y deja tiempo al equipo aunque la cita sea el mismo día. La revisión corre cada 15 min.
export const HORAS_SIN_COBRO = 1;
// Avisos por vuelta de la revisión: cada uno cuesta dos consultas y la vuelta tiene cupo (revision.mjs).
export const MAX_AVISOS_POR_VUELTA = 3;
const AUTORIZADA = 'sus_autorizada:';
const AVISADA = 'sus_sin_cobro:';
const reservar = (db, clave, valor) => db.prepare('INSERT INTO sync_estado (clave, valor) VALUES (?1, ?2) ON CONFLICT (clave) DO NOTHING').bind(clave, valor);

// La primera vez que la web ve autorizada la suscripción (de ahí se cuenta el plazo). Las siguientes no cambian nada.
export const marcarAutorizada = (db, susId, ahora) => reservar(db, AUTORIZADA + susId, ahora.toISOString()).run();

const MOTIVO = {
  rechazado: (detalle) => `Mercado Pago rechazó el primer cobro${detalle ? ` (${detalle})` : ''}`,
  cancelada: () => 'la suscripción quedó cancelada en Mercado Pago antes del primer cobro',
  no_llego: () => `el primer cobro no llega después de ${HORAS_SIN_COBRO} h`,
};

function texto(f, nutricionistas, motivo, detalle) {
  const nutri = nutricionistas.find((n) => n.id === f.nutricionista_id)?.nombre ?? 'el equipo';
  const cita = f.estado === 'pagada_sin_hora'
    ? 'su hora se ocupó mientras pagaba y se le pidió elegir otra'
    : `${f.pareja_id ? 'las dos citas del Plan Parejas quedaron confirmadas' : 'su cita quedó confirmada'} (${etiquetaLima(f.inicio_utc)}, con ${nutri})`;
  const sus = f.sus_estado === 'pendiente' ? '' : ` En la web, su plan figura «${f.sus_estado}».`;
  return `${f.nombre} (${f.whatsapp ?? 'sin WhatsApp'}) autorizó su pago mensual y ${cita}, pero ${MOTIVO[motivo](detalle)}.${sus}`
    + ' La web no canceló la cita: escríbanle por WhatsApp y decidan si se mantiene. Si después llega «Suscripción nueva» de esta persona, el cobro entró.';
}

// La reserva de la suscripción quedó confirmada (o pagada sin hora) solo con la autorización: todavía sin cobros.
export async function citaSinCobro(db, susId) {
  const f = await db.prepare('SELECT s.cobros_aprobados, r.estado FROM suscripciones s JOIN reservas r ON r.id = s.reserva_id WHERE s.id = ?1').bind(susId).first();
  return Boolean(f) && f.cobros_aprobados === 0 && ['confirmada', 'pagada_sin_hora'].includes(f.estado);
}

// motivo: 'rechazado' | 'cancelada' | 'no_llego'; detalle: status_detail del pago. Solo avisa si la reserva está
// confirmada (o pagada sin hora) y la suscripción sigue sin cobros. Devuelve true si este llamado avisó.
export async function avisarSinCobro(deps, env, susId, { motivo, detalle = null }) {
  const f = await deps.db.prepare(`SELECT s.nombre, s.whatsapp, s.cobros_aprobados, s.estado AS sus_estado, r.estado, r.inicio_utc, r.nutricionista_id, r.pareja_id
    FROM suscripciones s JOIN reservas r ON r.id = s.reserva_id WHERE s.id = ?1`).bind(susId).first();
  if (!f || f.cobros_aprobados > 0 || !['confirmada', 'pagada_sin_hora'].includes(f.estado)) return false;
  // Se toma la marca antes de enviar (dos caminos a la vez mandan un solo aviso). Si el correo no sale, se
  // suelta: la revisión de cada 15 min lo vuelve a intentar (como «no llega»).
  const tomado = await reservar(deps.db, AVISADA + susId, `${deps.ahora().toISOString()} ${motivo}`).run();
  if (tomado.meta.changes !== 1) return false;
  const enviado = await avisarFijas(deps, env, correoEquipoAlerta({ asunto: `Cita confirmada sin primer cobro: ${f.nombre}`,
    detalle: texto(f, deps.nutricionistas, motivo, detalle) }));
  if (!enviado) await deps.db.prepare('DELETE FROM sync_estado WHERE clave = ?1').bind(AVISADA + susId).run();
  return enviado;
}

// Lo llama la revisión de cobros (cada 15 min). cobradas: preapprovals en los que Mercado Pago ya marca un cobro;
// ese cobro lo registra la revisión, así que no se avisa. Devuelve cuántos avisos salieron.
export async function revisarSinCobro(deps, env, { cobradas = new Set(), quedaCupo = () => true } = {}) {
  if (!quedaCupo()) return 0;
  const limite = new Date(deps.ahora().getTime() - HORAS_SIN_COBRO * 3600000).toISOString();
  const { results } = await deps.db.prepare(
    `SELECT s.id, s.mp_preapproval_id FROM sync_estado k
       JOIN suscripciones s ON k.clave = ?1 || s.id
       JOIN reservas r ON r.id = s.reserva_id
     WHERE k.valor < ?2 AND s.cobros_aprobados = 0 AND r.estado IN ('confirmada', 'pagada_sin_hora')
       AND NOT EXISTS (SELECT 1 FROM sync_estado a WHERE a.clave = ?3 || s.id)
       AND COALESCE(s.mp_preapproval_id, '') NOT IN (SELECT value FROM json_each(?5))
     ORDER BY k.valor LIMIT ?4`,
  ).bind(AUTORIZADA, limite, AVISADA, MAX_AVISOS_POR_VUELTA, JSON.stringify([...cobradas].map(String))).all();
  let avisos = 0;
  for (const c of results) {
    if (!quedaCupo()) break;
    if (await avisarSinCobro(deps, env, c.id, { motivo: 'no_llego' })) avisos += 1;
  }
  return avisos;
}
