// ─── Recurso gratis «tu plan de 2 días» · /api/plan-2-dias ───────────────────
// La persona deja nombre, correo, WhatsApp y su mayor reto, de a uno; cada paso se
// guarda al momento con el origen de la pestaña. Después, en la calculadora, deja
// sexo, peso, talla, fecha de nacimiento y cómo es su día; el servidor calcula su
// nivel (la misma fórmula que la página: src/data/plan-dos-dias.js) y le da la
// dirección de su página, /mis-2-dias/<enlace>.
//
// GET  /api/plan-2-dias?v=&o=&oe=         anota la visita anónima (una por pestaña); dice si es prueba.
// GET  /api/plan-2-dias?e=<enlace>        lo que muestra /mis-2-dias/: primer nombre, nivel y los 2 días.
// POST { accion: 'paso', visita, clave?, o, oe, paso, valor, nombre, consentimiento y novedades (con el correo), codigo, trampa }
//        paso 'email' (con el nombre y las casillas) crea la captura y responde su `clave` (la guarda la pestaña);
//        'whatsapp' y 'reto' piden esa clave. Con el reto queda completa.
//        'email' y 'whatsapp' suman { aviso: { correo } } si ese contacto ya pidió su plan: solo su correo, tapado.
// POST { accion: 'confirmarReenvio', clave }  tras ese aviso, manda el plan al correo guardado; responde { enviado }.
// POST { accion: 'calcular', clave, sexo, peso, talla, nacimiento, actividad }
//        menor de 18: { menor: true }, sin dieta ni secuencia de correos.
//        si no: { enlace, nivel }; la serie queda anotada y el correo con el enlace sale si CORREOS_RECURSOS lo permite.
// POST { accion: 'retomar', r }           sigue la captura del enlace personal (capturas.enlace_gestion).
// POST { accion: 'misDatos', r }          con esa misma llave, los datos llenos de un pedido con plan; el correo y el WhatsApp, tapados.
// POST { accion: 'reenviar', email }      le manda a ese correo el enlace de su plan más reciente.
//
// Cada formulario llenado es una captura. A qué persona pertenece y qué aceptó lo decide server/recursos/leads.mjs. Lo que
// una pantalla recibe depende de la llave que presenta (clave o enlace), nunca de a quién reconoce el servidor.
//
// Reglas: nunca se devuelven correo completo ni teléfono; las medidas y la fecha, solo con `misDatos`; el campo trampa lleno responde bien y
// no guarda nada; se usan los topes diarios del rastreo (server/rastreo/topes.mjs).
import { json, readJson } from '../http.mjs';
import { randomToken, sha256Hex } from '../tokens.mjs';
import { manychatValido, origenValido } from '../../src/data/origen.js';
import { telefonoCompleto } from '../../src/data/telefono.js';
import {
  RECURSO_ID, RETOS, AVISO_TEXTO, NOVEDADES_TEXTO, VERSION_PERMISOS,
  limpiarNombre, nombreValido, primerNombre, limpiarEmail, emailValido, whatsappValido,
  calcular, diasDelNivel, VERSION_FORMULA,
} from '../../src/data/plan-dos-dias.js';
import { VERSION_MENU } from '../../src/data/menus-dos-dias.js';
import {
  anotarEvento, diaUtc, esPrueba, horaOrigen, esRobot, huellaSecreta, limpiarTopes, reservarAviso, reservarCupo, visitaValida, TOPE_REGISTROS,
} from '../rastreo/topes.mjs';
import { abrirMc } from '../rastreo/marca-mc.mjs';
import { escribirContacto, nombrarLead, aceptar, desmarcar, pedidoAnterior, taparCorreo, taparWhatsapp } from '../recursos/leads.mjs';
import {
  abrirSerie, quitarSerieRepetida, pasarSerie, procesarCorreos, sitioDeCorreo, modoCorreos, armarReenvio,
  enlacesEnviados, TOPE_ENLACES, REMITENTE, RESPONDER_A, SITIO,
} from '../recursos/correos.mjs';
import { borrarMenorAlMomento } from '../recursos/borrado.mjs';

