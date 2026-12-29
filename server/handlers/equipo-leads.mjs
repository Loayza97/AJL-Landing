// ─── Panel del equipo · leads de los recursos gratis (25-dic-2026) ──────────
// GET /api/equipo/leads     una fila por persona, con su detalle. Solo lectura.
// Lo ve cualquiera del equipo con sesión, como el resto del panel. Lleva peso y talla: sin sesión, 401.
// Los datos viven en D1; no toca Supabase ni Chatwoot.
import { json } from '../http.mjs';
import { esPrueba } from '../rastreo/topes.mjs';
import { contactosDeOtraFicha } from '../recursos/leads.mjs';
import { pasosDelFunnel, visitasPorCorreo, desdeCuando } from '../rastreo/funnel.mjs';
import { preguntaDe } from '../../src/data/precalificacion.js';
import { RECURSO_ID, RETOS, ACTIVIDADES } from '../../src/data/plan-dos-dias.js';

const MAXIMO = 1000;
const textoDe = (lista, id) => lista.find((x) => x.id === id)?.texto ?? id ?? null;
const respuesta = (pregunta, id) => (id ? textoDe(preguntaDe(pregunta)?.opciones ?? [], id) : null);

// El paso más avanzado al que llegó.
const pasoDe = (f) => (f.videollamada ? 'agendo' : f.lista ? 'clase' : f.precal?.presupuesto ? 'presupuesto' : f.plan ? 'plan' : 'empezo');

// La persona de una ficha: ella misma o, si el equipo la unió a otra (fusionado_en), esa. Compartir un contacto
// no une: esos casos salen aparte, en `paraRevisar`.
const PERSONA_DE = 'COALESCE(l.fusionado_en, l.id)';

// Por día de Lima y por video (30 días): cuántos llegaron a /plan-2-dias/, cuántas personas dejaron su nombre y
// cuántas recibieron su plan. Cada persona cuenta una vez, en el día y el video de su primera pasada del periodo.
// Las visitas son anónimas y sin robots (se descartan al anotarlas).
export async function resumen(db, { conPruebas = false, ahora = new Date() } = {}) {
  const desde = new Date(ahora.getTime() - 30 * 86400000).toISOString();
  const sinPruebas = (col) => (conPruebas ? '' : ` AND ${col} = 0`);
  const todo = async (sql) => (await db.prepare(sql).bind(RECURSO_ID, desde).all()).results;
  const visitas = await todo(`SELECT dia, origen, COUNT(*) AS n FROM (
      SELECT date(MIN(creado_en), '-5 hours') AS dia, MAX(origen) AS origen FROM rastreo_eventos
      WHERE evento = 'visita' AND guia_id = ?1 AND creado_en >= ?2${sinPruebas('prueba')} GROUP BY visita) GROUP BY dia, origen`);
  const personas = await todo(`SELECT date(creado_en, '-5 hours') AS dia, origen, COUNT(*) AS empezaron, SUM(plan) AS planes FROM (
      SELECT c.creado_en, c.origen,
        ROW_NUMBER() OVER (PARTITION BY COALESCE(l.fusionado_en, l.id, -c.id) ORDER BY c.creado_en, c.id) AS n,
        MAX(EXISTS (SELECT 1 FROM recurso_plan_dos_dias r WHERE r.captura_id = c.id))
          OVER (PARTITION BY COALESCE(l.fusionado_en, l.id, -c.id)) AS plan
      FROM capturas c LEFT JOIN leads l ON l.id = c.lead_id
      WHERE c.recurso_id = ?1 AND c.creado_en >= ?2${sinPruebas('c.prueba')})
    WHERE n = 1 GROUP BY dia, origen`);
  const filas = new Map();
  const fila = (x) => {
    const k = `${x.dia}|${x.origen || ''}`;
    if (!filas.has(k)) filas.set(k, { dia: x.dia, origen: x.origen || null, visitas: 0, empezaron: 0, planes: 0 });
    return filas.get(k);
  };
  for (const x of visitas) fila(x).visitas = x.n;
  for (const x of personas) Object.assign(fila(x), { empezaron: x.empezaron, planes: x.planes });
  return [...filas.values()].sort((a, b) => b.dia.localeCompare(a.dia) || b.visitas - a.visitas);
}

