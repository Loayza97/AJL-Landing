// ─── Correos de «tu plan de 2 días» (25-dic-2026) ────────────────────────────
// Son dos cosas distintas (tablas de la fase 1a, 29-dic-2026):
//   La ENTREGA (número 0) lleva el enlace del plan. Es del pedido: sale una por captura, al completar la calculadora.
//     No la frena la baja: quien se dio de baja y vuelve a pedir su plan recibe solo ese correo.
//     La frenan ser menor de edad, no tener correo y el tope de TOPE_ENLACES por dirección en 24 horas.
//   La SERIE (−1 y 1 a 7) es de la persona: una sola por recurso. El n (1 a 7) sale n días después, a la misma hora,
//     en la tarea de cada 15 minutos. Le escribe a la captura a la que apunta (recurso_secuencias.captura_id).
// Plantillas: plantillas-plan-2-dias.mjs (GENERADO).
//
// Interruptor general, variable CORREOS_RECURSOS:
//   sin definir o cualquier otro valor → APAGADO: no hace nada (así arranca en producción).
//   'simulado' → ensayo: arma cada correo, lo anota como «simulado» y se lo da a deps.simulador; no llama a Resend.
//   'encendido' → envía de verdad por Resend.
// Quien deja la calculadora a medias (25-dic-2026): la serie nace con su correo y la casilla. Si a las
// HORAS_AVISO no terminó, sale el «correo 0 alternativo» (número −1) con un enlace que retoma donde quedó;
// los 1 a 7 siguen igual y sus botones llevan a terminar. Si termina después, recibe su 0 y no se reinicia.
// Frenos de la serie: la baja de los correos de los recursos, de la persona o de una ficha que comparta contacto con ella
// (PERSONA, en leads.mjs); que la captura a la que le escribe sea de un menor; sin correo; y plantilla retenida.
// Comprar NO los detiene.
// Nunca dos veces: la fila de recurso_correos se escribe antes de enviar y es única; además Resend recibe una clave de
// idempotencia. Cada fila anota de qué captura salió y a qué dirección.
import CORREOS from './plantillas-plan-2-dias.mjs';
import { sha256Hex } from '../tokens.mjs';
import { PERSONA, lote } from './leads.mjs';
import { RECURSO_ID, primerNombre } from '../../src/data/plan-dos-dias.js';
import { marcarEnlaces } from '../../src/data/medicion-funnel.js';

// Remitente y respuestas: solo para los correos de los recursos.
export const REMITENTE = 'Equipo AJL Nutrición <equipo@ajlnutricion.com>';
export const RESPONDER_A = 'equipo@ajlnutricion.com';
export const SITIO = 'https://www.ajlnutricion.com';
// Dominio de los enlaces de un correo (26-dic-2026). Si la página que lo generó es una vista previa de Cloudflare
// (<rama>.ajl-landing.pages.dev), los enlaces van a esa misma vista previa: sus páginas y su base son esas. En cualquier
// otro caso, el dominio oficial. No usa PUBLIC_SITE_URL: en las vistas previas vale lo mismo para todas las ramas
// (y la usan los pagos), así que un correo de recurso-prueba-2 enlazaba a reservas-pago y daba 404.
const VISTA_PREVIA = /^[a-z0-9-]+\.ajl-landing\.pages\.dev$/;
export function sitioDeCorreo(request) {
  try { const u = new URL(request?.url); if (u.protocol === 'https:' && VISTA_PREVIA.test(u.hostname)) return u.origin; } catch {}
  return SITIO;
}
// Clave con la que Resend descarta un correo repetido durante 24 h. Producción y las vistas previas usan la misma cuenta de
// Resend y cada base numera desde 1: sin el dominio, el correo de una podía callar el de la otra.
export const claveDeEnvio = (sitio, resto) => `${new URL(sitio).host}-${resto}`;
const DIA_MS = 24 * 60 * 60 * 1000;
// La serie sale a la misma hora para todos (HORA_ENVIO_LIMA). Por pasada (cada 15 min) se mandan como máximo
// ENVIOS_POR_PASADA, con PAUSA_MS entre uno y otro (≈6 por segundo, bajo el límite de 10 de Resend, que comparten
// la web y las reservas). Lo que no cabe sale en la pasada siguiente. Antes, LIMIT 50 sobre todas las series
// abiertas, sin pausa: con más de 50 abiertas, las más nuevas no llegaban a leerse (26-dic-2026).
export const ENVIOS_POR_PASADA = 25;
export const PAUSA_MS = 160;
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
// A qué hora salen los correos 1 a 7, en hora de Lima, desde el día siguiente (el 0 sale al instante).
// 7 = 7:00 a. m. Se cambia aquí.
// null = n días después, a la misma hora en que terminó la calculadora. Lima es UTC−5 todo el año.
export const HORA_ENVIO_LIMA = 7;

