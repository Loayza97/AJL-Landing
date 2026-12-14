// Pagos rechazados para el panel (pedido de Alejandro, 13-dic-2026). Se leen de Mercado Pago al abrir el panel:
// así entran también los planes hechos a mano, cuyos rechazos la web nunca guardó. Se agrupan por persona, con lo
// que la base sabe de ella, el motivo en palabras simples y si ya se resolvió: pagó después o el equipo lo marcó.
import { cotizar } from '../reservas/catalogo.mjs';

export const DIAS = 30;
// Máximo de suscripciones a las que se les pregunta el próximo reintento en cada carga.
export const MAX_REINTENTOS = 8;
// Al suscribirse, Mercado Pago cobra unos soles para validar la tarjeta y los devuelve: no es una cuota.
export const VALIDACION_MAX_SOLES = 5;

export const MOTIVOS = {
  cc_rejected_insufficient_amount: 'Sin fondos o sin línea disponible en la tarjeta',
  cc_rejected_high_risk: 'Lo frenó el antifraude de Mercado Pago (no llega al banco)',
  cc_rejected_bad_filled_security_code: 'Código de seguridad mal escrito',
  cc_rejected_bad_filled_date: 'Fecha de vencimiento mal escrita',
  cc_rejected_bad_filled_card_number: 'Número de tarjeta mal escrito',
  cc_rejected_bad_filled_other: 'Algún dato de la tarjeta mal escrito',
  cc_rejected_call_for_authorize: 'El banco pide que el cliente autorice el pago',
  cc_rejected_card_disabled: 'Tarjeta desactivada: el cliente debe activarla con su banco',
  cc_rejected_duplicated_payment: 'Pago repetido',
  cc_rejected_max_attempts: 'Demasiados intentos con esa tarjeta',
  cc_rejected_blacklist: 'Mercado Pago no acepta esa tarjeta',
  cc_rejected_card_type_not_allowed: 'Ese tipo de tarjeta no se acepta',
  cc_rejected_insufficient_data: 'Faltaron datos de quien paga',
  cc_rejected_other_reason: 'El banco lo rechazó sin decir por qué',
  cc_rejected_time_out: 'Se demoró demasiado: suele pasar al reintentar',
  cc_amount_rate_limit_exceeded: 'Superó el límite de la tarjeta',
  rejected_by_issuer: 'El banco lo rechazó',
  rejected_by_bank: 'El banco lo rechazó',
};
export const motivo = (d) => MOTIVOS[d] ?? `Rechazado (${d || 'sin motivo'})`;
const TARJETAS = { credit_card: 'Crédito', debit_card: 'Débito', prepaid_card: 'Prepago' };

const texto = (v) => String(v ?? '').trim() || null;
const preDe = (p) => texto(p?.metadata?.preapproval_id) ?? texto(p?.point_of_interaction?.transaction_data?.subscription_id);
const tituloPlan = (producto, meses) => (producto ? cotizar(producto, meses)?.titulo ?? producto : null);
const nombreCliente = (c) => texto(c.c_nombre) ?? texto([c.c_nombres, c.c_apellido].filter(Boolean).join(' '));

