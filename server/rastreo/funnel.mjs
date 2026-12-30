// ─── Dónde se queda la gente y qué correo trae visitas · para el Panel de leads (29-dic-2026) ───
// Junta lo nuevo (llegadas desde correos y toques, en rastreo_eventos; src/data/medicion-funnel.js) con lo que ya se
// guardaba. Solo lectura y solo conteos: ninguna fila dice de quién es.
//
// Todo cuenta desde la misma hora (desdeCuando): los últimos 30 días o, si es después, el primer evento nuevo. Así un paso que
// antes no se medía no aparece como si nadie llegara, y los correos enviados sin marca no cuentan como sin visitas.
import { CORREOS, ORDEN_CORREOS } from '../../src/data/medicion-funnel.js';
import { RECURSO_ID } from '../../src/data/plan-dos-dias.js';

const DIAS = 30;
const sinPruebas = (conPruebas, col = 'prueba') => (conPruebas ? '' : ` AND ${col} = 0`);

// null si todavía no hay ninguno.
export async function desdeCuando(db, { conPruebas = false, ahora = new Date() } = {}) {
  const hace = new Date(ahora.getTime() - DIAS * 86400000).toISOString();
  const r = await db.prepare(`SELECT MIN(creado_en) AS t FROM rastreo_eventos
    WHERE creado_en >= ?1 AND (detalle LIKE 'correo:%' OR detalle LIKE 'boton:%' OR detalle LIKE 'plan:%')${sinPruebas(conPruebas)}`).bind(hace).first();
  return r?.t ?? null;
}

export async function pasosDelFunnel(db, { conPruebas = false, desde }) {
  const uno = async (sql, ...mas) => (await db.prepare(sql).bind(desde, ...mas).first()) ?? {};
  const p = sinPruebas(conPruebas);
  // Pestañas distintas. En /dia/ solo se conocen las que llegaron desde un correo.
  const ev = await uno(`SELECT
      COUNT(DISTINCT CASE WHEN evento = 'visita' AND guia_id = ?2 THEN visita END) AS plan,
      COUNT(DISTINCT CASE WHEN detalle = 'boton:empezar' THEN visita END) AS empezar,
      COUNT(DISTINCT CASE WHEN detalle = 'boton:elegir-hora' THEN visita END) AS hora,
      COUNT(DISTINCT CASE WHEN detalle LIKE 'correo:%' AND pagina LIKE '/dia/%' THEN visita END) AS dia,
      COUNT(DISTINCT CASE WHEN evento = 'whatsapp' AND pagina LIKE '/dia/%' THEN visita END) AS wa
    FROM rastreo_eventos WHERE creado_en >= ?1${p}`, RECURSO_ID);
  // Su plan: los cuatro pasos salen de las mismas visitas, las que anotaron la apertura. Así se pueden comparar.
  const plan = await uno(`SELECT
      COUNT(DISTINCT visita) AS abrio,
      COUNT(DISTINCT CASE WHEN detalle = 'plan:dia2' THEN visita END) AS dia2,
      COUNT(DISTINCT CASE WHEN detalle = 'plan:boton' THEN visita END) AS boton,
      COUNT(DISTINCT CASE WHEN detalle = 'boton:quiero-mi-plan' THEN visita END) AS toco
    FROM rastreo_eventos WHERE creado_en >= ?1${p}
      AND visita IN (SELECT visita FROM rastreo_eventos WHERE creado_en >= ?1 AND detalle = 'plan:abrio'${p})`);
  const cap = await uno(`SELECT COUNT(DISTINCT visita) AS correo,
      COUNT(DISTINCT CASE WHEN whatsapp_id IS NOT NULL THEN visita END) AS whatsapp,
      COUNT(DISTINCT CASE WHEN estado = 'completa' THEN visita END) AS reto,
      COUNT(DISTINCT CASE WHEN EXISTS (SELECT 1 FROM recurso_plan_dos_dias r WHERE r.captura_id = capturas.id) THEN visita END) AS plan
    FROM capturas WHERE creado_en >= ?1 AND recurso_id = ?2${p}`, RECURSO_ID);
  // 'llamada': llenó las preguntas en el formulario de la videollamada, no en esta página.
  const pre = await uno(`SELECT COUNT(intento) AS intento, COUNT(urgencia) AS urgencia, COUNT(presupuesto) AS presupuesto, COUNT(salio_por) AS salio
    FROM recurso_precalificacion WHERE empezo_en >= ?1 AND COALESCE(desde, '') <> 'llamada'${p}`);
  const vl = await uno(`SELECT COUNT(DISTINCT CASE WHEN paso = 'vio' THEN visita END) AS vio, COUNT(DISTINCT CASE WHEN paso = 'agendo' THEN visita END) AS agendo
    FROM llamada_pasos WHERE creado_en >= ?1${p}`);
  const grupo = (pagina, ...pasos) => ({ pagina, pasos: pasos.map(([paso, n]) => ({ paso, n: n ?? 0 })) });
  return [
    grupo('Pedir el plan', ['Abrieron la página', ev.plan], ['Escribieron su nombre y tocaron «Empezar»', ev.empezar], ['Dejaron su correo', cap.correo],
      ['Dejaron su WhatsApp', cap.whatsapp], ['Dijeron su reto', cap.reto], ['Recibieron su plan', cap.plan]),
    grupo('Su plan de 2 días', ['Abrieron su plan', plan.abrio], ['Vieron el segundo día', plan.dia2],
      ['Llegaron al botón «Quiero mi plan»', plan.boton], ['Tocaron «Quiero mi plan»', plan.toco]),
    grupo('Preguntas de «Quiero mi plan»', ['Respondieron si ya lo intentaron', pre.intento], ['Respondieron cuándo empezar', pre.urgencia],
      ['Respondieron el presupuesto', pre.presupuesto], ['Siguieron su camino', pre.salio]),
    grupo('Videollamada', ['Vieron la página', vl.vio], ['Marcaron una hora', ev.hora], ['Agendaron', vl.agendo]),
    grupo('El día de un paciente', ['Llegaron desde un correo', ev.dia], ['Tocaron «Quiero mi plan» (WhatsApp)', ev.wa]),
  ];
}