export const HORAS_AVISO = 2; // cuánto se espera antes del correo 0 alternativo

export function venceEl(empezoIso, n, hora = HORA_ENVIO_LIMA) {
  const t = Date.parse(empezoIso);
  if (n === -1) return t + HORAS_AVISO * 3600 * 1000;
  if (n === 0) return t;
  if (hora == null) return t + n * DIA_MS;
  const lima = new Date(t - 5 * 60 * 60 * 1000);            // reloj de Lima
  const dia = Date.UTC(lima.getUTCFullYear(), lima.getUTCMonth(), lima.getUTCDate() + n, hora + 5);
  return dia;
}

export function modoCorreos(env = {}) {
  if (env.CORREOS_RECURSOS === 'encendido') return 'real';
  if (env.CORREOS_RECURSOS === 'simulado') return 'simulado';
  return 'apagado';
}

const escaparHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// `de`: 'novedades' para la segunda baja; sin él, la de los recursos.
const consultaBaja = (token, de) => `?t=${encodeURIComponent(token)}${de ? `&de=${de}` : ''}`;
export const enlaceBaja = (token, sitio = SITIO, de = '') => `${sitio}/baja/${consultaBaja(token, de)}`;
// El «darse de baja» de Gmail y otros hace un POST a la dirección de la cabecera: tiene que ser la del servidor. /baja/ es
// una página estática y a un POST responde 405.
export const cabecerasDeBaja = (token, sitio = SITIO, de = '') => ({
  'List-Unsubscribe': `<${sitio}/api/baja${consultaBaja(token, de)}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
});

// Los correos sueltos (no generados) comparten este marco.
const parrafo = (t) => `<p style="margin:0 0 14px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#20294D;">${t}</p>`;
function marco(asunto, url, texto, cuerpoAntes, cuerpoDespues) {
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>${asunto}</title></head>
<body style="margin:0;padding:0;background:#FBF9F4;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FBF9F4;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFFFFF;border:1px solid #E7E0D0;border-radius:16px;"><tr><td style="padding:28px 24px;">
${cuerpoAntes}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 18px;"><tr><td style="background:#20294D;border-radius:999px;"><a href="${escaparHtml(url)}" style="display:inline-block;padding:13px 22px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;color:#FFFFFF;text-decoration:none;">${texto}</a></td></tr></table>
${cuerpoDespues}
</td></tr></table></td></tr></table></body></html>`;
}

export const enlaceRetomar = (token, sitio = SITIO) => `${sitio}/plan-2-dias/?r=${encodeURIComponent(token)}`;

// La misma llave personal, para ver llenos los datos de un pedido con plan.
export const enlaceDatos = (token, sitio = SITIO) => `${sitio}/plan-2-dias/?datos=${encodeURIComponent(token)}`;

// Correo 0 alternativo.
function armarPendiente({ nombre, enlace, bajaToken }, sitio) {
  const primer = primerNombre(nombre) || '';
  const baja = enlaceBaja(bajaToken, sitio);
  const asunto = `${primer ? `${primer}, te` : 'Te'} falta un paso para tu plan`;
  const html = marco(escaparHtml(asunto), enlaceRetomar(enlace, sitio), 'Terminar mi plan',
    parrafo(`Hola${primer ? `, ${escaparHtml(primer)}` : ''}:`)
      + parrafo('Dejaste a medias tu plan de 2 días de comida. Te falta un paso para verlo: un día comiendo en casa y uno en la calle.')
      + parrafo('El botón te lleva a donde te quedaste.'),
    parrafo(`Si no quieres recibir más correos, <a href="${escaparHtml(baja)}" style="color:#20294D;text-decoration:underline;">date de baja aquí</a>.`));
  return { n: -1, asunto, html: marcarEnlaces(html, 'pendiente', sitio), headers: cabecerasDeBaja(bajaToken, sitio) };
}

// Invitación a la clase en los correos 3, 5 y 7 (27-dic-2026): PREPARADA Y APAGADA.
// Para encenderla: CLASE_EN_CORREOS = true (cambio de código). Va como segunda posdata, debajo de la del plan,
// con el mismo estilo, y lleva a «Quiero mi plan» con su enlace (ahí está la lista de espera).
export const CLASE_EN_CORREOS = false;
export const CORREOS_CON_CLASE = [3, 5, 7];
export const POSDATA_CLASE = 'P. D. 2: Estamos preparando una clase en vivo para enseñarte paso a paso a armar tu plan alimenticio, incluso con comidas de la calle, dulces o alcohol.';
export const BOTON_CLASE = 'Quiero que me avisen';
function conClase(html, n, encendida = CLASE_EN_CORREOS) {
  if (!encendida || !CORREOS_CON_CLASE.includes(n)) return html;
  const m = html.match(/<p class="x-texto" style="([^"]*)">P\. D\.:[\s\S]*?<\/p>/);
  if (!m) return html;
  const enlace = `https://www.ajlnutricion.com/quiero-mi-plan/?e={{enlace}}&amp;desde=correo-${n}-clase`;
  const p2 = `<p class="x-texto" style="${m[1]}">${escaparHtml(POSDATA_CLASE)} <a class="x-enlace" href="${enlace}" target="_blank" style="color:#202a4d;font-weight:600;text-decoration:underline;">${BOTON_CLASE}</a></p>`;
  return html.replace(m[0], m[0] + p2);
}