// Todo lo que la base sabe, en pocas consultas (Cloudflare corta a las 50 por pedido).
async function mapas(db, ahora) {
  const desde = new Date(ahora.getTime() - (DIAS + 2) * 86400000).toISOString();
  const [sus, cobros, pagos, ext, marcas] = await Promise.all([
    db.prepare('SELECT id, nombre, email, whatsapp, producto, duracion_meses, mp_preapproval_id FROM suscripciones').all(),
    db.prepare('SELECT mp_payment_id, suscripcion_id FROM suscripcion_cobros WHERE creado_en >= ?1').bind(desde).all(),
    db.prepare(`SELECT p.mp_payment_id, r.id AS reserva_id, r.producto, r.duracion_meses, c.nombre AS c_nombre, c.nombres AS c_nombres,
        c.apellido_paterno AS c_apellido, c.email, c.whatsapp
      FROM pagos p JOIN reservas r ON r.id = p.reserva_id LEFT JOIN clientes c ON c.id = r.cliente_id WHERE p.creado_en >= ?1`).bind(desde).all(),
    db.prepare(`SELECT x.preapproval_id, x.pagador, x.reason,
        (SELECT k.pagador_correo FROM sus_externa_cobros k WHERE k.preapproval_id = x.preapproval_id AND k.pagador_correo IS NOT NULL ORDER BY k.cobrado_en DESC LIMIT 1) AS correo,
        (SELECT k.titular_nombre FROM sus_externa_cobros k WHERE k.preapproval_id = x.preapproval_id AND k.titular_nombre IS NOT NULL ORDER BY k.cobrado_en DESC LIMIT 1) AS titular,
        c.nombre AS c_nombre, c.nombres AS c_nombres, c.apellido_paterno AS c_apellido, c.email AS c_email, c.whatsapp AS c_whatsapp
      FROM sus_externas x LEFT JOIN citas_suscripcion cs ON cs.clave = 'x:' || x.preapproval_id LEFT JOIN clientes c ON c.id = cs.cliente_id`).all(),
    db.prepare('SELECT * FROM rechazos_marcas').all(),
  ]);
  const porId = (filas, k) => new Map(filas.results.map((f) => [String(f[k]), f]));
  return {
    sus: porId(sus, 'id'), susPorPre: porId({ results: sus.results.filter((s) => s.mp_preapproval_id) }, 'mp_preapproval_id'),
    cobroWeb: new Map(cobros.results.map((c) => [String(c.mp_payment_id), c.suscripcion_id])),
    pagoWeb: porId(pagos, 'mp_payment_id'), ext: porId(ext, 'preapproval_id'), marcas: porId(marcas, 'clave'),
  };
}

// De quién es un pago, según la base. `ref` dice de dónde salió el dato.
export function quien(p, m) {
  const id = String(p.id);
  const pre = preDe(p);
  const s = m.sus.get(String(m.cobroWeb.get(id) ?? '')) ?? (pre ? m.susPorPre.get(pre) : null);
  if (s) return { origen: 'Suscripción de la web', ref: `s:${s.id}`, nombre: texto(s.nombre), correo: texto(s.email), whatsapp: texto(s.whatsapp), plan: tituloPlan(s.producto, s.duracion_meses) };
  const w = m.pagoWeb.get(id);
  if (w) return { origen: 'Pago en la web', ref: `r:${w.reserva_id}`, nombre: nombreCliente(w), correo: texto(w.email), whatsapp: texto(w.whatsapp), plan: tituloPlan(w.producto, w.duracion_meses) };
  const x = pre ? m.ext.get(pre) : null;
  if (x) {
    return { origen: 'Plan hecho en Mercado Pago', ref: `x:${pre}`, nombre: nombreCliente(x) ?? texto(x.titular) ?? texto(x.pagador),
      correo: texto(x.c_email) ?? texto(x.correo), whatsapp: texto(x.c_whatsapp), plan: texto(x.reason) };
  }
  // Nada en la base: solo lo que trae el pago (en los rechazados, el titular suele venir vacío). Sin suscripción,
  // los intentos con la misma tarjeta y el mismo concepto se juntan: suelen ser la misma persona reintentando.
  const fin = texto(p.card?.last_four_digits);
  const suelto = fin ? `t:${fin}:${texto(p.description) ?? ''}` : `p:${id}`;
  return { origen: pre ? 'Plan hecho en Mercado Pago' : 'Sin registro en la web', ref: pre ? `x:${pre}` : suelto,
    nombre: texto(p.card?.cardholder?.name), correo: null, whatsapp: null, plan: texto(p.description) };
}
const claveDe = (q) => (q.correo ? `c:${q.correo.toLowerCase()}` : q.ref);
const sinDatos = (q) => !q.correo && /^[tp]:/.test(q.ref);
const tarjetaDe = (p) => `${texto(p.card?.last_four_digits) ?? ''}:${texto(p.description) ?? ''}`;

