// Acceso a D1 de la disponibilidad (migración 0023). Nada se borra: las filas
// anuladas no cuentan.
import {
  validarCambio, planear, configResoluble, claveBase, esCambioDeDia,
} from './cambios-disponibilidad.mjs';

const leerJson = (texto) => (texto == null ? null : JSON.parse(texto));

const filaSemana = (f) => ({ ...f, tramos: leerJson(f.tramos) });
const filaAjuste = (f) => ({ ...f, valor: leerJson(f.valor) });
const filaDia = (f) => ({
  ...f,
  tramos: leerJson(f.tramos),
  consultorio: leerJson(f.consultorio),
  cerrado: Boolean(f.cerrado),
  almuerzo_abierto: Boolean(f.almuerzo_abierto),
  sin_tope: Boolean(f.sin_tope),
  google_pendiente: Boolean(f.google_pendiente),
});

// Las filas activas que resolverDia necesita para las fechas de `desde` a
// `hasta` (AAAA-MM-DD, las dos incluidas): la semana tipo y los ajustes enteros
// y los cambios de un día del rango.
export async function cargarConfig(db, { desde, hasta }) {
  const [semana, ajustes, dias] = await Promise.all([
    db.prepare('SELECT * FROM disp_semana WHERE anulado_en IS NULL').all(),
    db.prepare('SELECT * FROM disp_ajustes WHERE anulado_en IS NULL').all(),
    db.prepare('SELECT * FROM disp_dia WHERE anulado_en IS NULL AND fecha BETWEEN ?1 AND ?2')
      .bind(desde, hasta).all(),
  ]);
  // Sin ajustes la siembra no está: mejor fallar que vender con una base vacía.
  if (!ajustes.results.length) throw new Error('configuración de disponibilidad vacía');
  return {
    semana: semana.results.map(filaSemana),
    ajustes: ajustes.results.map(filaAjuste),
    dias: dias.results.map(filaDia),
  };
}

// ─── Guardar, deshacer e historial (spec 2026-11-27, «Guardar, deshacer e historial») ───
//
// Un lote es un guardado: todas sus filas llevan el mismo `lote`, y las que
// reemplazó quedan anuladas con `anulado_lote` = ese lote. Una fila está activa
// mientras `anulado_en` sea NULL.
// Deshacer un lote:
//   - anula sus filas con `anulado_lote` = el propio lote (así se sabe que se deshizo);
//   - revive las que anuló: `anulado_en` vuelve a NULL y `anulado_por` y
//     `anulado_lote` quedan como rastro, para que el historial siga mostrando
//     un lote que solo anulaba («Volver a su horario»).

export const LOTE_SIEMBRA = 'siembra-2026-11';
const TABLA = { semana: 'disp_semana', ajustes: 'disp_ajustes', dias: 'disp_dia' };
const LEER = { semana: filaSemana, ajustes: filaAjuste, dias: filaDia };
const json = (v) => (v == null ? null : JSON.stringify(v));
const bit = (b) => (b ? 1 : 0);

// Columnas de una fila nueva, ya en el formato de D1.
const COLUMNAS = {
  semana: (f) => ({
    id: f.id, alcance: f.alcance, nutricionista_id: f.nutricionista_id, dia: f.dia, vale_desde: f.vale_desde,
    tramos: json(f.tramos), modalidad: f.modalidad, cada_dos_semanas: f.cada_dos_semanas,
  }),
  ajustes: (f) => ({ id: f.id, clave: f.clave, valor: JSON.stringify(f.valor), vale_desde: f.vale_desde }),
  dias: (f) => ({
    id: f.id, fecha: f.fecha, alcance: f.alcance, nutricionista_id: f.nutricionista_id, tramos: json(f.tramos),
    modalidad: f.modalidad, cerrado: bit(f.cerrado), consultorio: json(f.consultorio),
    almuerzo_abierto: bit(f.almuerzo_abierto), tope_equipo_min: f.tope_equipo_min, sin_tope: bit(f.sin_tope),
  }),
};

