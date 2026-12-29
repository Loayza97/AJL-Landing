// ─── Quién es la persona y qué aceptó (fase 1a de las tablas del funnel, 29-dic-2026) ───────────────
// Un solo lugar para reconocer a un lead, guardar sus contactos y sus permisos. Tablas: db/d1/0039.
//
//   lead        la ficha de una persona: su nombre, su token de baja y sus dos bajas.
//   contacto    un correo o un WhatsApp (lead_identificadores). Es de una sola ficha.
//   captura     una pasada: un formulario llenado. Anota qué contactos escribió la persona en ella.
//
// Reglas:
// 1. El contacto se escribe siempre igual, así la base puede impedir repetidos.
// 2. El correo decide la ficha de la pasada. El WhatsApp decide solo si la pasada no tiene correo.
// 3. Un contacto que no decide y ya es de otra ficha queda anotado en la pasada y no une nada.
// 4. Para los frenos (baja, serie, videollamada pendiente, lista de la clase) la misma persona es más que la
//    ficha: son también las que comparten un contacto con ella (PERSONA). Alcanza un salto.
// 5. Si en la misma pasada se cambia el contacto que decide, la pasada sigue al nuevo y se lleva lo suyo.
//    Después, quien llama vuelve a pedir la serie. Lo ya enviado nunca se borra.
// 6. Las pruebas viven aparte: una pasada de prueba solo se reconoce contra contactos de prueba.
// 7. El identificador de ManyChat nunca reconoce a nadie: un enlace reenviado lleva el de otra persona.
// 8. El lead y su primer contacto nacen juntos.
// 9. El equipo puede unir dos fichas (fusionar): una apunta a la otra y nada se mueve.
//
// D1 no deja leer, decidir y escribir en una misma transacción: solo una instrucción suelta o un lote (batch)
// que entra entero o no entra. Por eso lo que cada regla decide va dentro de la propia instrucción que escribe.
import { randomToken } from '../tokens.mjs';
import { limpiarEmail, emailValido, whatsappValido } from '../../src/data/plan-dos-dias.js';

const COLUMNA = { correo: 'correo_id', whatsapp: 'whatsapp_id' };

// El contacto como se guarda: el correo en minúsculas y sin espacios; el WhatsApp con + y su código de país, sin
// espacios. null si no sirve; un número sin código tampoco (quien llama ya lo armó con telefonoCompleto).
export function limpiarContacto(tipo, valor) {
  if (tipo === 'correo') return emailValido(valor) ? limpiarEmail(valor) : null;
  if (tipo !== 'whatsapp') throw new Error('tipo de contacto desconocido');
  const numero = String(valor ?? '').replace(/[^\d+]/g, '');
  return whatsappValido(numero) ? numero : null;
}

// Corre varias instrucciones [sql, valores] en un lote y devuelve cuántas filas cambió cada una. Cada una recibe
// solo los valores que usa: D1 rechaza un bind con valores de más.
export async function lote(db, sentencias) {
  const mayor = (sql) => Math.max(0, ...[...sql.matchAll(/\?(\d+)/g)].map((m) => Number(m[1])));
  const res = await db.batch(sentencias.map(([sql, valores]) => db.prepare(sql).bind(...valores.slice(0, mayor(sql)))));
  return res.map((r) => r.meta?.changes ?? 0);
}

// ─── La misma persona ───
// Va delante de una instrucción y deja dos listas de fichas para usar en ella:
//   familia   la ficha y las que el equipo unió a mano con ella;
//   persona   la familia y toda ficha que comparta con ella un correo o un WhatsApp.
// `n` es el número del parámetro con el que se busca la ficha: el id de una captura, el de un lead o el token de baja.
const RAIZ = {
  captura: (n) => `SELECT COALESCE(l.fusionado_en, l.id) AS raiz FROM capturas c JOIN leads l ON l.id = c.lead_id WHERE c.id = ?${n}`,
  lead: (n) => `SELECT COALESCE(fusionado_en, id) AS raiz FROM leads WHERE id = ?${n}`,
  token: (n) => `SELECT COALESCE(fusionado_en, id) AS raiz FROM leads WHERE baja_token = ?${n}`,
};
export const PERSONA = (n, por = 'captura') => `
  WITH mia AS (${RAIZ[por](n)}),
  familia AS (SELECT l.id FROM leads l JOIN mia ON l.id = mia.raiz OR l.fusionado_en = mia.raiz),
  contactos AS (
    SELECT i.id FROM lead_identificadores i WHERE i.lead_id IN (SELECT id FROM familia)
    UNION SELECT c.correo_id FROM capturas c WHERE c.lead_id IN (SELECT id FROM familia) AND c.correo_id IS NOT NULL
    UNION SELECT c.whatsapp_id FROM capturas c WHERE c.lead_id IN (SELECT id FROM familia) AND c.whatsapp_id IS NOT NULL),
  cerca AS (
    SELECT id FROM familia
    UNION SELECT i.lead_id FROM lead_identificadores i WHERE i.id IN (SELECT id FROM contactos)
    UNION SELECT c.lead_id FROM capturas c WHERE c.lead_id IS NOT NULL
      AND (c.correo_id IN (SELECT id FROM contactos) OR c.whatsapp_id IN (SELECT id FROM contactos))),
  raices AS (SELECT DISTINCT COALESCE(l.fusionado_en, l.id) AS id FROM leads l WHERE l.id IN (SELECT id FROM cerca)),
  persona AS (SELECT l.id FROM leads l WHERE l.id IN (SELECT id FROM raices) OR l.fusionado_en IN (SELECT id FROM raices))`;