const bad = (status, error, extra = {}) => json(status, { ok: false, error, ...extra });
const CLAVE_RE = /^[A-Za-z0-9_-]{20,80}$/;
const ENLACE_RE = /^[A-Za-z0-9_-]{16,40}$/;
const PAGINA = '/plan-2-dias/';

// La captura de una llave (`clave` o `enlace_gestion`), con sus contactos y si en ella se aceptó el aviso vigente.
const buscarCaptura = (db, columna, valor) => db.prepare(
  `SELECT c.*, e.valor AS email, w.valor AS whatsapp,
     EXISTS (SELECT 1 FROM lead_permisos p WHERE p.captura_id = c.id AND p.tipo = 'uso_de_datos' AND p.revocado_en IS NULL AND p.version_texto = ?2) AS con_permiso
   FROM capturas c LEFT JOIN lead_identificadores e ON e.id = c.correo_id LEFT JOIN lead_identificadores w ON w.id = c.whatsapp_id
   WHERE c.${columna} = ?1 AND c.recurso_id = ?3`,
).bind(valor, VERSION_PERMISOS, RECURSO_ID).first();

async function capturaDe(db, clave) {
  if (typeof clave !== 'string' || !CLAVE_RE.test(clave)) return null;
  return buscarCaptura(db, 'clave', await sha256Hex(clave));
}

// «Te enviamos tu plan a …» (26-dic-2026): solo si el correo de ESTA captura salió de verdad (modo real),
// no el de otro pedido de la misma persona. Con el correo enmascarado, porque el enlace se puede reenviar y la página no muestra datos de contacto.
export function enmascararCorreo(email) {
  const [u, d] = String(email || '').trim().split('@');
  if (!u || !d) return '';
  return `${u.slice(0, u.length > 3 ? 2 : 1)}•••@${d}`;
}

// Lo que ve la página de la persona. Sin correo completo, sin teléfono, sin medidas.
async function misDias(request, deps, enlace) {
  if (!ENLACE_RE.test(enlace || '')) return bad(404, 'No encontramos tu plan.');
  const db = deps.db;
  const r = await db.prepare(
    `SELECT r.id, r.nivel, r.peso_ajustado, r.origen, r.visto_en, c.nombre,
       (SELECT i.valor FROM recurso_correos k JOIN lead_identificadores i ON i.id = k.identificador_id
          WHERE k.captura_id = c.id AND k.recurso_id = ?2 AND k.numero = 0 AND k.estado = 'enviado' AND k.modo IN ('real', ?3) LIMIT 1) AS entregado_a
     FROM recurso_plan_dos_dias r JOIN capturas c ON c.id = r.captura_id
     WHERE r.enlace = ?1 AND COALESCE(c.menor, 0) = 0`, // si después dijo ser menor, su plan deja de abrir
  ).bind(enlace, RECURSO_ID, deps.demo ? 'simulado' : 'real').first(); // demo local: el simulado cuenta (server/demo/)
  if (!r) return bad(404, 'No encontramos tu plan.');
  if (!esRobot(request)) {
    const ahora = deps.ahora();
    await db.prepare('UPDATE recurso_plan_dos_dias SET vistas = vistas + 1, visto_en = COALESCE(visto_en, ?1) WHERE id = ?2')
      .bind(ahora.toISOString(), r.id).run();
    if (!r.visto_en) {
      await anotarEvento(db, request, ahora, { visita: randomToken(12), evento: 'guia_abierta', origen: r.origen, guia_id: RECURSO_ID, pagina: '/mis-2-dias/' });
    }
  }
  const { casa, calle } = diasDelNivel(r.nivel);
  return json(200, {
    ok: true, nombre: primerNombre(r.nombre), nivel: r.nivel,
    proteinaRef: Math.round(r.peso_ajustado * 1.5), casa, calle,
    correo: r.entregado_a ? enmascararCorreo(r.entregado_a) : null,
  });
}