function insertar(db, tabla, fila, { lote, por, en }) {
  const cols = { ...COLUMNAS[tabla](fila), lote, creado_por: por, creado_en: en };
  const nombres = Object.keys(cols);
  return db.prepare(`INSERT INTO ${TABLA[tabla]} (${nombres.join(', ')}) VALUES (${nombres.map(() => '?').join(', ')})`)
    .bind(...Object.values(cols).map((v) => v ?? null));
}

// D1 no deja cortar un batch desde JavaScript: si una comprobación falla, la
// sentencia misma tiene que fallar para que todo el batch haga ROLLBACK. Esta
// inserta una fila con `fecha` NULL (NOT NULL) solo si la condición no se cumple.
const GUARDA = /NOT NULL constraint failed: disp_dia\.fecha/;
const UNICO = /UNIQUE constraint failed/;
const guarda = (db, condicion, params) => db.prepare(
  `INSERT INTO disp_dia (id, fecha, alcance, lote, creado_por, creado_en)
   SELECT 'guarda', NULL, 'equipo', '', '', '' WHERE NOT (${condicion})`,
).bind(...params);

const activa = (tabla) => `EXISTS (SELECT 1 FROM ${TABLA[tabla]} WHERE id = ? AND anulado_en IS NULL)`;

// Las filas activas de esa fecha son exactamente las de `esperadas` ({ clave, id }).
function condicionDia(fecha, esperadas) {
  const partes = ['(SELECT COUNT(*) FROM disp_dia WHERE fecha = ? AND anulado_en IS NULL) = ?'];
  const params = [fecha, esperadas.length];
  for (const { clave, id } of esperadas) {
    const [, alcance, nutri] = clave.split('|');
    partes.push(`EXISTS (SELECT 1 FROM disp_dia WHERE id = ? AND fecha = ? AND alcance = ?
      AND COALESCE(nutricionista_id, '') = ? AND anulado_en IS NULL)`);
    params.push(id, fecha, alcance, nutri);
  }
  return { condicion: partes.join(' AND '), params };
}

const lista = (pares) => pares.map(([clave, id]) => `${clave}=${id}`).sort().join(',');

const nuevoLote = (en) => `${en}-${crypto.randomUUID().slice(0, 8)}`;
const RANGO_VACIO = { desde: '9999-12-31', hasta: '0000-01-01' };

// Escribe un lote en una sola transacción.
//   cambios: Cambio[] (ver cambios-disponibilidad.mjs), ya validados por la API
//     (aquí se vuelven a validar, sin la lista de nutris).
//   base: { "<fecha>|<alcance>|<nutri>": id | null }: las filas activas de cada
//     fecha que toca el lote, como las mandó el GET del mes. Una clave que falta
//     es null. Si en una de esas fechas las filas activas ya no son esas (alguien
//     guardó o deshizo algo en ese día), no se escribe nada: 'cambiado'.
//   -> { ok: true, lote } | { ok: true, lote: null } (nada que cambiar) | { ok: false, motivo: 'cambiado' }
export async function guardarCambios(db, { cambios, base = {}, por, ahora }) {
  if (!Array.isArray(cambios) || !cambios.length) throw new Error('guardarCambios: no hay cambios');
  if (!por) throw new Error('guardarCambios: falta quién guarda');
  for (const c of cambios) {
    const error = validarCambio(c);
    if (error) throw new Error(error);
  }
  const fechas = [...new Set(cambios.filter(esCambioDeDia).map((c) => c.fecha))].sort();
  const config = await cargarConfig(db, fechas.length ? { desde: fechas[0], hasta: fechas.at(-1) } : RANGO_VACIO);

  const esperadasDe = (fecha) => Object.entries(base ?? {})
    .filter(([clave, id]) => clave.startsWith(`${fecha}|`) && id != null).map(([clave, id]) => ({ clave, id }));
  for (const fecha of fechas) {
    const leidas = config.dias.filter((d) => d.fecha === fecha).map((d) => [claveBase(d), d.id]);
    if (lista(leidas) !== lista(esperadasDe(fecha).map((e) => [e.clave, e.id]))) return { ok: false, motivo: 'cambiado' };
  }

  const plan = planear(config, cambios, { nuevoId: () => crypto.randomUUID() });
  if (!plan.anular.length && !plan.crear.length) return { ok: true, lote: null };
  const roto = configResoluble(plan.config);
  if (roto) throw new Error(`guardarCambios: la disponibilidad ${roto}`);

  const en = ahora.toISOString();
  const lote = nuevoLote(en);
  const sentencias = [
    // Lo leído sigue igual dentro de la transacción: el mismo día y las mismas filas a anular.
    ...fechas.map((fecha) => {
      const { condicion, params } = condicionDia(fecha, esperadasDe(fecha));
      return guarda(db, condicion, params);
    }),
    ...plan.anular.map(({ tabla, id }) => guarda(db, activa(tabla), [id])),
    ...plan.anular.map(({ tabla, id }) => db.prepare(
      `UPDATE ${TABLA[tabla]} SET anulado_por = ?, anulado_en = ?, anulado_lote = ? WHERE id = ? AND anulado_en IS NULL`,
    ).bind(por, en, lote, id)),
    // Una versión de la semana o un ajuste con el mismo «vale desde» que otro guardó
    // mientras tanto choca con el índice único: también es 'cambiado'.
    ...plan.crear.map(({ tabla, fila }) => insertar(db, tabla, fila, { lote, por, en })),
  ];
  try {
    await db.batch(sentencias);
  } catch (e) {
    if (GUARDA.test(e?.message) || UNICO.test(e?.message)) return { ok: false, motivo: 'cambiado' };
    throw e;
  }
  return { ok: true, lote };
}