// El contacto que se muestra. Uno vaciado por un borrado a pedido («borrado-<id>») no se muestra.
const VALOR = (alias) => `CASE WHEN ${alias}.valor NOT LIKE 'borrado-%' THEN ${alias}.valor END`;

// Los contactos a los que alcanza una baja de novedades, con su fecha más reciente: los de la persona que la pidió. Quien
// comparte uno de ellos tampoco recibe (la misma regla que leads.mjs, novedadesPermitidas), aquí en una sola consulta.
const BAJAS_NOVEDADES = `
  WITH baja AS (SELECT ${PERSONA_DE} AS persona, MAX(l.baja_novedades_en) AS en FROM leads l WHERE l.baja_novedades_en IS NOT NULL GROUP BY 1),
  fichas AS (SELECT l.id, baja.en FROM leads l JOIN baja ON baja.persona = ${PERSONA_DE})
  SELECT i.id AS contacto, f.en FROM lead_identificadores i JOIN fichas f ON f.id = i.lead_id
  UNION ALL SELECT c.correo_id, f.en FROM capturas c JOIN fichas f ON f.id = c.lead_id
  UNION ALL SELECT c.whatsapp_id, f.en FROM capturas c JOIN fichas f ON f.id = c.lead_id`;

// Una fila por persona, con lo de todas sus pasadas. De cada cosa vale la más reciente.
export async function leads(db, { conPruebas = false } = {}) {
  // Las anonimizadas (borradas a pedido) no se listan.
  const base = `WITH elegidas AS (
      SELECT ${PERSONA_DE} AS persona, MAX(c.creado_en) AS ultima FROM capturas c JOIN leads l ON l.id = c.lead_id
      WHERE l.anonimizado_en IS NULL${conPruebas ? '' : ' AND c.prueba = 0'}
      GROUP BY 1 ORDER BY ultima DESC, persona DESC LIMIT ${MAXIMO}),
    fichas AS (SELECT l.id, ${PERSONA_DE} AS persona FROM leads l
      WHERE l.anonimizado_en IS NULL AND ${PERSONA_DE} IN (SELECT persona FROM elegidas))`;
  const filas = async (sql) => (await db.prepare(sql).all()).results;
  const porPersona = (lista) => Map.groupBy(lista, (x) => x.persona);
  const orden = await filas(`${base} SELECT e.persona, l.nombre, l.es_prueba FROM elegidas e JOIN leads l ON l.id = e.persona
    ORDER BY e.ultima DESC, e.persona DESC`);
  const capturas = porPersona(await filas(`${base} SELECT f.persona, c.*, ${VALOR('e')} AS email, ${VALOR('w')} AS telefono
    FROM capturas c JOIN fichas f ON f.id = c.lead_id
      LEFT JOIN lead_identificadores e ON e.id = c.correo_id LEFT JOIN lead_identificadores w ON w.id = c.whatsapp_id
    ${conPruebas ? '' : 'WHERE c.prueba = 0'} ORDER BY c.creado_en, c.id`));
  const colgado = async (tabla) => porPersona(await filas(`${base} SELECT f.persona, x.* FROM ${tabla} x
    JOIN capturas c ON c.id = x.captura_id JOIN fichas f ON f.id = c.lead_id ORDER BY x.id`));
  const planes = await colgado('recurso_plan_dos_dias');
  const precal = await colgado('recurso_precalificacion');
  const permisos = await colgado('lead_permisos');
  const llamadas = porPersona(await filas(`${base} SELECT f.persona, v.inicio_utc FROM videollamadas v
    JOIN fichas f ON f.id = v.lead_id WHERE v.estado = 'agendada' ORDER BY v.id`));
  const bajas = new Map();
  for (const b of await filas(BAJAS_NOVEDADES)) if (b.en > (bajas.get(b.contacto) ?? '')) bajas.set(b.contacto, b.en);

  return orden.map((l) => {
    const suyas = capturas.get(l.persona) ?? [];
    const ultimo = (campo) => suyas.findLast((c) => c[campo] != null && c[campo] !== '')?.[campo] ?? null;
    const plan = planes.get(l.persona)?.at(-1);
    const q = precal.get(l.persona)?.at(-1);
    const vigentes = (permisos.get(l.persona) ?? []).filter((p) => p.revocado_en == null).sort((a, b) => a.otorgado_en.localeCompare(b.otorgado_en));
    const baja = suyas.flatMap((c) => [bajas.get(c.correo_id), bajas.get(c.whatsapp_id)]).filter(Boolean).sort().at(-1) ?? '';
    const f = { plan, precal: q, videollamada: llamadas.get(l.persona)?.at(-1)?.inicio_utc ?? null, lista: vigentes.some((p) => p.tipo === 'aviso_de_clase') };
    // Con una sola pasada de menor, la tarjeta no muestra medidas ni ofrece escribirle.
    const menor = suyas.some((c) => c.menor === 1);
    const reto = ultimo('reto');
    return {
      id: l.persona, creado: suyas.at(-1)?.creado_en ?? null, nombre: l.nombre ?? ultimo('nombre'), correo: ultimo('email'), whatsapp: ultimo('telefono'),
      video: plan?.origen || ultimo('origen'), manychat: ultimo('manychat_id'),
      paso: pasoDe(f), reto: reto ? textoDe(RETOS, reto) : null, presupuesto: respuesta('presupuesto', q?.presupuesto),
      videollamada: f.videollamada, listaClase: f.lista, novedades: vigentes.some((p) => p.tipo === 'novedades' && p.otorgado_en > baja),
      prueba: l.es_prueba === 1, menor,
      detalle: {
        ...(plan && !menor ? { peso: plan.peso, talla: plan.talla, edad: plan.edad, sexo: plan.sexo, actividad: textoDe(ACTIVIDADES, plan.actividad), nivel: plan.nivel, vistas: plan.vistas }
          : { edad: ultimo('edad') }),
        intento: respuesta('intento', q?.intento), comoLeFue: respuesta('como_le_fue', q?.como_le_fue), urgencia: respuesta('urgencia', q?.urgencia),
        permiso: [...new Set(vigentes.map((p) => p.texto))].join(' | ') || null, permisoEn: vigentes.at(-1)?.otorgado_en ?? null,
      },
    };
  });
}