// Arma el correo n con los datos de la persona. El enlace y el token son letras, números, - y _.
// `pendiente`: todavía no terminó la calculadora; `enlace` es entonces el suyo para retomar.
// `regalo`: false quita del 0 la frase «Mañana te llega tu regalo…», para quien no tiene la serie por delante.
const FRASE_REGALO = /<p class="x-texto"[^>]*>Mañana te llega tu regalo:[^<]*<\/p>/;
export function armarCorreo(n, { nombre, enlace, bajaToken, pendiente = false, regalo = true }, sitio = SITIO, { clase = CLASE_EN_CORREOS } = {}) {
  if (n === -1) return armarPendiente({ nombre, enlace, bajaToken }, sitio);
  const c = CORREOS.find((x) => x.n === n);
  if (!c) return null;
  const primer = primerNombre(nombre) || '';
  const baja = enlaceBaja(bajaToken, sitio);
  const llenar = (s, html) => s
    .replaceAll('{{nombre}}', html ? escaparHtml(primer) : primer)
    .replaceAll('https://www.ajlnutricion.com/mis-2-dias/{{enlace}}', pendiente ? enlaceRetomar(enlace, SITIO) : 'https://www.ajlnutricion.com/mis-2-dias/{{enlace}}')
    .replaceAll('¿Todavía no abres tu plan?', pendiente ? 'Aún te falta un paso para tener tu plan.' : '¿Todavía no abres tu plan?')
    .replaceAll('Ver mi plan', pendiente ? 'Terminar mi plan' : 'Ver mi plan')
    .replaceAll('{{enlace}}', encodeURIComponent(enlace))
    .replaceAll('{{baja}}', html ? escaparHtml(baja) : baja)
    .replaceAll('https://www.ajlnutricion.com', sitio);
  return {
    n,
    asunto: llenar(c.asunto, false).replace(/&amp;/g, '&'),
    html: marcarEnlaces(llenar(conClase(regalo ? c.html : c.html.replace(FRASE_REGALO, ''), n, clase), true), String(n), sitio),
    headers: cabecerasDeBaja(bajaToken, sitio),
  };
}