// Los rechazos casi nunca traen nombre ni correo, pero otro pago de la misma cuenta de Mercado Pago (aprobado o
// devuelto, como la validación de tarjeta) sí. Caso del 19-nov-2026: 3 rechazos sin datos de alguien con nombre conocido.
function cuentasConocidas(pagos, m) {
  const cuentas = new Map();
  for (const p of pagos) {
    const id = texto(p.payer?.id);
    if (!id) continue;
    const q = quien(p, m);
    const dato = sinDatos(q) ? { nombre: texto(p.card?.cardholder?.name), correo: texto(p.payer?.email) } : { nombre: q.nombre, correo: q.correo };
    const antes = cuentas.get(id);
    if ((dato.nombre || dato.correo) && !(antes?.correo && !dato.correo)) cuentas.set(id, { ...antes, ...Object.fromEntries(Object.entries(dato).filter(([, v]) => v)) });
  }
  return cuentas;
}
function identidad(p, m, cuentas) {
  const q = quien(p, m);
  if (!sinDatos(q)) return q;
  const x = cuentas.get(texto(p.payer?.id) ?? '') ?? (texto(p.payer?.email) ? { correo: texto(p.payer.email) } : null);
  return x ? { ...q, nombre: q.nombre ?? x.nombre ?? null, correo: x.correo ?? null, origen: 'Sin registro en la web: datos de otro pago de su cuenta de Mercado Pago' } : q;
}

function intento(p) {
  return {
    id: String(p.id), fecha: p.date_created, monto_centimos: Math.round(Number(p.transaction_amount) * 100),
    detalle: p.status_detail ?? null, motivo: motivo(p.status_detail), tarjeta: TARJETAS[p.payment_type_id] ?? null,
    fin: texto(p.card?.last_four_digits), cuota_mensual: p.operation_type === 'recurring_payment', pre: preDe(p),
    validacion: Number(p.transaction_amount) <= VALIDACION_MAX_SOLES,
  };
}

// Próximo reintento de Mercado Pago de una cuota mensual rechazada; null si no hay o no se pudo saber.
// Mercado Pago deja la fecha del último reintento aunque ya pasó: solo vale una fecha futura.
async function proximoReintento(mp, pre, ahora) {
  try {
    const cobros = await mp.buscarCobrosSuscripcion(pre);
    const vivo = cobros.find((c) => ['recycling', 'scheduled'].includes(c?.status) && Date.parse(c?.next_retry_date) > ahora.getTime());
    return vivo?.next_retry_date ?? null;
  } catch (e) {
    console.error('próximo reintento', pre, e);
    return null;
  }
}