export async function personaDe(db, capturaId) {
  const r = await db.prepare(`${PERSONA(1)} SELECT id FROM persona ORDER BY id`).bind(capturaId).all();
  return (r.results || []).map((x) => x.id);
}

// ─── Contactos ───
// Las dos primeras instrucciones de escribirContacto (regla 8). Usan los parámetros de ese lote: ?1 la pasada, ?2 el
// tipo, ?3 el valor, ?4 el token de baja, ?5 la hora. El token se genera antes y sirve de marca para encontrar al
// lead recién nacido. Si llegan dos pedidos a la vez con el mismo contacto, el segundo no crea nada.
function nacerLead(decide) {
  const libre = 'NOT EXISTS (SELECT 1 FROM lead_identificadores i WHERE i.es_prueba = c.prueba AND i.tipo = ?2 AND i.valor = ?3)';
  return [
    // El lead: solo si el contacto decide, no era de nadie, y la pasada no tiene ficha o la comparte con otra pasada.
    `INSERT INTO leads (nombre, baja_token, es_prueba, creado_en, actualizado_en)
     SELECT c.nombre, ?4, c.prueba, ?5, ?5 FROM capturas c
     WHERE c.id = ?1 AND ${decide} AND ${libre}
       AND (c.lead_id IS NULL OR EXISTS (SELECT 1 FROM capturas o WHERE o.lead_id = c.lead_id AND o.id <> c.id))`,
    // El contacto, si no existía: del lead recién nacido o, si no nació ninguno, de la ficha de la pasada.
    `INSERT INTO lead_identificadores (lead_id, tipo, valor, es_prueba, creado_en)
     SELECT COALESCE((SELECT id FROM leads WHERE baja_token = ?4), c.lead_id), ?2, ?3, c.prueba, ?5 FROM capturas c
     WHERE c.id = ?1 AND ${libre}`,
  ];
}

// SQL, para un DELETE o UPDATE de lead_identificadores: ninguna pasada usa ese contacto (o ninguna otra) y no se le
// escribió nunca.
export const CONTACTO_SIN_USO = (otraQue = '') => `NOT EXISTS (SELECT 1 FROM recurso_correos k WHERE k.identificador_id = lead_identificadores.id)
         AND NOT EXISTS (SELECT 1 FROM capturas o WHERE (o.correo_id = lead_identificadores.id OR o.whatsapp_id = lead_identificadores.id)${otraQue})`;
// SQL, para un DELETE de leads: nada cuelga de esa ficha.
export const FICHA_VACIA = `NOT EXISTS (SELECT 1 FROM capturas WHERE lead_id = leads.id)
       AND NOT EXISTS (SELECT 1 FROM lead_identificadores WHERE lead_id = leads.id)
       AND NOT EXISTS (SELECT 1 FROM recurso_secuencias WHERE lead_id = leads.id)
       AND NOT EXISTS (SELECT 1 FROM recurso_correos WHERE lead_id = leads.id)
       AND NOT EXISTS (SELECT 1 FROM videollamadas WHERE lead_id = leads.id)
       AND NOT EXISTS (SELECT 1 FROM leads h WHERE h.fusionado_en = leads.id)`;