// «Te reenviamos el enlace» (25-dic-2026). Lo pidió la persona: no es parte de la serie.
// `gestion`: el enlace personal de ese pedido, solo al confirmar el aviso «ya pediste tu plan» (29-dic-2026).
export function armarReenvio({ nombre, enlace, gestion = null }, sitio = SITIO) {
  const primer = escaparHtml(primerNombre(nombre) || '');
  const url = `${sitio}/mis-2-dias/${encodeURIComponent(enlace)}`;
  const asunto = 'Tu enlace a tu plan';
  const html = marco(asunto, url, 'Ver mi plan',
    parrafo(`Hola${primer ? `, ${primer}` : ''}:`) + parrafo('Nos pediste el enlace a tu plan. Aquí lo tienes:'),
    (gestion ? parrafo(`También puedes <a href="${escaparHtml(enlaceDatos(gestion, sitio))}" style="color:#20294D;text-decoration:underline;">ver o cambiar los datos que nos diste</a>. Este enlace es personal: no lo compartas.`) : '')
      + parrafo('Si no lo pediste tú, puedes ignorar este correo.'));
  return { asunto, html: marcarEnlaces(html, 'reenvio', sitio) };
}

// Detiene la serie de una ficha.
export async function detener(db, leadId, por, ahora) {
  await db.prepare(
    'UPDATE recurso_secuencias SET detenida_por = ?1, detenida_en = ?2 WHERE lead_id = ?3 AND detenida_por IS NULL',
  ).bind(por, ahora.toISOString(), leadId).run();
}

// ─── La serie: una por persona y recurso ───
// Los frenos van dentro de la instrucción que escribe: dos pedidos a la vez no abren dos series.
const CON_BAJA = 'EXISTS (SELECT 1 FROM leads l WHERE l.baja_recursos_en IS NOT NULL AND l.id IN (SELECT id FROM persona))';

// La abre para una captura con contacto, si la persona no tiene ya una (viva o detenida) ni se dio de baja.
export async function abrirSerie(db, capturaId, iso) {
  const r = await db.prepare(
    `${PERSONA(1)} INSERT INTO recurso_secuencias (lead_id, captura_id, recurso_id, empezo_en, prueba)
     SELECT c.lead_id, c.id, ?2, ?3, c.prueba FROM capturas c
     WHERE c.id = ?1 AND c.lead_id IS NOT NULL AND NOT ${CON_BAJA}
       AND NOT EXISTS (SELECT 1 FROM recurso_secuencias s WHERE s.recurso_id = ?2 AND s.lead_id IN (SELECT id FROM persona))`,
  ).bind(capturaId, RECURSO_ID, iso).run();
  return (r.meta?.changes ?? 0) > 0;
}