// Pasadas cuyo contacto es de otra ficha (leads.mjs, regla 3): no se unen solas; las revisa el equipo.
export async function paraRevisar(db, { conPruebas = false } = {}) {
  const casos = (await contactosDeOtraFicha(db)).filter((x) => conPruebas || x.prueba === 0).slice(-MAXIMO);
  if (!casos.length) return [];
  const de = async (sql, id, ...mas) => db.prepare(sql).bind(id, ...mas).first();
  const ficha = 'SELECT nombre FROM leads WHERE id = (SELECT COALESCE(fusionado_en, id) FROM leads WHERE id = ?1) AND anonimizado_en IS NULL';
  const res = [];
  for (const x of casos.reverse()) {
    const c = await de(`SELECT c.nombre, c.creado_en, ${VALOR('i')} AS contacto FROM capturas c
      JOIN lead_identificadores i ON i.id IN (c.correo_id, c.whatsapp_id) WHERE c.id = ?1 AND i.lead_id = ?2 AND i.tipo = ?3`,
    x.captura, x.ficha_del_contacto, x.tipo);
    if (!c?.contacto) continue;
    res.push({ tipo: x.tipo, contacto: c.contacto, creado: c.creado_en, nombre: c.nombre ?? (await de(ficha, x.ficha))?.nombre ?? null,
      otraFicha: (await de(ficha, x.ficha_del_contacto))?.nombre ?? null });
  }
  return res;
}

export async function handleLeads(request, env, deps) {
  if (request.method !== 'GET') return json(405, { ok: false, error: 'Método no permitido' });
  const acceso = await deps.acceso(request, env);
  if (!acceso.ok) return json(401, { ok: false, error: 'Necesitas entrar con un correo autorizado del equipo.' });
  const prueba = esPrueba(request);
  const desde = await desdeCuando(deps.db, { conPruebas: prueba, ahora: deps.ahora() });
  return json(200, { ok: true, email: acceso.email, prueba, maximo: MAXIMO, leads: await leads(deps.db, { conPruebas: prueba }),
    resumen: await resumen(deps.db, { conPruebas: prueba, ahora: deps.ahora() }), revisar: await paraRevisar(deps.db, { conPruebas: prueba }),
    funnel: desde && { desde, pasos: await pasosDelFunnel(deps.db, { conPruebas: prueba, desde }), correos: await visitasPorCorreo(deps.db, { conPruebas: prueba, desde }) } });
}