// Guarda el correo o el WhatsApp de una pasada (reglas 2, 3, 5 y 8). Devuelve la ficha en la que quedó.
export async function escribirContacto(db, capturaId, tipo, escrito, iso) {
  const valor = limpiarContacto(tipo, escrito);
  if (!valor) throw new Error(`${tipo} no válido`);
  const col = COLUMNA[tipo];
  const otra = tipo === 'correo' ? COLUMNA.whatsapp : COLUMNA.correo;
  // Lectura previa. No decide nada: sirve para salir sin escribir si el contacto es el mismo de antes, y para saber
  // qué contacto y qué ficha limpiar al final. Si algo cambia entre medio, esas dos instrucciones llevan su condición.
  const c = await db.prepare(
    `SELECT c.lead_id, c.${col} AS previo,
       (SELECT i.id FROM lead_identificadores i WHERE i.es_prueba = c.prueba AND i.tipo = ?2 AND i.valor = ?3) AS nuevo
     FROM capturas c WHERE c.id = ?1`,
  ).bind(capturaId, tipo, valor).first();
  if (!c) throw new Error('la captura no existe');
  if (c.nuevo && c.nuevo === c.previo) return c.lead_id;

  const v = [capturaId, tipo, valor, randomToken(18), iso];
  const mia = (x) => `(SELECT ${x} FROM capturas WHERE id = ?1)`;
  const decideC = tipo === 'correo' ? '1' : 'c.correo_id IS NULL'; // dicho sobre la fila `c` de capturas
  const decide = tipo === 'correo' ? '1' : `${mia('correo_id')} IS NULL`;
  const destino = `(SELECT i.lead_id FROM lead_identificadores i WHERE i.es_prueba = ${mia('prueba')} AND i.tipo = ?2 AND i.valor = ?3)`;
  const origen = mia('lead_id');
  const seMuda = `(${decide}) AND ${origen} IS NOT NULL AND ${origen} <> ${destino}`;
  const destinoConSerie = (s) => `EXISTS (SELECT 1 FROM recurso_secuencias o WHERE o.lead_id = ${destino} AND o.recurso_id = ${s}.recurso_id)`;
  await lote(db, [
    ...nacerLead(decideC).map((sql) => [sql, v]),
    // Si la pasada cambia de ficha, se lleva su otro contacto cuando solo ella lo usa y no se le envió nada…
    [`UPDATE lead_identificadores SET lead_id = ${destino}
       WHERE id = ${mia(otra)} AND lead_id = ${origen} AND ${seMuda} AND ${CONTACTO_SIN_USO(' AND o.id <> ?1')}`, v],
    // …y su videollamada.
    [`UPDATE videollamadas SET lead_id = ${destino} WHERE captura_id = ?1 AND ${seMuda}`, v],
    // Su serie: si no envió nada, se quita…
    [`DELETE FROM recurso_secuencias WHERE captura_id = ?1 AND ${seMuda}
       AND NOT EXISTS (SELECT 1 FROM recurso_correos k WHERE k.lead_id = recurso_secuencias.lead_id
         AND k.recurso_id = recurso_secuencias.recurso_id AND k.numero <> 0)`, v],
    // …si ya envió y la ficha de destino tiene la suya, se detiene por repetida…
    [`UPDATE recurso_secuencias SET detenida_por = COALESCE(detenida_por, 'repetida'), detenida_en = COALESCE(detenida_en, ?5)
       WHERE captura_id = ?1 AND ${seMuda} AND ${destinoConSerie('recurso_secuencias')}`, v],
    // …y si no la tiene, va con la pasada: primero sus correos ya enviados, después la serie.
    [`UPDATE recurso_correos SET lead_id = ${destino}
       WHERE numero <> 0 AND lead_id = ${origen} AND ${seMuda}
         AND recurso_id IN (SELECT s.recurso_id FROM recurso_secuencias s WHERE s.captura_id = ?1 AND NOT ${destinoConSerie('s')})`, v],
    [`UPDATE recurso_secuencias SET lead_id = ${destino}
       WHERE captura_id = ?1 AND ${seMuda} AND NOT ${destinoConSerie('recurso_secuencias')}`, v],
    // La pasada queda con su contacto y con su ficha: la del contacto si decide; la que tenía si no.
    [`UPDATE capturas SET lead_id = x.ficha, ${col} = x.id, actualizado_en = ?5
       FROM (SELECT i.id, CASE WHEN ${decideC} THEN i.lead_id ELSE c.lead_id END AS ficha
             FROM capturas c JOIN lead_identificadores i ON i.es_prueba = c.prueba AND i.tipo = ?2 AND i.valor = ?3
             WHERE c.id = ?1) AS x
       WHERE capturas.id = ?1`, v],
    // El contacto reemplazado que ya nadie usa se borra, y la ficha que quedó vacía también.
    [`DELETE FROM lead_identificadores WHERE id = ?1 AND ${CONTACTO_SIN_USO()}`, [c.previo]],
    [`DELETE FROM leads WHERE id = ?1 AND ${FICHA_VACIA}`, [c.lead_id]],
  ]);
  return (await db.prepare('SELECT lead_id FROM capturas WHERE id = ?1').bind(capturaId).first()).lead_id;
}