// Tras guardar un contacto: si con él la persona resultó tener ya otra serie, la de esta captura sobra. Se quita si no
// envió nada; si ya envió, se detiene.
export async function quitarSerieRepetida(db, capturaId, iso) {
  const otra = `EXISTS (SELECT 1 FROM recurso_secuencias s WHERE s.recurso_id = ?2 AND s.captura_id <> ?1
    AND s.lead_id IN (SELECT id FROM persona))`;
  await lote(db, [
    [`${PERSONA(1)} DELETE FROM recurso_secuencias WHERE captura_id = ?1 AND recurso_id = ?2 AND ${otra}
       AND NOT EXISTS (SELECT 1 FROM recurso_correos k WHERE k.lead_id = recurso_secuencias.lead_id AND k.recurso_id = ?2 AND k.numero <> 0)`,
    [capturaId, RECURSO_ID]],
    [`${PERSONA(1)} UPDATE recurso_secuencias SET detenida_por = 'repetida', detenida_en = ?3
       WHERE captura_id = ?1 AND recurso_id = ?2 AND detenida_por IS NULL AND ${otra}`, [capturaId, RECURSO_ID, iso]],
  ]);
}

// La captura terminó su plan: si la serie de la persona apuntaba a otra que quedó a medias, pasa a esta con lo ya enviado.
export async function pasarSerie(db, capturaId) {
  const nueva = '(SELECT lead_id FROM capturas WHERE id = ?1)';
  const aMedias = `(SELECT s.id FROM recurso_secuencias s
    WHERE s.recurso_id = ?2 AND s.captura_id <> ?1 AND s.lead_id IN (SELECT id FROM persona)
      AND NOT EXISTS (SELECT 1 FROM recurso_plan_dos_dias r WHERE r.captura_id = s.captura_id)
      AND (s.lead_id = ${nueva} OR NOT EXISTS (SELECT 1 FROM recurso_secuencias o WHERE o.lead_id = ${nueva} AND o.recurso_id = ?2))
    ORDER BY s.id LIMIT 1)`;
  await lote(db, [
    // Primero sus correos, mientras la serie todavía dice de qué ficha eran. Cada uno conserva su captura y su dirección.
    [`${PERSONA(1)} UPDATE recurso_correos SET lead_id = ${nueva}
       WHERE numero <> 0 AND recurso_id = ?2 AND lead_id <> ${nueva}
         AND lead_id = (SELECT s.lead_id FROM recurso_secuencias s WHERE s.id = ${aMedias})`, [capturaId, RECURSO_ID]],
    [`${PERSONA(1)} UPDATE recurso_secuencias SET captura_id = ?1, lead_id = ${nueva} WHERE id = ${aMedias}`, [capturaId, RECURSO_ID]],
  ]);
}

// ─── La entrega ───
// A una misma dirección no le salen más de TOPE_ENLACES correos con enlace en 24 h, sea una entrega o un reenvío. Sin
// este tope, cualquiera podría llenarle el buzón a otra persona pidiendo planes con su correo.
export const TOPE_ENLACES = 3;
// SQL: cuántos salieron ya. Recibe los parámetros: id del contacto, huella del correo, desde cuándo y modo.
export const enlacesEnviados = (contacto, huella, desde, modo) => `(
  (SELECT COUNT(*) FROM recurso_correos k WHERE k.identificador_id = ${contacto} AND k.numero = 0 AND k.modo = ${modo} AND k.creado_en > ${desde})
  + (SELECT COUNT(*) FROM recurso_reenvios v WHERE v.huella = ${huella} AND v.tipo = 'reenvio' AND v.enviado = 1 AND v.creado_en > ${desde}))`;

// La tarea reintenta las entregas que no salieron (Resend falló, los correos estaban apagados o la frenó el tope), con dos
// límites: solo el pedido más reciente de cada dirección y solo si es de los últimos DIAS_ENTREGA días.
export const DIAS_ENTREGA = 30;
// SQL: ¿el plan `r` de la captura `c` espera su entrega? ?2 es el modo y ?3, desde cuándo se reintenta.
const SIN_ENTREGA = (iguales) => `r.creado_en > ?3
  AND NOT EXISTS (SELECT 1 FROM recurso_correos k WHERE k.captura_id = c.id AND k.numero = 0 AND k.modo = ?2)
  AND NOT EXISTS (SELECT 1 FROM capturas o JOIN recurso_plan_dos_dias r2 ON r2.captura_id = o.id
    WHERE ${iguales} AND COALESCE(o.menor, 0) = 0 AND r2.id > r.id)`;
