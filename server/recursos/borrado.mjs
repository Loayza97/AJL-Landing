// ─── Borrado de los recursos gratis (25-dic-2026) ───────────────────────────
// Plazos previstos para «tu plan de 2 días» (hoy bloqueados):
//   - Si empezó a dejar sus datos y no terminó (captura «parcial»): se borra todo a los 30 días de su
//     último paso.
//   - Si terminó: 12 meses después de su último pedido se borran nombre, correo, WhatsApp, fecha de
//     nacimiento, peso y talla. Queda solo la cuenta de cuántas personas llegaron desde cada video
//     (la fila de `capturas` sin datos de la persona, con su origen y fecha).
//   - Precalificación: la de quien se borra sigue su suerte; la que no está ligada a nadie se borra a
//     los 30 días si no terminó y a los 12 meses si terminó.
// Menores (apagado): borrar nombre, correo y WhatsApp al detectar la edad.
//
// BLOQUEADO (27-dic-2026). Ningún borrado automático
// corre, aunque alguien defina BORRADO_RECURSOS o BORRAR_MENORES al publicar: el código ya no los lee y la tarea
// diaria solo CUENTA lo que borraría (ensayo). Para volver a permitirlo hace falta un cambio de código:
// BORRADO_PERMITIDO = true. Borrar los datos de quien lo pide (su derecho) no está bloqueado: es borrarLead, aquí
// abajo. Ninguna página ni tarea la llama; se hace a mano con docs/legal/plantilla-respuesta-arco.md, «Tu plan de 2 días»,
// que lleva las mismas instrucciones (una prueba compara las dos).
// Antes (25-dic-2026), con BORRADO_PERMITIDO = true:
//   BORRADO_RECURSOS = 'encendido'  → borra lo de 30 días y 12 meses.
//   BORRAR_MENORES   = 'encendido'  → borra el contacto de los menores (aquí y al momento, en la calculadora).
import { sha256Hex } from '../tokens.mjs';
import { lote, CONTACTO_SIN_USO, FICHA_VACIA } from './leads.mjs';

const DIA_MS = 24 * 60 * 60 * 1000;
export const DIAS_SIN_TERMINAR = 30;
export const MESES_TERMINADO = 12;

export const BORRADO_PERMITIDO = false;
export const borradoEncendido = (env = {}) => BORRADO_PERMITIDO && env.BORRADO_RECURSOS === 'encendido';
export const menoresEncendido = (env = {}) => BORRADO_PERMITIDO && env.BORRAR_MENORES === 'encendido';

function hace12Meses(ahora) {
  const d = new Date(ahora);
  d.setUTCMonth(d.getUTCMonth() - MESES_TERMINADO);
  return d.toISOString();
}

// Lo que cuelga de una captura, en el orden en que la base deja borrarlo.
const CUELGA = ['recurso_correos', 'recurso_secuencias', 'videollamadas', 'lead_permisos', 'recurso_plan_dos_dias', 'recurso_precalificacion'];

// ─── A pedido de la persona ───
// Borra todo lo de una ficha en un solo lote. Un contacto suyo que la captura de OTRA ficha tiene anotado no se puede
// borrar sin romper esa fila: se le vacía el valor y la fila queda. Los eventos de la medición quedan sin dueño.
// Antes hay que quitar sus videollamadas del calendario: devuelve cuáles, las agendadas y las canceladas cuyo evento no se
// pudo borrar (calendario_pendiente). Después del borrado ya no hay cómo saber qué evento era. Si el equipo unió varias
// fichas (fusionado_en), se llama una vez por cada una.
// Si la persona corrigió un correo mal escrito al que ya le había salido un correo, la dirección equivocada pudo quedar en
// otra ficha, con su nombre y sin ninguna captura (leads.mjs, regla 5). Nadie la encontraría buscando el correo bueno: se
// borra con esta. No se toca si a esa ficha también le escribió la captura de otra persona.
const SUELTAS = `SELECT f.id FROM leads f WHERE f.id <> ?1 AND NOT EXISTS (SELECT 1 FROM capturas WHERE lead_id = f.id)
  AND EXISTS (SELECT 1 FROM recurso_correos k JOIN lead_identificadores i ON i.id = k.identificador_id
    WHERE i.lead_id = f.id AND k.captura_id IN (SELECT id FROM capturas WHERE lead_id = ?1))
  AND NOT EXISTS (SELECT 1 FROM recurso_correos k JOIN lead_identificadores i ON i.id = k.identificador_id
    WHERE i.lead_id = f.id AND k.captura_id NOT IN (SELECT id FROM capturas WHERE lead_id = ?1))
  ORDER BY f.id`;