// El nombre de la ficha es el de su primera pasada completa; después solo lo cambia el equipo. La ficha nace antes, con el
// correo, así que se llama tras guardar el nombre y tras completar: mientras la pasada sea la única de la ficha, el nombre
// corregido reemplaza al mal escrito. Una pasada a medias nunca le cambia el nombre a una ficha que ya tenía otra.
export async function nombrarLead(db, capturaId, iso) {
  await db.prepare(
    `UPDATE leads SET nombre = c.nombre, actualizado_en = ?2 FROM capturas c
     WHERE c.id = ?1 AND leads.id = c.lead_id AND leads.nombre IS NOT c.nombre
       AND NOT EXISTS (SELECT 1 FROM capturas o WHERE o.lead_id = c.lead_id AND o.id <> c.id
         AND (o.estado = 'completa' OR c.estado = 'parcial'))`,
  ).bind(capturaId, iso).run();
}

// La lista de revisión del equipo: pasadas con un contacto que es de otra ficha (regla 3).
export async function contactosDeOtraFicha(db) {
  const r = await db.prepare(
    `SELECT c.id AS captura, c.prueba, c.lead_id AS ficha, i.lead_id AS ficha_del_contacto, i.tipo
     FROM capturas c JOIN lead_identificadores i ON i.id IN (c.correo_id, c.whatsapp_id)
     JOIN leads a ON a.id = c.lead_id JOIN leads b ON b.id = i.lead_id
     WHERE COALESCE(a.fusionado_en, a.id) <> COALESCE(b.fusionado_en, b.id) ORDER BY c.id`,
  ).all();
  return r.results || [];
}

// ─── «Ya pediste tu plan» (28-dic-2026) ───
// El correo guardado, tapado también en el dominio: el aviso lo puede ver alguien que no es la persona, y un dominio de
// trabajo dice dónde trabaja. ro•••@e•••.com
export function taparCorreo(correo) {
  const [u, dominio] = String(correo || '').split('@');
  if (!u || !dominio) return '';
  const punto = dominio.lastIndexOf('.');
  return `${u.slice(0, u.length > 3 ? 2 : 1)}•••@${dominio[0]}•••${punto > 0 ? dominio.slice(punto) : ''}`;
}

// El WhatsApp guardado, tapado: solo sus dos últimas cifras. Un contacto borrado a pedido no se muestra.
export const taparWhatsapp = (numero) => (/^\+\d+$/.test(numero || '') ? `•••${numero.slice(-2)}` : '');

// El pedido más reciente con plan, de una persona adulta y con correo, que anotó el último contacto escrito en esta pasada.
// Se pregunta por el contacto, no por la ficha. Es de uso interno: trae el correo completo y no va a ninguna pantalla.
export async function pedidoAnterior(db, capturaId) {
  return db.prepare(
    `SELECT o.id AS captura_id, o.nombre, o.enlace_gestion, o.correo_id, i.valor AS email, r.enlace
     FROM (SELECT id, recurso_id, prueba, CASE paso WHEN 'email' THEN correo_id ELSE whatsapp_id END AS contacto FROM capturas WHERE id = ?1) c
       JOIN capturas o ON (o.correo_id = c.contacto OR o.whatsapp_id = c.contacto)
         AND o.id <> c.id AND o.recurso_id = c.recurso_id AND o.prueba = c.prueba
       JOIN recurso_plan_dos_dias r ON r.captura_id = o.id
       JOIN lead_identificadores i ON i.id = o.correo_id
     WHERE COALESCE(o.menor, 0) = 0 AND i.valor LIKE '%@%' -- un contacto borrado a pedido ya no es un correo
     ORDER BY r.id DESC LIMIT 1`,
  ).bind(capturaId).first();
}