async function cargar(request, deps) {
  const u = new URL(request.url);
  if (u.searchParams.has('e')) return misDias(request, deps, u.searchParams.get('e'));
  const visita = visitaValida(u.searchParams.get('v'));
  const origen = origenValido(u.searchParams.get('o'));
  // Toda visita cuenta, con o sin etiqueta: así se sabe cuántos llegan y no dejan sus datos.
  if (visita && !esRobot(request)) {
    await anotarEvento(deps.db, request, deps.ahora(), { visita, evento: 'visita', origen, guia_id: RECURSO_ID, pagina: PAGINA, manychat_id: u.searchParams.get('mc') });
  }
  return json(200, { ok: true, prueba: esPrueba(request) });
}

async function paso(request, d, deps, visita, env) {
  const db = deps.db;
  const ahora = deps.ahora();
  const iso = ahora.toISOString();

  // Nombre, correo y casilla llegan juntos en la pantalla del correo (26-dic-2026): antes de marcar la
  // casilla no se envía ni se guarda nada de la persona. El nombre se queda en la pestaña hasta este paso.
  if (d.paso === 'email') {
    const nombre = limpiarNombre(d.nombre);
    if (!nombreValido(nombre)) return bad(400, 'Escribe tu nombre (solo letras).', { volverNombre: true });
    if (!emailValido(d.valor)) return bad(400, 'Escribe un correo válido.');
    if (d.consentimiento !== true) return bad(400, 'Marca la casilla para continuar.');
    let c = await capturaDe(db, d.clave);
    let clave = d.clave;
    const vuelve = Boolean(c);
    if (vuelve) {
      // Si corrige el correo, la llave personal cambia: la que pudo salir al correo equivocado deja de abrir sus datos.
      const llave = c.email === limpiarEmail(d.valor) ? c.enlace_gestion : randomToken(18);
      await db.prepare("UPDATE capturas SET nombre = ?1, paso = 'email', actualizado_en = ?2, enlace_gestion = ?4 WHERE id = ?3").bind(nombre, iso, c.id, llave).run();
    } else {
      if (!(await reservarCupo(db, diaUtc(ahora), 'registros', TOPE_REGISTROS))) return bad(503, 'Sin cupo hoy', { sinCupo: true });
      clave = randomToken(24);
      const origen = origenValido(d.o);
      const contacto = (await abrirMc(d.k, env.HUELLA_SECRETO, ahora.getTime())) || manychatValido(d.mc);
      c = await db.prepare(
        `INSERT INTO capturas (recurso_id, clave, enlace_gestion, estado, paso, nombre, origen, origen_en, visita, manychat_id, prueba, creado_en, actualizado_en)
         VALUES (?1, ?2, ?3, 'parcial', 'email', ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10) RETURNING id`,
      ).bind(RECURSO_ID, await sha256Hex(clave), randomToken(18), nombre, origen, origen ? horaOrigen(d.oe, ahora) : null, visita,
        contacto, esPrueba(request) ? 1 : 0, iso).first();
    }
    // Las dos casillas van juntas aquí (26-dic-2026): la obligatoria y, aparte y sin marcar, las novedades.
    // Una fila por aviso, y antes que el contacto: nunca queda un correo guardado sin el permiso que lo cubre.
    await aceptar(db, c.id, 'uso_de_datos', { version: VERSION_PERMISOS, texto: AVISO_TEXTO, iso });
    if (d.novedades === true) await aceptar(db, c.id, 'novedades', { version: VERSION_PERMISOS, texto: NOVEDADES_TEXTO, iso });
    else if (vuelve) await desmarcar(db, c.id, 'novedades', iso);
    await escribirContacto(db, c.id, 'correo', d.valor, iso);
    if (vuelve) await nombrarLead(db, c.id, iso);
    // La serie nace aquí (25-dic-2026), para que dejar la calculadora a medias no deje a nadie sin correos.
    if (vuelve) await quitarSerieRepetida(db, c.id, iso);
    await abrirSerie(db, c.id, iso);
    return json(200, { ok: true, clave, ...(await avisoYaPidio(request, env, deps, c.id)) });
  }

  const c = await capturaDe(db, d.clave);
  if (!c) return bad(409, 'Empieza de nuevo', { reiniciar: true });

  if (d.paso === 'whatsapp') {
    const numero = telefonoCompleto(typeof d.codigo === 'string' ? d.codigo : 'PE', typeof d.valor === 'string' ? d.valor : '');
    if (!whatsappValido(numero)) return bad(400, 'Escribe tu número de WhatsApp completo.');
    if (!c.email) return bad(409, 'Empieza de nuevo', { reiniciar: true });
    await db.prepare("UPDATE capturas SET paso = 'whatsapp', actualizado_en = ?1 WHERE id = ?2").bind(iso, c.id).run();
    await escribirContacto(db, c.id, 'whatsapp', numero, iso);
    // Con el WhatsApp puede saberse que ya tenía otra serie: la recién abierta sobra. Y si corrigió un número que no era
    // suyo, recupera la que le faltaba.
    await quitarSerieRepetida(db, c.id, iso);
    await abrirSerie(db, c.id, iso);
    return json(200, { ok: true, ...(await avisoYaPidio(request, env, deps, c.id)) });
  }
  if (d.paso === 'reto') {
    if (!RETOS.some((r) => r.id === d.valor)) return bad(400, 'Elige una opción.');
    if (!c.email || !c.whatsapp_id) return bad(409, 'Empieza de nuevo', { reiniciar: true });
    // Ofertas y contacto ya se eligieron en la pantalla del correo (26-dic-2026).
    await db.prepare(
      "UPDATE capturas SET reto = ?1, estado = 'completa', paso = 'reto', actualizado_en = ?2 WHERE id = ?3",
    ).bind(d.valor, iso, c.id).run();
    await nombrarLead(db, c.id, iso);
    return json(200, { ok: true, nombre: primerNombre(c.nombre) });
  }
  return bad(400, 'Paso no reconocido');
}