export async function armarRechazos({ db, mp, ahora }) {
  const [rechazados, aprobados, devueltos] = await Promise.all(['rejected', 'approved', 'refunded'].map((estado) => mp.buscarPagos({ estado, dias: DIAS })));
  const m = await mapas(db, ahora);
  const cuentas = cuentasConocidas([...aprobados, ...devueltos], m);
  const ids = rechazados.map((p) => ({ p, q: identidad(p, m, cuentas) }));
  // La misma tarjeta y el mismo concepto desde otra cuenta sin datos: se junta con la persona ya identificada.
  const porTarjeta = new Map(ids.filter(({ q }) => q.correo && q.origen.startsWith('Sin registro')).map(({ p, q }) => [tarjetaDe(p), q]));
  const casos = new Map();
  for (const { p, q: q0 } of ids) {
    const q = sinDatos(q0) && porTarjeta.has(tarjetaDe(p)) ? porTarjeta.get(tarjetaDe(p)) : q0;
    const clave = claveDe(q);
    let c = casos.get(clave);
    if (!c) casos.set(clave, (c = { clave, origen: q.origen, nombre: null, correo: q.correo, whatsapp: null, plan: null, intentos: [], antes: new Set() }));
    // Clave que tenía el caso cuando no se sabía de quién era: sus marcas siguen valiendo.
    if (q0.ref !== clave) c.antes.add(q0.ref);
    c.nombre ??= q.nombre;
    c.whatsapp ??= q.whatsapp;
    c.plan ??= q.plan;
    c.intentos.push(intento(p));
  }
  for (const c of casos.values()) {
    c.intentos.sort((a, b) => Date.parse(b.fecha) - Date.parse(a.fecha));
    c.ultimo = c.intentos[0].fecha;
  }
  // Pagó después: un pago aprobado de la misma persona, posterior a su último rechazo.
  for (const p of aprobados) {
    const c = casos.get(claveDe(identidad(p, m, cuentas)));
    if (c && Date.parse(p.date_created) > Date.parse(c.ultimo) && !(Date.parse(c.pago_despues) < Date.parse(p.date_created))) c.pago_despues = p.date_created;
  }
  // Como en «Por agendar»: nuevo hasta que alguien lo ve (Visto, contactado o resuelto). Un rechazo posterior a la
  // última marca lo vuelve a resaltar, y si estaba resuelto a mano, lo reabre.
  const despues = (iso, ultimo) => Boolean(iso) && Date.parse(iso) >= Date.parse(ultimo);
  const lista = [...casos.values()].map((c) => {
    const antes = [...c.antes];
    c = { ...c, antes };
    // Si el caso aún no tiene marcas con su clave, valen las de su clave anterior (se copian al marcar de nuevo).
    const k = m.marcas.get(c.clave) ?? antes.map((a) => m.marcas.get(a)).find(Boolean) ?? {};
    const resuelto = Boolean(c.pago_despues || despues(k.resuelto_en, c.ultimo));
    const visto = [k.visto_en, k.contactado_en, k.resuelto_en].some((iso) => despues(iso, c.ultimo));
    return { ...c, pago_despues: c.pago_despues ?? null, contactado_en: k.contactado_en ?? null, contactado_por: k.contactado_por ?? null,
      resuelto_en: k.resuelto_en ?? null, resuelto_por: k.resuelto_por ?? null, visto_en: k.visto_en ?? null, visto_por: k.visto_por ?? null,
      resuelto, nuevo: !resuelto && !visto, proximo_reintento: null };
  });
  // Solo a las cuotas mensuales sin resolver: Mercado Pago las reintenta solo.
  const porPreguntar = lista.filter((c) => !c.resuelto && c.intentos[0].cuota_mensual && c.intentos[0].pre).slice(0, MAX_REINTENTOS);
  await Promise.all(porPreguntar.map(async (c) => { c.proximo_reintento = await proximoReintento(mp, c.intentos[0].pre, ahora); }));
  return lista.sort((a, b) => (a.resuelto - b.resuelto) || (b.nuevo - a.nuevo) || Date.parse(b.ultimo) - Date.parse(a.ultimo));
}

// Marca o desmarca «visto», «contactado» o «resuelto» en un caso. El correo es el de quien marca.
const COLUMNAS = { visto: ['visto_en', 'visto_por'], contactado: ['contactado_en', 'contactado_por'], resuelto: ['resuelto_en', 'resuelto_por'] };
export async function marcar(db, { clave, que, valor, por, ahora, antes = [] }) {
  const [en, quien_] = COLUMNAS[que];
  const iso = ahora.toISOString();
  // Primera marca con la clave nueva de un caso que antes no tenía dueño: hereda lo que se marcó con la clave vieja.
  for (const vieja of antes) {
    await db.prepare(`INSERT INTO rechazos_marcas (clave, visto_en, visto_por, contactado_en, contactado_por, resuelto_en, resuelto_por, actualizado_en)
      SELECT ?1, visto_en, visto_por, contactado_en, contactado_por, resuelto_en, resuelto_por, ?3 FROM rechazos_marcas WHERE clave = ?2
      ON CONFLICT (clave) DO NOTHING`).bind(clave, vieja, iso).run();
  }
  await db.prepare(
    `INSERT INTO rechazos_marcas (clave, ${en}, ${quien_}, actualizado_en) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT (clave) DO UPDATE SET ${en} = excluded.${en}, ${quien_} = excluded.${quien_}, actualizado_en = excluded.actualizado_en`,
  ).bind(clave, valor ? iso : null, valor ? por : null, iso).run();
}
export const QUE_SE_MARCA = Object.keys(COLUMNAS);