const SQL_ENTREGAS = (sola) => `
  SELECT c.id AS captura_id, c.nombre, c.correo_id, i.valor AS email, l.baja_token, r.enlace
  FROM recurso_plan_dos_dias r JOIN capturas c ON c.id = r.captura_id
    JOIN lead_identificadores i ON i.id = c.correo_id JOIN leads l ON l.id = c.lead_id
  WHERE c.recurso_id = ?1 AND COALESCE(c.menor, 0) = 0
    AND ${SIN_ENTREGA(sola ? 'o.id = c.id' : 'o.correo_id = c.correo_id')} ${sola ? 'AND c.id = ?4' : ''} ORDER BY r.id`;

// Las series vivas con lo necesario para decidir: el correo, el nombre y el enlace son los de su captura.
const SQL_SERIES = (sola) => `
  SELECT s.id AS serie_id, s.empezo_en, c.id AS captura_id, c.nombre, c.menor, c.enlace_gestion, c.correo_id, i.valor AS email, l.baja_token,
         (SELECT r.enlace FROM recurso_plan_dos_dias r WHERE r.captura_id = c.id ORDER BY r.id DESC LIMIT 1) AS enlace,
         EXISTS (SELECT 1 FROM recurso_plan_dos_dias r WHERE r.captura_id = c.id AND ${SIN_ENTREGA('o.correo_id = c.correo_id')}) AS espera_entrega,
         (SELECT group_concat(k.numero) FROM recurso_correos k
            WHERE k.lead_id = s.lead_id AND k.recurso_id = s.recurso_id AND k.numero <> 0 AND k.modo = ?2 AND k.estado = 'enviado') AS salieron
  FROM recurso_secuencias s JOIN capturas c ON c.id = s.captura_id JOIN leads l ON l.id = s.lead_id
    LEFT JOIN lead_identificadores i ON i.id = c.correo_id
  WHERE s.recurso_id = ?1 AND s.detenida_por IS NULL AND (?2 <> 'real' OR s.siguiente <= 7) ${sola ? 'AND c.id = ?4' : ''} ORDER BY s.empezo_en`;

// Qué número le toca. A medias, el −1 (si aún no es hora del 1) y luego del 1 al 7; terminado, del 1 al 7.
function loQueToca(p, ahora) {
  const salieron = String(p.salieron ?? '').split(',').filter(Boolean).map(Number);
  const siguiente = Math.max(0, ...salieron) + 1;
  if (!p.enlace && siguiente === 1 && !salieron.includes(-1) && ahora.getTime() < venceEl(p.empezo_en, 1)) return -1;
  return siguiente;
}

// ¿La misma persona ya terminó en otra captura, o ahí resultó menor? Entonces no se le dice que le falta un paso.
async function terminoEnOtraCaptura(db, capturaId) {
  return Boolean(await db.prepare(
    `${PERSONA(1)} SELECT 1 AS x FROM capturas o WHERE o.id <> ?1 AND o.lead_id IN (SELECT id FROM persona)
       AND (o.menor = 1 OR EXISTS (SELECT 1 FROM recurso_plan_dos_dias r WHERE r.captura_id = o.id)) LIMIT 1`,
  ).bind(capturaId).first());
}

// ¿A esta dirección le falta recibir el ejemplo 1? Solo entonces la entrega puede prometer «el primero de 7 ejemplos»: hay
// una serie viva que le escribe a ella, sin baja y de alguien adulto, y todavía no es hora de su primer correo.
async function esperaElRegalo(db, e, modo, ahora) {
  const s = await db.prepare(
    `${PERSONA(1)} SELECT s.empezo_en FROM recurso_secuencias s JOIN capturas k ON k.id = s.captura_id
     WHERE s.recurso_id = ?2 AND s.detenida_por IS NULL AND k.correo_id = ?3 AND COALESCE(k.menor, 0) = 0 AND NOT ${CON_BAJA}
       AND NOT EXISTS (SELECT 1 FROM recurso_correos x WHERE x.lead_id = s.lead_id AND x.recurso_id = ?2 AND x.numero > 0 AND x.modo = ?4)
     ORDER BY s.empezo_en DESC LIMIT 1`,
  ).bind(e.captura_id, RECURSO_ID, e.correo_id, modo).first();
  return Boolean(s) && ahora.getTime() < venceEl(s.empezo_en, 1);
}

