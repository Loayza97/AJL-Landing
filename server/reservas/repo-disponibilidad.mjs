// Acceso a D1 de la disponibilidad (migración 0023). Nada se borra: las filas
// anuladas no cuentan.
import {
  validarCambio, planear, configResoluble, claveBase, esCambioDeDia, claveVersion, filaDeVersion,
} from './cambios-disponibilidad.mjs';

const leerJson = (texto) => (texto == null ? null : JSON.parse(texto));

const filaSemana = (f) => ({ ...f, tramos: leerJson(f.tramos) });
const filaAjuste = (f) => ({ ...f, valor: leerJson(f.valor) });
export const filaDia = (f) => ({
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
// Un lote es un guardado: una fila en disp_lotes (quién, cuándo y, si se
// deshizo, quién y cuándo) y una en disp_lote_filas por cada fila que creó o
// anuló. Las filas creadas llevan `lote`; las que reemplazó quedan anuladas con
// `anulado_lote` = ese lote. Una fila está activa mientras `anulado_en` sea NULL.
// Deshacer un lote anula sus filas (con `anulado_lote` = el propio lote), revive
// las que anuló (sus columnas `anulado_*` vuelven a NULL) y marca el lote como
// deshecho. El historial y «Deshacer» leen qué filas son de cada lote en
// disp_lote_filas, nunca en `anulado_lote`, que una fila revivida pierde.

export const LOTE_SIEMBRA = 'siembra-2026-11';
// El lote de la migración de los eventos de Google se llama «migracion-<fecha>-…» y no se deshace.
export const PREFIJO_LOTE_MIGRACION = 'migracion';
export const esLoteDeMigracion = (lote) => typeof lote === 'string' && lote.startsWith(`${PREFIJO_LOTE_MIGRACION}-`);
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
    // Su aviso en Google Calendar lo escribe después sincronizarAvisos (avisos-disponibilidad.mjs).
    google_pendiente: 1,
  }),
};

// Anular o revivir una fila de un día también deja pendiente su aviso de Google:
// al anularla, si tiene evento (o puede estar por tenerlo), hay que borrarlo; al
// revivirla, hay que volver a tenerlo. Las de la semana y los ajustes no tienen aviso.
const PENDIENTE_AL_ANULAR = { dias: ', google_pendiente = (google_evento_id IS NOT NULL OR google_pendiente = 1)' };
const PENDIENTE_AL_REVIVIR = { dias: ', google_pendiente = 1' };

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

// La versión activa con esa clave es la que vio el panel (o no hay ninguna si vio null).
function condicionVersion(clave, id) {
  if (clave.startsWith('semana|')) {
    const [, alcance, nutri, dia, vale] = clave.split('|');
    return [`COALESCE((SELECT id FROM disp_semana WHERE alcance = ? AND COALESCE(nutricionista_id, '') = ? AND dia = ?
      AND vale_desde = ? AND anulado_en IS NULL), '') = ?`, [alcance, nutri, Number(dia), vale, id ?? '']];
  }
  const [, claveAjuste, vale] = clave.split('|');
  return [`COALESCE((SELECT id FROM disp_ajustes WHERE clave = ? AND vale_desde = ? AND anulado_en IS NULL), '') = ?`,
    [claveAjuste, vale, id ?? '']];
}

const lista = (pares) => pares.map(([clave, id]) => `${clave}=${id}`).sort().join(',');

const enlace = (db, lote, tabla, id, rol) => db.prepare(
  'INSERT INTO disp_lote_filas (lote, tabla, fila_id, rol) VALUES (?, ?, ?, ?)',
).bind(lote, tabla, id, rol);

// `prefijo` solo lo usa la migración de los eventos de Google («migracion-<fecha>»).
const nuevoLote = (en, prefijo) => `${prefijo ?? en}-${crypto.randomUUID().slice(0, 8)}`;
const RANGO_VACIO = { desde: '9999-12-31', hasta: '0000-01-01' };