// ─── «Ya pediste tu plan» (28-dic-2026) ───
// Con otro celular, quien escribe un contacto que ya pidió su plan ve su correo guardado, tapado, y puede pedir que se le
// envíe ahí. Pasado un tope, sin el secreto o si algo falla, la respuesta es igual que si el contacto fuera nuevo.
const marcaDeAviso = (env, capturaId, pedido) => huellaSecreta(env.HUELLA_SECRETO, `aviso|${capturaId}|${pedido.captura_id}`);

async function avisoYaPidio(request, env, deps, capturaId) {
  if (!env.HUELLA_SECRETO) return {};
  try {
    const { db } = deps;
    const ahora = deps.ahora();
    const pedido = await pedidoAnterior(db, capturaId);
    if (!pedido || !(await reservarAviso(db, request, ahora, env.HUELLA_SECRETO))) return {};
    // Queda anotado qué aviso vio esta pasada: solo ese se puede confirmar.
    await db.prepare("INSERT INTO recurso_reenvios (huella, tipo, enviado, creado_en) VALUES (?1, 'consulta', 0, ?2)")
      .bind(await marcaDeAviso(env, capturaId, pedido), ahora.toISOString()).run();
    return { aviso: { correo: taparCorreo(pedido.email) } };
  } catch (e) { console.error('aviso ya pidió', e); return {}; }
}