const filasDeLote = async (db, lote) => (await Promise.all(Object.entries(TABLA).map(async ([tabla, t]) => {
  const { results } = await db.prepare(`SELECT * FROM ${t} WHERE lote = ?1 OR anulado_lote = ?1`).bind(lote).all();
  return results.map((f) => ({ tabla, ...f }));
}))).flat();

// Otro lote, que no se deshizo, creó o anuló filas de esas fechas en `en` o después.
// La siembra nunca es posterior.
const POSTERIOR = `EXISTS (SELECT 1 FROM disp_dia WHERE fecha IN (SELECT value FROM json_each(?1)) AND (
  (lote <> ?2 AND lote <> '${LOTE_SIEMBRA}' AND creado_en >= ?3 AND (anulado_lote IS NULL OR anulado_lote <> lote))
  OR (anulado_lote <> ?2 AND anulado_lote <> lote AND anulado_en IS NOT NULL AND anulado_en >= ?3)))`;

// Deshace un lote entero, en una sola transacción.
//   'reemplazado': otro lote posterior anuló alguna de sus filas, tocó alguno de
//     sus días o puso otra fila donde había una que este anuló. No se toca nada:
//     primero se deshace el más reciente.
//   'no-existe': el lote no existe, ya se deshizo o es la siembra.
//   -> { ok: true } | { ok: false, motivo: 'reemplazado' | 'no-existe' }
export async function deshacerLote(db, { lote, por, ahora }) {
  if (!lote || lote === LOTE_SIEMBRA) return { ok: false, motivo: 'no-existe' };
  const filas = await filasDeLote(db, lote);
  const creadas = filas.filter((f) => f.lote === lote);
  const anuladas = filas.filter((f) => f.lote !== lote && f.anulado_en != null && f.anulado_lote === lote);
  if (!creadas.length && !anuladas.length) return { ok: false, motivo: 'no-existe' };
  if (creadas.some((f) => f.anulado_lote === lote)) return { ok: false, motivo: 'no-existe' };
  if (creadas.some((f) => f.anulado_en != null)) return { ok: false, motivo: 'reemplazado' };

  const en = creadas[0]?.creado_en ?? anuladas[0].anulado_en;
  const fechas = JSON.stringify([...new Set([...creadas, ...anuladas].filter((f) => f.tabla === 'dias').map((f) => f.fecha))]);
  const posterior = await db.prepare(`SELECT ${POSTERIOR} AS hay`).bind(fechas, lote, en).first();
  if (posterior.hay) return { ok: false, motivo: 'reemplazado' };

  // Nunca dejar la web sin un ajuste o sin el horario del consultorio.
  const config = await cargarConfig(db, RANGO_VACIO);
  const quitar = new Set(creadas.map((f) => f.id));
  const sumar = (tabla) => anuladas.filter((f) => f.tabla === tabla).map(LEER[tabla]);
  const roto = configResoluble({
    semana: [...config.semana.filter((f) => !quitar.has(f.id)), ...sumar('semana')],
    ajustes: [...config.ajustes.filter((f) => !quitar.has(f.id)), ...sumar('ajustes')],
  });
  if (roto) throw new Error(`deshacerLote: la disponibilidad ${roto}`);

  const ahoraIso = ahora.toISOString();
  const sentencias = [
    ...creadas.map((f) => guarda(db, activa(f.tabla), [f.id])),
    guarda(db, `NOT ${POSTERIOR}`, [fechas, lote, en]),
    ...creadas.map((f) => db.prepare(
      `UPDATE ${TABLA[f.tabla]} SET anulado_por = ?, anulado_en = ?, anulado_lote = ? WHERE id = ? AND anulado_en IS NULL`,
    ).bind(por, ahoraIso, lote, f.id)),
    // Revivir una fila donde otro ya puso una activa choca con el índice único: 'reemplazado'.
    ...anuladas.map((f) => db.prepare(
      `UPDATE ${TABLA[f.tabla]} SET anulado_en = NULL WHERE id = ? AND anulado_lote = ? AND anulado_en IS NOT NULL`,
    ).bind(f.id, lote)),
  ];
  try {
    await db.batch(sentencias);
  } catch (e) {
    if (GUARDA.test(e?.message) || UNICO.test(e?.message)) return { ok: false, motivo: 'reemplazado' };
    throw e;
  }
  return { ok: true };
}