// El equipo decide que la ficha `repetida` es la misma persona que `buena` (regla 9). Si quedaron dos series vivas del
// mismo recurso, sigue la más antigua. Una ficha de prueba y una real no se unen. Todavía no hay botón que la llame.
export async function fusionar(db, repetida, buena, iso) {
  const raiz = '(SELECT COALESCE(fusionado_en, id) FROM leads WHERE id = ?1)';
  const juntas = `(SELECT id FROM leads WHERE id = ${raiz} OR fusionado_en = ${raiz})`;
  const [unidas] = await lote(db, [
    [`UPDATE leads SET actualizado_en = ?3, fusionado_en = ${raiz}
       WHERE (id = ?2 OR fusionado_en = ?2) AND id <> ${raiz} AND es_prueba = (SELECT es_prueba FROM leads WHERE id = ?1)`, [buena, repetida, iso]],
    [`UPDATE recurso_secuencias SET detenida_por = 'repetida', detenida_en = ?2
       WHERE detenida_por IS NULL AND lead_id IN ${juntas}
         AND EXISTS (SELECT 1 FROM recurso_secuencias o WHERE o.recurso_id = recurso_secuencias.recurso_id
           AND o.detenida_por IS NULL AND o.lead_id IN ${juntas}
           AND (o.empezo_en < recurso_secuencias.empezo_en OR (o.empezo_en = recurso_secuencias.empezo_en AND o.id < recurso_secuencias.id)))`, [buena, iso]],
  ]);
  return unidas > 0;
}

// ─── Permisos: una fila por aviso aceptado ───
// `recurso` solo va con 'aviso_de_clase' (lo cuida la base). El texto es la foto de lo que la persona leyó: un aviso
// sin texto o sin versión no entra. Repetir el mismo aviso vigente no hace nada; volver a aceptar lo retirado, sí.
export async function aceptar(db, capturaId, tipo, { recurso = null, version, texto, iso }) {
  if (!version || !texto) throw new Error('un permiso necesita su texto y su versión');
  const r = await db.prepare(
    `INSERT INTO lead_permisos (captura_id, tipo, recurso_id, version_texto, texto, otorgado_en)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT DO NOTHING`,
  ).bind(capturaId, tipo, recurso, version, texto, iso).run();
  return (r.meta?.changes ?? 0) > 0;
}

// Un permiso es de la ficha (y de las unidas a mano con ella), no de quien solo comparte un contacto. Va tras PERSONA.
export const DE_LA_FICHA = 'captura_id IN (SELECT c.id FROM capturas c WHERE c.lead_id IN (SELECT id FROM familia))';

// Retirar marca todas las filas vigentes de ese tipo en la ficha, no una sola. Devuelve cuántas.
export async function retirar(db, capturaId, tipo, { recurso = null, iso }) {
  const r = await db.prepare(
    `${PERSONA(1)} UPDATE lead_permisos SET revocado_en = ?4
     WHERE revocado_en IS NULL AND tipo = ?2 AND COALESCE(recurso_id, '') = COALESCE(?3, '') AND ${DE_LA_FICHA}`,
  ).bind(capturaId, tipo, recurso, iso).run();
  return r.meta?.changes ?? 0;
}

// La persona vuelve atrás y quita la marca de una casilla opcional: corrige esa pasada, no es una baja. Lo que aceptó en
// otras sigue.
export async function desmarcar(db, capturaId, tipo, iso) {
  await db.prepare('UPDATE lead_permisos SET revocado_en = ?3 WHERE captura_id = ?1 AND tipo = ?2 AND revocado_en IS NULL')
    .bind(capturaId, tipo, iso).run();
}

export async function tienePermiso(db, capturaId, tipo, recurso = null) {
  return Boolean(await db.prepare(
    `${PERSONA(1)} SELECT 1 AS x FROM lead_permisos
     WHERE revocado_en IS NULL AND tipo = ?2 AND COALESCE(recurso_id, '') = COALESCE(?3, '') AND ${DE_LA_FICHA} LIMIT 1`,
  ).bind(capturaId, tipo, recurso).first());
}

// La lista de una clase es un permiso 'aviso_de_clase'. Se cuenta por personas: si alguna ficha de esa persona ya tiene uno
// vigente, no entra otro.
const EN_LA_LISTA = `EXISTS (SELECT 1 FROM lead_permisos p JOIN capturas c ON c.id = p.captura_id
  WHERE p.revocado_en IS NULL AND p.tipo = 'aviso_de_clase' AND p.recurso_id = ?2 AND c.lead_id IN (SELECT id FROM persona))`;