// «Sí, envíenmelo». La pantalla manda solo la clave de su pasada; el servidor vuelve a buscar el pedido y le escribe al
// correo guardado, no al recién escrito. No toca la serie ni mira la baja. Sin un aviso mostrado en las últimas 24 h
// responde `enviado: false`: si no, esta respuesta diría quién pidió el plan sin pasar por los topes.
async function confirmarReenvio(d, env, deps) {
  const { db } = deps;
  const c = await capturaDe(db, d.clave);
  if (!c) return bad(409, 'Empieza de nuevo', { reiniciar: true });
  const pedido = env.HUELLA_SECRETO ? await pedidoAnterior(db, c.id) : null;
  const visto = pedido && await db.prepare("SELECT 1 AS x FROM recurso_reenvios WHERE huella = ?1 AND tipo = 'consulta' AND creado_en > ?2 LIMIT 1")
    .bind(await marcaDeAviso(env, c.id, pedido), new Date(deps.ahora().getTime() - 24 * 3600 * 1000).toISOString()).first();
  return json(200, { ok: true, enviado: Boolean(visto) && await mandarEnlace(db, env, deps, { ...pedido, gestion: pedido.enlace_gestion }) });
}

// El botón de los correos de quien no terminó (/plan-2-dias/?r=…): sigue donde quedó. Da una clave nueva
// para esa captura; nunca devuelve correo ni teléfono. Si ya tiene su plan, manda a su página.
async function retomar(d, deps) {
  const db = deps.db;
  if (!ENLACE_RE.test(d.r || '')) return bad(404, 'No encontramos tu enlace.');
  const c = await buscarCaptura(db, 'enlace_gestion', d.r);
  if (!c) return bad(404, 'No encontramos tu enlace.');
  const nombre = primerNombre(c.nombre);
  if (c.menor === 1) return json(200, { ok: true, menor: true, nombre });
  const plan = await db.prepare('SELECT enlace FROM recurso_plan_dos_dias WHERE captura_id = ?1 ORDER BY id DESC LIMIT 1').bind(c.id).first();
  if (plan) return json(200, { ok: true, enlace: plan.enlace });
  return json(200, { ok: true, clave: await claveNueva(db, c.id), nombre, paso: pasoPendiente(c) });
}

async function claveNueva(db, capturaId) {
  const clave = randomToken(24);
  await db.prepare('UPDATE capturas SET clave = ?1 WHERE id = ?2').bind(await sha256Hex(clave), capturaId).run();
  return clave;
}
const pasoPendiente = (c) => (!c.con_permiso || !c.email ? 'email' : !c.whatsapp_id ? 'whatsapp' : c.estado !== 'completa' ? 'reto' : 'calculadora');

// Los datos llenos en otro celular. La única llave es la que llega al correo guardado
// (capturas.enlace_gestion): ni la clave de una pestaña ni el enlace del plan sirven aquí. Todo rechazo responde lo
// mismo: llave que no existe, sin plan, de un menor de edad o de alguien cuyos datos se borraron.
async function misDatos(d, deps) {
  const db = deps.db;
  const no = () => bad(404, 'No encontramos tu enlace.');
  if (typeof d.r !== 'string' || !ENLACE_RE.test(d.r)) return no();
  const c = await buscarCaptura(db, 'enlace_gestion', d.r);
  if (!c || c.menor === 1 || !c.nombre || !emailValido(c.email)) return no();
  const p = await db.prepare('SELECT enlace, sexo, peso, talla, actividad FROM recurso_plan_dos_dias WHERE captura_id = ?1 ORDER BY id DESC LIMIT 1').bind(c.id).first();
  if (!p) return no();
  return json(200, {
    ok: true, clave: await claveNueva(db, c.id), paso: pasoPendiente(c), enlace: p.enlace,
    correo: taparCorreo(c.email), whatsapp: taparWhatsapp(c.whatsapp),
    datos: { nombre: c.nombre, reto: c.reto, sexo: p.sexo, peso: p.peso, talla: p.talla, nacimiento: c.nacimiento, actividad: p.actividad },
  });
}