export async function borrarLead(db, leadId, ahora) {
  // Lecturas previas: qué cancelar en el calendario, qué fichas sueltas van con esta y la huella de sus correos.
  const agendadas = (await db.prepare(
    `SELECT id, evento_id FROM videollamadas WHERE (estado = 'agendada' OR calendario_pendiente = 1)
       AND (lead_id = ?1 OR captura_id IN (SELECT id FROM capturas WHERE lead_id = ?1))`,
  ).bind(leadId).all()).results || [];
  const sueltas = ((await db.prepare(SUELTAS).bind(leadId).all()).results || []).map((f) => f.id);
  const suya = await sentenciasDeBorrado(db, leadId, ahora);
  const otras = [];
  for (const id of sueltas) otras.push(...await sentenciasDeBorrado(db, id, ahora));
  const hechas = await lote(db, [...suya, ...otras]);
  const [vaciados, , conservada, borrada] = hechas.slice(suya.length - 4, suya.length);
  return { existia: conservada + borrada > 0, porCancelar: agendadas, vaciados, conservada: conservada > 0 };
}

async function sentenciasDeBorrado(db, leadId, ahora) {
  const v = [leadId, ahora.toISOString()];
  const suyas = '(SELECT id FROM capturas WHERE lead_id = ?1)';
  const correos = (await db.prepare("SELECT valor FROM lead_identificadores WHERE lead_id = ?1 AND tipo = 'correo'").bind(leadId).all()).results || [];
  const huellas = await Promise.all(correos.map((c) => sha256Hex(c.valor)));
  const queda = '(EXISTS (SELECT 1 FROM lead_identificadores WHERE lead_id = ?1) OR EXISTS (SELECT 1 FROM leads h WHERE h.fusionado_en = ?1))';
  return [
    // Las tres primeras tablas llevan además la ficha; los correos, también la dirección a la que salieron.
    [`DELETE FROM recurso_correos WHERE lead_id = ?1 OR captura_id IN ${suyas} OR identificador_id IN (SELECT id FROM lead_identificadores WHERE lead_id = ?1)`, v],
    [`DELETE FROM recurso_secuencias WHERE lead_id = ?1 OR captura_id IN ${suyas}`, v],
    [`DELETE FROM videollamadas WHERE lead_id = ?1 OR captura_id IN ${suyas}`, v],
    ...CUELGA.slice(3).map((t) => [`DELETE FROM ${t} WHERE captura_id IN ${suyas}`, v]),
    ['DELETE FROM capturas WHERE lead_id = ?1', v],
    ...huellas.map((h) => ['DELETE FROM recurso_reenvios WHERE huella = ?1', [h]]),
    [`UPDATE lead_identificadores SET valor = 'borrado-' || id
       WHERE lead_id = ?1 AND EXISTS (SELECT 1 FROM capturas c WHERE c.correo_id = lead_identificadores.id OR c.whatsapp_id = lead_identificadores.id)`, v],
    ["DELETE FROM lead_identificadores WHERE lead_id = ?1 AND valor NOT LIKE 'borrado-%'", v],
    // La ficha se borra; si todavía sostiene un contacto vaciado o una ficha unida a ella, queda vacía.
    [`UPDATE leads SET nombre = NULL, baja_token = NULL, anonimizado_en = ?2, actualizado_en = ?2 WHERE id = ?1 AND ${queda}`, v],
    [`DELETE FROM leads WHERE id = ?1 AND NOT ${queda}`, v],
  ];
}

// ─── Automático (bloqueado) ───
// Los contactos que una captura deja de usar se borran si nadie más los usa.
const soltarContactos = (c) => [c.correo_id, c.whatsapp_id].filter(Boolean)
  .map((id) => [`DELETE FROM lead_identificadores WHERE id = ?1 AND ${CONTACTO_SIN_USO()}`, [id]]);
const leerCaptura = (db, id) => db.prepare('SELECT id, lead_id, correo_id, whatsapp_id FROM capturas WHERE id = ?1').bind(id).first();

// Borra una captura entera, y su ficha si quedó vacía.
async function borrarCaptura(db, id) {
  const c = await leerCaptura(db, id);
  if (!c) return;
  await lote(db, [
    ...CUELGA.map((t) => [`DELETE FROM ${t} WHERE captura_id = ?1`, [id]]),
    ['DELETE FROM capturas WHERE id = ?1', [id]],
    ...soltarContactos(c),
    [`DELETE FROM leads WHERE id = ?1 AND ${FICHA_VACIA}`, [c.lead_id]],
  ]);
}