// Escribe un lote en una sola transacción.
//   cambios: Cambio[] (ver cambios-disponibilidad.mjs), ya validados por la API
//     (aquí se vuelven a validar, sin la lista de nutris).
//   base: { "<fecha>|<alcance>|<nutri>": id | null }: las filas activas de cada
//     fecha que toca el lote, como las mandó el GET del mes. Una clave que falta
//     es null. Si en una de esas fechas las filas activas ya no son esas (alguien
//     guardó o deshizo algo en ese día), no se escribe nada: 'cambiado'.
//     Además, una clave por cada versión de la semana o ajuste que toca el lote
//     (claveVersion: «semana|<alcance>|<nutri>|<dia>|<valeDesde>», «ajuste|<clave>|<valeDesde>»)
//     con la id de la fila activa que el panel vio, o null / ausente si no había.
//     Si ya no es esa: 'cambiado' (nadie pisa sin ver la versión que otro guardó).
//   prefijoLote: el nombre del lote en vez de la hora (la migración: «migracion-<fecha>»).
//   -> { ok: true, lote } | { ok: true, lote: null } (nada que cambiar) | { ok: false, motivo: 'cambiado' }
export async function guardarCambios(db, { cambios, base = {}, por, ahora, prefijoLote = null }) {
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

  const versiones = [...new Set(cambios.map(claveVersion).filter(Boolean))];
  const vista = (clave) => base?.[clave] ?? null;
  if (versiones.some((clave) => (filaDeVersion(config, clave)?.id ?? null) !== vista(clave))) return { ok: false, motivo: 'cambiado' };

  const plan = planear(config, cambios, { nuevoId: () => crypto.randomUUID() });
  if (!plan.anular.length && !plan.crear.length) return { ok: true, lote: null };
  const roto = configResoluble(plan.config);
  if (roto) throw new Error(`guardarCambios: la disponibilidad ${roto}`);

  const en = ahora.toISOString();
  const lote = nuevoLote(en, prefijoLote);
  const sentencias = [
    // Lo leído sigue igual dentro de la transacción: el mismo día y las mismas filas a anular.
    ...fechas.map((fecha) => {
      const { condicion, params } = condicionDia(fecha, esperadasDe(fecha));
      return guarda(db, condicion, params);
    }),
    ...versiones.map((clave) => guarda(db, ...condicionVersion(clave, vista(clave)))),
    ...plan.anular.map(({ tabla, id }) => guarda(db, activa(tabla), [id])),
    ...plan.anular.map(({ tabla, id }) => db.prepare(
      `UPDATE ${TABLA[tabla]} SET anulado_por = ?, anulado_en = ?, anulado_lote = ?${PENDIENTE_AL_ANULAR[tabla] ?? ''}
       WHERE id = ? AND anulado_en IS NULL`,
    ).bind(por, en, lote, id)),
    // Una versión de la semana o un ajuste con el mismo «vale desde» que otro guardó
    // mientras tanto choca con el índice único: también es 'cambiado'.
    ...plan.crear.map(({ tabla, fila }) => insertar(db, tabla, fila, { lote, por, en })),
    // El orden sale dentro de la transacción: el siguiente al último guardado.
    db.prepare('INSERT INTO disp_lotes (lote, orden, por, en) SELECT ?, COALESCE(MAX(orden), 0) + 1, ?, ? FROM disp_lotes')
      .bind(lote, por, en),
    ...plan.crear.map(({ tabla, fila }) => enlace(db, lote, tabla, fila.id, 'creada')),
    ...plan.anular.map(({ tabla, id }) => enlace(db, lote, tabla, id, 'anulada')),
  ];
  try {
    await db.batch(sentencias);
  } catch (e) {
    if (GUARDA.test(e?.message) || UNICO.test(e?.message)) return { ok: false, motivo: 'cambiado' };
    throw e;
  }
  return { ok: true, lote };
}

// Las filas de esos lotes, con la tabla y el papel que tuvieron en cada uno.
async function filasDeLotes(db, lotes) {
  const ids = JSON.stringify(lotes);
  return (await Promise.all(Object.entries(TABLA).map(async ([tabla, t]) => {
    const { results } = await db.prepare(
      `SELECT lf.lote AS lote_de, lf.rol AS rol, f.* FROM disp_lote_filas lf JOIN ${t} f ON f.id = lf.fila_id
       WHERE lf.tabla = ?1 AND lf.lote IN (SELECT value FROM json_each(?2)) ORDER BY f.id`,
    ).bind(tabla, ids).all();
    return results.map((f) => ({ tabla, ...f }));
  }))).flat();
}

// Otro lote, guardado después (`orden` mayor) y sin deshacer, creó o
// anuló filas de alguna de esas fechas. La siembra no tiene lote: nunca cuenta.
const POSTERIOR = `EXISTS (SELECT 1 FROM disp_lotes l
  JOIN disp_lote_filas lf ON lf.lote = l.lote AND lf.tabla = 'dias'
  JOIN disp_dia d ON d.id = lf.fila_id
  WHERE l.lote <> ?2 AND l.deshecho_en IS NULL
    AND l.orden > (SELECT orden FROM disp_lotes WHERE lote = ?2)
    AND d.fecha IN (SELECT value FROM json_each(?1)))`;