async function calcularPlan(request, d, deps, env = {}) {
  const db = deps.db;
  const c = await capturaDe(db, d.clave);
  // Los datos de salud solo se guardan con la casilla vigente aceptada.
  if (!c || c.estado !== 'completa' || !c.con_permiso) return bad(409, 'Empieza de nuevo', { reiniciar: true });
  const ahora = deps.ahora();
  // Quien respondió ser menor no recibe un plan cambiando la fecha: ese pedido queda cerrado.
  const cerrado = () => json(200, { ok: true, menor: true, nombre: primerNombre(c.nombre) });
  if (c.menor === 1) return cerrado();
  const r = calcular({ sexo: d.sexo, peso: d.peso, talla: d.talla, nacimiento: d.nacimiento, actividad: d.actividad }, ahora);
  if (!r.ok) return bad(400, r.error);
  const iso = ahora.toISOString();
  // La condición va también aquí: dos respuestas a la vez, una de menor y otra de adulto, no lo reabren.
  const guardada = await db.prepare('UPDATE capturas SET nacimiento = ?1, menor = ?2, actualizado_en = ?3 WHERE id = ?4 AND COALESCE(menor, 0) = 0')
    .bind(d.nacimiento, r.menor ? 1 : 0, iso, c.id).run();
  if (!guardada.meta?.changes) return cerrado();
  // Menores de 18: sin dieta y sin correos.
  // Su contacto NO se borra: el borrado automático está bloqueado desde el 27-dic-2026 (server/recursos/borrado.mjs).
  if (r.menor) {
    // Solo la serie de esta captura, si no envió nada. La de otra captura con el mismo correo (la de su madre) sigue.
    await db.prepare(
      `DELETE FROM recurso_secuencias WHERE captura_id = ?1
         AND NOT EXISTS (SELECT 1 FROM recurso_correos k WHERE k.lead_id = recurso_secuencias.lead_id
           AND k.recurso_id = recurso_secuencias.recurso_id AND k.numero <> 0)`,
    ).bind(c.id).run();
    try { await borrarMenorAlMomento(db, env, c.id, ahora); } catch (e) { console.error('borrar menor', e); }
    return cerrado();
  }

  const enlace = randomToken(18);
  await db.prepare(
    `INSERT INTO recurso_plan_dos_dias (captura_id, enlace, sexo, peso, talla, actividad, edad, peso_ajustado, kcal, nivel, origen, prueba, creado_en, version_formula, version_menu)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)`,
  ).bind(c.id, enlace, d.sexo, Number(String(d.peso).replace(',', '.')), r.talla, d.actividad, r.edad, r.pesoAjustado,
    r.kcal, r.nivel, origenValido(d.o) || c.origen, c.prueba, iso, VERSION_FORMULA, VERSION_MENU).run();
  // Una sola serie por persona (25-dic-2026): no se abre otra ni se reinicia. Si quedó una a medias en otra captura suya,
  // pasa a esta con lo ya enviado.
  await pasarSerie(db, c.id);
  await abrirSerie(db, c.id, iso);
  // El correo con el enlace sale ahora, si el envío está encendido (CORREOS_RECURSOS). Nunca rompe la página.
  try { await procesarCorreos(db, env, deps, { capturaId: c.id }); } catch (e) { console.error('correo de entrega', e); }
  return json(200, { ok: true, enlace, nivel: r.nivel });
}

// ─── «Te reenviamos el enlace a tu correo» (25-dic-2026) ───
// La respuesta es SIEMPRE la misma, exista o no ese correo (nadie puede averiguar quién pidió sus 2 días).
// Tope: TOPE_ENLACES correos con enlace por dirección en 24 h, contando las entregas; y el tope diario de registros.
// Usa el mismo interruptor de los correos (CORREOS_RECURSOS): apagado, no sale nada.
export const RESPUESTA_REENVIO = 'Si ya pediste tu plan con ese correo, te llegará el enlace en unos minutos. Revisa también la carpeta de spam.';