export async function anotarEnLista(db, capturaId, { recurso = 'clase', version, texto, iso }) {
  const r = await db.prepare(
    `${PERSONA(1)} INSERT INTO lead_permisos (captura_id, tipo, recurso_id, version_texto, texto, otorgado_en)
     SELECT ?1, 'aviso_de_clase', ?2, ?3, ?4, ?5 WHERE NOT ${EN_LA_LISTA} ON CONFLICT DO NOTHING`,
  ).bind(capturaId, recurso, version, texto, iso).run();
  return (r.meta?.changes ?? 0) > 0;
}

// ¿Quien escribe estos contactos ya está en la lista? Es para no crearle otra captura; la pantalla no recibe la respuesta.
export async function yaEnLista(db, contactos, { recurso = 'clase', prueba = 0 }) {
  for (const [tipo, escrito] of contactos) {
    const i = await db.prepare('SELECT lead_id FROM lead_identificadores WHERE es_prueba = ?1 AND tipo = ?2 AND valor = ?3')
      .bind(prueba, tipo, limpiarContacto(tipo, escrito)).first();
    if (i && await db.prepare(`${PERSONA(1, 'lead')} SELECT 1 AS x WHERE ${EN_LA_LISTA}`).bind(i.lead_id, recurso).first()) return true;
  }
  return false;
}

// ¿Se le pueden enviar novedades y ofertas? Hace falta un permiso vigente de la ficha, posterior a la última baja de
// novedades de la persona. La baja de los correos de los recursos no cuenta aquí: son dos bajas.
// Hoy la web no envía novedades; quien construya ese envío pregunta con esta función.
export async function novedadesPermitidas(db, capturaId) {
  return Boolean(await db.prepare(
    `${PERSONA(1)} SELECT 1 AS x FROM lead_permisos WHERE revocado_en IS NULL AND tipo = 'novedades' AND ${DE_LA_FICHA}
       AND otorgado_en > COALESCE((SELECT MAX(l.baja_novedades_en) FROM leads l WHERE l.id IN (SELECT id FROM persona)), '') LIMIT 1`,
  ).bind(capturaId).first());
}

// ─── Las dos bajas ───
// Alcance → la columna de la ficha, que es lo que frena los envíos, y el permiso que además se retira.
export const ALCANCES = {
  recursos: ['baja_recursos_en', 'serie_de_correos'],
  novedades: ['baja_novedades_en', 'novedades'],
};

// ¿Esa ficha ya está de baja? null si el token no existe. Un permiso de novedades posterior a la baja la deja sin efecto.
export async function estadoDeBaja(db, token, alcance) {
  const [columna] = ALCANCES[alcance];
  const vuelta = alcance !== 'novedades' ? '0' : `EXISTS (SELECT 1 FROM lead_permisos
    WHERE revocado_en IS NULL AND tipo = 'novedades' AND otorgado_en > l.${columna} AND ${DE_LA_FICHA})`;
  const r = await db.prepare(`${PERSONA(1, 'token')} SELECT l.${columna} IS NOT NULL AND NOT ${vuelta} AS de_baja FROM leads l WHERE l.baja_token = ?1`)
    .bind(token).first();
  return r && { deBaja: Boolean(r.de_baja) };
}

// Marca la baja en la ficha del token, detiene su serie si es la de los recursos y retira el permiso de ese tipo. A las
// fichas que comparten un contacto no las marca: las alcanza al preguntar (PERSONA). La de recursos guarda su primera
// fecha; la de novedades, la última, porque se compara con la fecha de cada permiso.
export async function darDeBaja(db, token, alcance, iso) {
  const [columna, permiso] = ALCANCES[alcance];
  const fecha = alcance === 'novedades' ? '?2' : `COALESCE(${columna}, ?2)`;
  const [marcadas] = await lote(db, [
    [`UPDATE leads SET ${columna} = ${fecha}, actualizado_en = ?2 WHERE baja_token = ?1`, [token, iso]],
    ...(alcance === 'recursos' ? [[`${PERSONA(1, 'token')} UPDATE recurso_secuencias SET detenida_por = 'baja', detenida_en = ?2
       WHERE detenida_por IS NULL AND lead_id IN (SELECT id FROM familia)`, [token, iso]]] : []),
    [`${PERSONA(1, 'token')} UPDATE lead_permisos SET revocado_en = ?2 WHERE revocado_en IS NULL AND tipo = ?3 AND ${DE_LA_FICHA}`, [token, iso, permiso]],
  ]);
  return marcadas > 0;
}