// Una fila por correo: cuántos salieron y cuántas visitas trajo. `enviados` es null si no se guarda cuántos salieron.
export async function visitasPorCorreo(db, { conPruebas = false, desde }) {
  const todo = async (sql) => (await db.prepare(sql).bind(desde).all()).results;
  const visitas = new Map((await todo(`SELECT substr(detalle, 8) AS correo, COUNT(DISTINCT visita) AS n FROM rastreo_eventos
    WHERE creado_en >= ?1 AND detalle LIKE 'correo:%'${sinPruebas(conPruebas)} GROUP BY 1`)).map((x) => [x.correo, x.n]));
  const enviados = new Map((await todo(`SELECT k.numero, COUNT(*) AS n FROM recurso_correos k JOIN capturas c ON c.id = k.captura_id
    WHERE k.enviado_en >= ?1 AND k.estado = 'enviado'${conPruebas ? '' : " AND k.modo = 'real' AND c.prueba = 0"} GROUP BY k.numero`))
    .map((x) => [x.numero === -1 ? 'pendiente' : String(x.numero), x.n]));
  const [vl] = await todo(`SELECT COUNT(CASE WHEN confirmacion_enviada_en >= ?1 THEN 1 END) AS confirmacion,
      COUNT(CASE WHEN recordatorio_enviado_en >= ?1 THEN 1 END) AS recordatorio FROM videollamadas WHERE 1 = 1${sinPruebas(conPruebas)}`);
  enviados.set('vl-confirmacion', vl.confirmacion).set('vl-recordatorio', vl.recordatorio);
  const seCuenta = (id) => !['reenvio', 'vl-cambio', 'vl-cancelacion'].includes(id);
  return ORDEN_CORREOS.map((id) => ({ correo: id, nombre: CORREOS[id], enviados: seCuenta(id) ? enviados.get(id) ?? 0 : null, visitas: visitas.get(id) ?? 0 }));
}