// Quita de una captura los datos de la persona: nombre, contacto, fecha, medidas y permisos. Queda la fila con su origen
// y su fecha. Si su ficha ya no tiene ningún contacto, también pierde el nombre y el token de baja.
async function anonimizar(db, id, iso) {
  const c = await leerCaptura(db, id);
  if (!c) return;
  await lote(db, [
    ...['recurso_correos', 'recurso_secuencias', 'lead_permisos', 'recurso_plan_dos_dias'].map((t) => [`DELETE FROM ${t} WHERE captura_id = ?1`, [id]]),
    [`UPDATE capturas SET nombre = NULL, correo_id = NULL, whatsapp_id = NULL, nacimiento = NULL, edad = NULL, enlace_gestion = NULL,
        manychat_id = NULL, visita = NULL, actualizado_en = ?2 WHERE id = ?1`, [id, iso]],
    ...soltarContactos(c),
    [`UPDATE leads SET nombre = NULL, baja_token = NULL, anonimizado_en = ?2, actualizado_en = ?2
       WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM lead_identificadores WHERE lead_id = leads.id)`, [c.lead_id, iso]],
  ]);
}

export async function borrarRecursos(db, env, ahora) {
  const iso = ahora.toISOString();
  const limite30 = new Date(ahora.getTime() - DIAS_SIN_TERMINAR * DIA_MS).toISOString();
  const limite12m = hace12Meses(ahora);
  const hacer = borradoEncendido(env);
  const res = { borrado: hacer ? 'encendido' : 'ensayo', menores: menoresEncendido(env) ? 'encendido' : 'ensayo',
    sinTerminar: 0, terminadas: 0, precalSueltas: 0, menoresBorrados: 0 };
  const ids = async (sql, ...p) => ((await db.prepare(sql).bind(...p).all()).results || []).map((r) => r.id);

  // 1. Sin terminar, 30 días sin moverse: se borra la captura entera.
  const parciales = await ids("SELECT id FROM capturas WHERE estado = 'parcial' AND actualizado_en < ?1", limite30);
  res.sinTerminar = parciales.length;
  if (hacer) for (const id of parciales) await borrarCaptura(db, id);

  // 2. Terminadas, 12 meses desde el último pedido de su ficha: fuera los datos de la persona. Las medidas viven en
  //    recurso_plan_dos_dias (columnas obligatorias), así que esa fila se borra entera; su origen sigue en `capturas`.
  //    Su página /mis-2-dias/ deja de abrir.
  const terminadas = await ids(
    `SELECT c.id FROM capturas c WHERE c.estado = 'completa' AND c.nombre IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM capturas o LEFT JOIN recurso_plan_dos_dias r ON r.captura_id = o.id
         WHERE o.lead_id = c.lead_id AND MAX(o.actualizado_en, COALESCE(r.creado_en, '')) >= ?1)`, limite12m);
  res.terminadas = terminadas.length;
  if (hacer) for (const id of terminadas) await anonimizar(db, id, iso);

  // 3. Precalificaciones sin captura: 30 días si no terminó, 12 meses si terminó.
  const SUELTAS = `FROM recurso_precalificacion WHERE captura_id IS NULL
       AND ((termino_en IS NULL AND actualizado_en < ?1) OR actualizado_en < ?2)`;
  res.precalSueltas = (await db.prepare(`SELECT COUNT(*) AS n ${SUELTAS}`).bind(limite30, limite12m).first())?.n || 0;
  if (hacer && res.precalSueltas) await db.prepare(`DELETE ${SUELTAS}`).bind(limite30, limite12m).run();

  // 3b. Intentos de reenvío del enlace (solo una huella del correo): a los 30 días.
  if (hacer) await db.prepare('DELETE FROM recurso_reenvios WHERE creado_en < ?1').bind(limite30).run();

  // 4. Menores (apagado): sin sus datos apenas se sabe la edad.
  const menores = await ids('SELECT id FROM capturas WHERE menor = 1 AND nombre IS NOT NULL');
  res.menoresBorrados = menores.length;
  if (menoresEncendido(env)) for (const id of menores) await anonimizar(db, id, iso);
  return res;
}

// Al momento, en la calculadora (solo con BORRAR_MENORES encendido).
export async function borrarMenorAlMomento(db, env, capturaId, ahora) {
  if (!menoresEncendido(env)) return false;
  await anonimizar(db, capturaId, ahora.toISOString());
  return true;
}