// Los lotes del más nuevo al más viejo, sin la siembra.
//   antes: ISO; solo los lotes de antes de ese momento (para paginar con el `en` del último).
//   -> [{ lote, por, en, cambios: Fila[], deshecho }]
//   Fila: la fila como la entrega cargarConfig (JSON decodificado, booleanos), más
//     tabla: 'semana' | 'ajustes' | 'dias' y rol: 'creada' (la escribió el lote) o
//     'anulada' (el lote la reemplazó o la quitó).
export async function historial(db, { antes = null, limite = 50 } = {}) {
  const partes = Object.values(TABLA).flatMap((t) => [
    `SELECT lote, creado_por AS por, creado_en AS en FROM ${t}`,
    `SELECT anulado_lote AS lote, anulado_por AS por, anulado_en AS en FROM ${t}
     WHERE anulado_lote IS NOT NULL AND anulado_lote <> lote`,
  ]);
  // Un lote que solo anulaba y se deshizo no conserva su `en` en las filas: el id del lote empieza con él.
  const enLote = 'COALESCE(MIN(en), substr(lote, 1, 24))';
  const { results: lotes } = await db.prepare(
    `SELECT lote, MIN(por) AS por, ${enLote} AS en FROM (${partes.join(' UNION ALL ')})
     WHERE lote <> ?1 GROUP BY lote HAVING ?2 IS NULL OR ${enLote} < ?2
     ORDER BY en DESC, lote DESC LIMIT ?3`,
  ).bind(LOTE_SIEMBRA, antes, limite).all();
  if (!lotes.length) return [];

  const ids = JSON.stringify(lotes.map((l) => l.lote));
  const filas = (await Promise.all(Object.entries(TABLA).map(async ([tabla, t]) => {
    const { results } = await db.prepare(
      `SELECT * FROM ${t} WHERE lote IN (SELECT value FROM json_each(?1)) OR anulado_lote IN (SELECT value FROM json_each(?1))
       ORDER BY id`,
    ).bind(ids).all();
    return results.map((f) => ({ tabla, ...LEER[tabla](f) }));
  }))).flat();

  return lotes.map(({ lote, por, en }) => {
    const creadas = filas.filter((f) => f.lote === lote).map((f) => ({ ...f, rol: 'creada' }));
    const anuladas = filas.filter((f) => f.lote !== lote && f.anulado_lote === lote).map((f) => ({ ...f, rol: 'anulada' }));
    const deshecho = creadas.length ? creadas.every((f) => f.anulado_lote === lote) : anuladas.every((f) => f.anulado_en == null);
    return { lote, por, en, cambios: [...creadas, ...anuladas], deshecho };
  });
}