const retenido = (n) => Boolean(CORREOS.find((x) => x.n === n)?.retenido);

// Envía lo que ya toca: primero las entregas que faltan y después las series, de a un correo por serie y por pasada.
// Con `capturaId`, solo lo de esa captura (así sale la entrega al terminar la calculadora).
export async function procesarCorreos(db, env, deps, { capturaId = null } = {}) {
  const modo = modoCorreos(env);
  const res = { modo, enviados: 0, simulados: 0, detenidos: 0, esperando: 0, retenidos: 0, fallos: 0 };
  if (modo === 'apagado') return res;
  const ahora = deps.ahora();
  const iso = ahora.toISOString();
  const sitio = deps.sitio || SITIO;
  const pausa = deps.pausaMs ?? PAUSA_MS;
  const espera = deps.dormir || dormir;
  let intentos = 0;
  const datos = [RECURSO_ID, modo, new Date(ahora.getTime() - DIAS_ENTREGA * DIA_MS).toISOString(), ...(capturaId ? [capturaId] : [])];
  // Las dos listas se leen antes de enviar: quien recibe su entrega en esta pasada no recibe además un correo de la serie.
  const entregas = (await db.prepare(SQL_ENTREGAS(capturaId)).bind(...datos).all()).results || [];
  const series = (await db.prepare(SQL_SERIES(capturaId)).bind(...datos).all()).results || [];

  // Envía un correo cuya fila ya se reservó. Devuelve si salió; si falló, libera la fila para reintentar.
  const mandar = async (filaId, para, correo, clave) => {
    let ok = true;
    if (modo === 'real') {
      if (intentos++ && pausa) await espera(pausa);
      const r = await deps.sendEmail({ detalle: true,
        from: REMITENTE, replyTo: RESPONDER_A, to: para, subject: correo.asunto, html: correo.html, headers: correo.headers,
        idempotencyKey: clave,
      });
      ok = r === true || r?.ok === true;
      // Ritmo (tras sus reintentos) o cupo agotado: los demás también fallarían. Se para y se sigue en la próxima pasada.
      if (!ok && (r?.tipo === 'ritmo' || r?.tipo === 'cupo')) res.frenado = true;
    } else {
      deps.simulador?.({ para, de: REMITENTE, ...correo });
    }
    if (ok) {
      await db.prepare("UPDATE recurso_correos SET estado = 'enviado', enviado_en = ?1 WHERE id = ?2").bind(iso, filaId).run();
      res[modo === 'real' ? 'enviados' : 'simulados']++;
    } else {
      // Resend descarta el duplicado por la clave si el primero sí había salido.
      await db.prepare("DELETE FROM recurso_correos WHERE id = ?1 AND estado = 'enviando'").bind(filaId).run();
      res.fallos++;
    }
    return ok;
  };

  for (const e of entregas) {
    if (intentos >= ENVIOS_POR_PASADA) { res.pendientes = (res.pendientes || 0) + 1; continue; }
    if (retenido(0)) { res.retenidos++; continue; }
    const correo = armarCorreo(0, { nombre: e.nombre, enlace: e.enlace, bajaToken: e.baja_token,
      regalo: await esperaElRegalo(db, e, modo, ahora) }, sitio);
    // Reserva el envío. No hay fila si otra pasada lo tomó, si la captura resultó de un menor o si llegó al tope.
    const fila = await db.prepare(
      `INSERT INTO recurso_correos (lead_id, captura_id, identificador_id, recurso_id, numero, modo, estado, asunto, creado_en)
       SELECT c.lead_id, c.id, c.correo_id, c.recurso_id, 0, ?3, 'enviando', ?4, ?5 FROM capturas c
       WHERE c.id = ?1 AND c.correo_id = ?2 AND COALESCE(c.menor, 0) = 0 AND ${enlacesEnviados('?2', '?6', '?7', '?3')} < ?8
       ON CONFLICT DO NOTHING RETURNING id`,
    ).bind(e.captura_id, e.correo_id, modo, correo.asunto, iso, await sha256Hex(e.email),
      new Date(ahora.getTime() - DIA_MS).toISOString(), TOPE_ENLACES).first();
    if (!fila) { res.esperando++; continue; }
    await mandar(fila.id, e.email, correo, claveDeEnvio(sitio, `${RECURSO_ID}-pedido-${e.captura_id}-0`));
    if (res.frenado) return res;
  }

  for (const p of series) {
    const toca = loQueToca(p, ahora);
    if (toca > 7) continue;
    // Primero lo barato: si todavía no le toca, no se consulta nada más. Antes que la serie va el enlace de su plan.
    if (p.espera_entrega || ahora.getTime() < venceEl(p.empezo_en, toca)) { res.esperando++; continue; }
    if (intentos >= ENVIOS_POR_PASADA) { res.pendientes = (res.pendientes || 0) + 1; continue; }
    // Frenos, en orden. Ninguno se deshace solo.
    const baja = await db.prepare(
      `${PERSONA(1)} UPDATE recurso_secuencias SET detenida_por = 'baja', detenida_en = ?3 WHERE id = ?2 AND detenida_por IS NULL AND ${CON_BAJA}`,
    ).bind(p.captura_id, p.serie_id, iso).run();
    if (baja.meta?.changes) { res.detenidos++; continue; }
    if (p.menor === 1 || !p.email || (!p.enlace && !p.enlace_gestion)) { res.detenidos++; continue; }
    // Plantilla retenida (un botón sin destino): espera, no sale.
    if (retenido(toca)) { res.retenidos++; continue; }
    if (!p.enlace && (await terminoEnOtraCaptura(db, p.captura_id))) { res.detenidos++; continue; }

    const correo = armarCorreo(toca, { nombre: p.nombre, enlace: p.enlace || p.enlace_gestion, pendiente: !p.enlace, bajaToken: p.baja_token }, sitio);
    // Reserva el envío, con los frenos otra vez dentro de la instrucción: algo pudo cambiar desde que se leyó la lista.
    const fila = await db.prepare(
      `${PERSONA(1)} INSERT INTO recurso_correos (lead_id, captura_id, identificador_id, recurso_id, numero, modo, estado, asunto, creado_en)
       SELECT s.lead_id, c.id, c.correo_id, s.recurso_id, ?4, ?5, 'enviando', ?6, ?7
       FROM recurso_secuencias s JOIN capturas c ON c.id = s.captura_id
       WHERE s.id = ?2 AND s.detenida_por IS NULL AND c.id = ?1 AND c.correo_id = ?3 AND COALESCE(c.menor, 0) = 0 AND NOT ${CON_BAJA}
       ON CONFLICT DO NOTHING RETURNING id`,
    ).bind(p.captura_id, p.serie_id, p.correo_id, toca, modo, correo.asunto, iso).first();
    if (!fila) continue;
    const ok = await mandar(fila.id, p.email, correo, claveDeEnvio(sitio, `${RECURSO_ID}-serie-${p.serie_id}-${toca}`));
    if (ok && modo === 'real') await db.prepare('UPDATE recurso_secuencias SET siguiente = ?1 WHERE id = ?2').bind(Math.max(0, toca + 1), p.serie_id).run();
    if (res.frenado) return res;
  }
  return res;
}