// Deshace un lote entero, en una sola transacción.
//   'reemplazado': otro lote posterior anuló alguna de sus filas, tocó alguno de
//     sus días o puso otra fila donde había una que este anuló. No se toca nada:
//     primero se deshace el más reciente.
//   'no-existe': el lote no existe, ya se deshizo o es la siembra.
//   'migracion': es el de la migración de los eventos de Google (R32): esos eventos ya
//     se borraron y, sin sus cambios, la web volvería a vender esos días.
//   -> { ok: true } | { ok: false, motivo: 'reemplazado' | 'no-existe' | 'migracion' }
export async function deshacerLote(db, { lote, por, ahora }) {
  if (!lote || lote === LOTE_SIEMBRA) return { ok: false, motivo: 'no-existe' };
  if (esLoteDeMigracion(lote)) return { ok: false, motivo: 'migracion' };
  const cabeza = await db.prepare('SELECT * FROM disp_lotes WHERE lote = ?1').bind(lote).first();
  if (!cabeza || cabeza.deshecho_en) return { ok: false, motivo: 'no-existe' };
  const filas = await filasDeLotes(db, [lote]);
  const creadas = filas.filter((f) => f.rol === 'creada');
  const anuladas = filas.filter((f) => f.rol === 'anulada');
  if (creadas.some((f) => f.anulado_en != null)) return { ok: false, motivo: 'reemplazado' };

  const fechas = JSON.stringify([...new Set(filas.filter((f) => f.tabla === 'dias').map((f) => f.fecha))]);
  const posterior = await db.prepare(`SELECT ${POSTERIOR} AS hay`).bind(fechas, lote).first();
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
    guarda(db, 'EXISTS (SELECT 1 FROM disp_lotes WHERE lote = ? AND deshecho_en IS NULL)', [lote]),
    ...creadas.map((f) => guarda(db, activa(f.tabla), [f.id])),
    ...anuladas.map((f) => guarda(db, `EXISTS (SELECT 1 FROM ${TABLA[f.tabla]} WHERE id = ? AND anulado_lote = ?
      AND anulado_en IS NOT NULL)`, [f.id, lote])),
    guarda(db, `NOT ${POSTERIOR}`, [fechas, lote]),
    ...creadas.map((f) => db.prepare(
      `UPDATE ${TABLA[f.tabla]} SET anulado_por = ?, anulado_en = ?, anulado_lote = ?${PENDIENTE_AL_ANULAR[f.tabla] ?? ''}
       WHERE id = ? AND anulado_en IS NULL`,
    ).bind(por, ahoraIso, lote, f.id)),
    // Revivir una fila donde otro ya puso una activa choca con el índice único: 'reemplazado'.
    ...anuladas.map((f) => db.prepare(
      `UPDATE ${TABLA[f.tabla]} SET anulado_en = NULL, anulado_por = NULL, anulado_lote = NULL${PENDIENTE_AL_REVIVIR[f.tabla] ?? ''}
       WHERE id = ? AND anulado_lote = ? AND anulado_en IS NOT NULL`,
    ).bind(f.id, lote)),
    db.prepare('UPDATE disp_lotes SET deshecho_por = ?, deshecho_en = ? WHERE lote = ? AND deshecho_en IS NULL')
      .bind(por, ahoraIso, lote),
  ];
  try {
    await db.batch(sentencias);
  } catch (e) {
    if (GUARDA.test(e?.message) || UNICO.test(e?.message)) return { ok: false, motivo: 'reemplazado' };
    throw e;
  }
  return { ok: true };
}

// Los lotes del más nuevo al más viejo (la siembra no está en disp_lotes).
//   antes: un `orden`; solo los lotes guardados antes que ese (para paginar con el `orden` del último).
//   -> [{ lote, orden, por, en, deshecho, deshechoPor, deshechoEn, cambios: Fila[] }]
//   Fila: la fila como la entrega cargarConfig (JSON decodificado, booleanos), en su
//     estado de hoy, más tabla: 'semana' | 'ajustes' | 'dias' y rol: 'creada' (la
//     escribió el lote) o 'anulada' (el lote la reemplazó o la quitó).
export async function historial(db, { antes = null, limite = 50 } = {}) {
  const { results: lotes } = await db.prepare(
    `SELECT lote, orden, por, en, deshecho_por, deshecho_en FROM disp_lotes WHERE ?1 IS NULL OR orden < ?1
     ORDER BY orden DESC LIMIT ?2`,
  ).bind(antes, limite).all();
  if (!lotes.length) return [];
  const filas = await filasDeLotes(db, lotes.map((l) => l.lote));
  return lotes.map((l) => ({
    lote: l.lote, orden: l.orden, por: l.por, en: l.en,
    deshecho: l.deshecho_en != null, deshechoPor: l.deshecho_por, deshechoEn: l.deshecho_en,
    cambios: ['creada', 'anulada'].flatMap((rol) => filas.filter((f) => f.lote_de === l.lote && f.rol === rol))
      .map(({ lote_de: _, tabla, rol, ...f }) => ({ tabla, rol, ...LEER[tabla](f) })),
  }));
}

// El último cambio para «Último cambio: Irene, hace 1 min»: el guardado o el
// deshacer más reciente (deshacer también es un cambio, de quien lo deshizo).
//   -> { por, en } | null
export async function ultimoCambio(db) {
  return db.prepare(
    `SELECT por, en FROM (SELECT por, en, orden, 0 AS deshacer FROM disp_lotes
       UNION ALL SELECT deshecho_por, deshecho_en, orden, 1 FROM disp_lotes WHERE deshecho_en IS NOT NULL)
     ORDER BY en DESC, orden DESC, deshacer DESC LIMIT 1`,
  ).first();
}