async function reenviar(request, d, env, deps) {
  const db = deps.db;
  const ahora = deps.ahora();
  if (!emailValido(d.email)) return bad(400, 'Escribe tu correo completo.');
  const listo = json(200, { ok: true, mensaje: RESPUESTA_REENVIO });
  if (!(await reservarCupo(db, diaUtc(ahora), 'registros', TOPE_REGISTROS))) return listo;
  // Su pedido más reciente con ese correo, que no sea de un menor.
  const pedido = await db.prepare(
    `SELECT c.nombre, r.enlace, i.id AS correo_id, i.valor AS email
     FROM lead_identificadores i JOIN capturas c ON c.correo_id = i.id JOIN recurso_plan_dos_dias r ON r.captura_id = c.id
     WHERE i.es_prueba = ?1 AND i.tipo = 'correo' AND i.valor = ?2 AND COALESCE(c.menor, 0) = 0
     ORDER BY r.id DESC LIMIT 1`,
  ).bind(esPrueba(request) ? 1 : 0, limpiarEmail(d.email)).first();
  if (pedido) await mandarEnlace(db, env, deps, pedido);
  return listo;
}

// Le manda el enlace de un plan al correo guardado con él. Devuelve si salió. El envío se reserva antes, con el tope dentro
// de la misma instrucción: varios pedidos a la vez no lo pasan. Si no salió, la fila queda sin contar para el tope.
async function mandarEnlace(db, env, deps, pedido) {
  const modo = modoCorreos(env);
  if (modo === 'apagado') return false;
  const ahora = deps.ahora();
  await limpiarTopes(db, ahora);
  const fila = await db.prepare(
    `INSERT INTO recurso_reenvios (huella, tipo, enviado, creado_en)
     SELECT ?2, 'reenvio', 1, ?5 WHERE ${enlacesEnviados('?1', '?2', '?3', '?4')} < ?6 RETURNING id`,
  ).bind(pedido.correo_id, await sha256Hex(pedido.email), new Date(ahora.getTime() - 24 * 3600 * 1000).toISOString(), modo,
    ahora.toISOString(), TOPE_ENLACES).first();
  if (!fila) return false;
  const correo = armarReenvio(pedido, deps.sitio || SITIO);
  let salio = false;
  try {
    if (modo === 'simulado') { deps.simulador?.({ tipo: 'reenvio', para: pedido.email, de: REMITENTE, ...correo }); salio = true; }
    else salio = Boolean(await deps.sendEmail?.({ from: REMITENTE, replyTo: RESPONDER_A, to: pedido.email, subject: correo.asunto, html: correo.html }));
  } catch (e) { console.error('reenvío del enlace', e); }
  if (!salio) await db.prepare('UPDATE recurso_reenvios SET enviado = 0 WHERE id = ?1').bind(fila.id).run();
  return salio;
}

export async function handlePlanDosDias(request, env, deps) {
  deps = { ...deps, sitio: deps.sitio || sitioDeCorreo(request) }; // deps.sitio: solo el demo local (server/demo/)   // dominio de los enlaces de sus correos
  if (request.method === 'GET') return cargar(request, deps);
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  const d = await readJson(request);
  // Campo trampa lleno: un robot. Se responde como si todo estuviera bien y no se guarda nada.
  if (typeof d.trampa === 'string' && d.trampa.trim()) return json(200, { ok: true, clave: 'x'.repeat(32) });
  if (d.accion === 'retomar') return retomar(d, deps);
  if (d.accion === 'misDatos') return misDatos(d, deps);
  if (d.accion === 'calcular') return calcularPlan(request, d, deps, env);
  if (d.accion === 'reenviar') return reenviar(request, d, env, deps);
  if (d.accion === 'confirmarReenvio') return confirmarReenvio(d, env, deps);
  if (d.accion === 'paso') {
    const visita = visitaValida(d.visita);
    if (!visita) return bad(400, 'Visita no reconocida');
    return paso(request, d, deps, visita, env);
  }
  return bad(400, 'Acción no reconocida');
}
