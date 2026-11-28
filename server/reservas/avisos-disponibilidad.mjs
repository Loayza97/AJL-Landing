// Avisos en Google Calendar de los cambios de un día (spec 2026-11-27, «Aviso en
// Google Calendar»). D1 manda: guardar y deshacer solo dejan `google_pendiente = 1`
// en las filas de disp_dia que crean, anulan o reviven, y esto escribe Google
// después. Lo corren el guardado y el deshacer (en segundo plano) y la
// sincronización del calendario cada 10 min, a veces a la vez.
//
// Cómo no deja eventos duplicados ni huérfanos:
//   - El id del evento lo pone el panel y se anota en la fila ANTES de pedírselo a
//     Google (`google_evento_id`, con un UPDATE que solo gana una corrida). Así todo
//     evento que el panel pudo crear está anotado, aunque la corrida se caiga entre
//     Google y D1.
//   - Crear con un id que ya existe da 409: vale como «ya estaba» si el evento vive
//     y es de esa fila. Si está borrado (un id borrado no se puede volver a usar) o
//     es ajeno, se suelta y se reserva otro.
//   - Un id solo se manda a crear poco después de reservarlo (VENTANA_ENVIO_MS). Uno
//     más viejo primero se busca en Google. Así, al borrar el de una fila anulada, si
//     Google dice que nunca existió (404) y el id es reciente, otra corrida puede estar
//     creándolo: la fila sigue pendiente hasta que eso ya no pueda pasar
//     (RECLAMO_SEGURO_MS). Pasado ese rato, el id se suelta sin miedo.
//   - La fila solo deja de estar pendiente si sigue como estaba: un evento que se
//     termina de crear cuando la fila ya está anulada queda anotado y pendiente, y la
//     corrida siguiente lo borra.
//   - Solo se borran ids con la forma de los del panel: nunca un evento que el panel no creó.
import { filaDia } from './repo-disponibilidad.mjs';
import { TIMEOUT_AVISO_MS } from './google.mjs';

// Filas con trabajo en Google por corrida. Cada una hace a lo sumo 3 llamadas a
// Google y 4 consultas a D1: con 6 son 18 y 24, más la lectura de las pendientes.
// Así cabe junto a la sincronización del calendario en el límite de 50 consultas y
// 50 subpedidos por invocación del plan gratis. El resto queda para la siguiente.
export const MAX_FILAS_POR_CORRIDA = 6;
// Las pendientes que se leen de una vez; las que no tienen trabajo en Google se
// resuelven todas juntas en una sola sentencia.
const LEER_PENDIENTES = 200;
// Un id se manda a crear solo durante este rato después de reservarlo.
export const VENTANA_ENVIO_MS = 2 * 60 * 1000;
// Un id reservado hace más que esto ya no puede estar creándose: se mandó dentro de
// la ventana y cada pedido a Google se corta a los TIMEOUT_AVISO_MS.
export const RECLAMO_SEGURO_MS = 5 * 60 * 1000;
if (RECLAMO_SEGURO_MS < VENTANA_ENVIO_MS + 6 * TIMEOUT_AVISO_MS) throw new Error('avisos: RECLAMO_SEGURO_MS muy corto');
// Fallos de Google por corrida antes de cortarla: uno no frena a las demás filas,
// varios seguidos son Google caído.
const MAX_FALLOS_POR_CORRIDA = 2;

// ─── Título ───

const hora = (min) => (min % 60 ? `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}` : String(min / 60));
const rango = ([desde, hasta]) => `${hora(desde)}–${hora(hasta)}`;
const unir = (partes) => (partes.length < 2 ? partes.join('') : `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}`);
const MODALIDAD = { video: 'solo video ', presencial: 'solo presencial ' };

// El título del aviso de una fila de disp_dia (como la entrega cargarConfig), o
// null si el cambio no lleva aviso: uno del equipo que solo toca el tope, el «sin
// tope» o el almuerzo.
export function tituloAviso(fila, nutricionistas) {
  if (fila.alcance === 'equipo') {
    if (fila.cerrado) return 'Cerrado (panel)';
    if (fila.consultorio) return `Consultorio ${rango(fila.consultorio)} (panel)`;
    return null;
  }
  const nombre = nutricionistas?.find((n) => n.id === fila.nutricionista_id)?.nombre ?? fila.nutricionista_id;
  if (!fila.tramos?.length) return `${nombre} no viene (panel)`;
  return `${nombre} · ${MODALIDAD[fila.modalidad] ?? ''}${unir(fila.tramos.map(rango))} (panel)`;
}

// ─── Ids de los avisos ───

// base32hex (lo que Google acepta en un id: a-v y 0-9): «panel», 32 de un hash del
// id de la fila, «v» y el instante en que se reservó (ms).
const ID_PANEL = /^panel[0-9a-f]{32}v(\d{13,})$/;
export const esIdDelPanel = (id) => typeof id === 'string' && ID_PANEL.test(id);
const reservadoEn = (id) => Number(id.match(ID_PANEL)[1]);
const edad = (deps, id) => deps.ahora().getTime() - reservadoEn(id);

async function idNuevo(filaId, ahoraMs, anterior) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(filaId));
  const hex = [...new Uint8Array(hash)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
  // Nunca el mismo que el que se acaba de soltar, aunque el reloj no haya avanzado.
  const ms = esIdDelPanel(anterior) ? Math.max(ahoraMs, reservadoEn(anterior) + 1) : ahoraMs;
  return `panel${hex}v${ms}`;
}

// ─── Sentencias ───

// Reserva el id: solo si la fila sigue activa y nadie reservó otro.
const reservar = (db, filaId, id) => db.prepare(
  'UPDATE disp_dia SET google_evento_id = ?1 WHERE id = ?2 AND google_evento_id IS NULL AND anulado_en IS NULL',
).bind(id, filaId).run();
// El evento existe y la fila sigue activa con ese id: ya no está pendiente.
const listo = (db, filaId, id) => db.prepare(
  'UPDATE disp_dia SET google_pendiente = 0 WHERE id = ?1 AND google_evento_id = ?2 AND anulado_en IS NULL',
).bind(filaId, id).run();
// Ese id ya no sirve (borrado, ajeno o nunca creado): se suelta. Una fila activa
// sigue pendiente (le falta su aviso); una anulada, no.
const soltar = (db, filaId, id) => db.prepare(
  `UPDATE disp_dia SET google_evento_id = NULL, google_pendiente = CASE WHEN anulado_en IS NULL THEN 1 ELSE 0 END
   WHERE id = ?1 AND google_evento_id = ?2`,
).bind(filaId, id).run();

// ─── Qué hace falta en cada fila ───

const conTitulo = (f, nutricionistas) => tituloAviso(f, nutricionistas) !== null;
// Hay que hablar con Google: tiene un evento (para confirmarlo o borrarlo) o le falta uno.
const requiereGoogle = (f, nutricionistas) => f.google_evento_id != null || (f.anulado_en == null && conTitulo(f, nutricionistas));

async function leerPendientes(db, sql = '') {
  const { results } = await db.prepare(
    `SELECT * FROM disp_dia WHERE google_pendiente = 1 ${sql} ORDER BY fecha, id LIMIT ?1`,
  ).bind(LEER_PENDIENTES).all();
  return results.map(filaDia);
}

// Para «Aviso en el calendario pendiente»: alguna fila espera que se escriba Google.
export async function hayAvisosPendientes(db, nutricionistas) {
  const filas = await leerPendientes(db, 'AND (google_evento_id IS NOT NULL OR anulado_en IS NULL)');
  return filas.length === LEER_PENDIENTES || filas.some((f) => requiereGoogle(f, nutricionistas));
}

// El evento vive y es de esa fila: corregir el título si hace falta y bajar pendiente.
const esDeLaFila = (ev, f) => ev && !ev.cancelado && ev.panel && ev.cambioId === f.id;
async function confirmar(deps, f, id, ev, titulo, res) {
  if (ev.titulo !== titulo) {
    await deps.google.actualizarAviso(id, { titulo });
    res.actualizados++;
  }
  await listo(deps.db, f.id, id);
}

// Fila activa con aviso: que exista su evento, con su título.
async function asegurar(deps, f, res) {
  const titulo = tituloAviso(f, deps.nutricionistas);
  let id = f.google_evento_id;
  let anterior = null;
  if (id && !esIdDelPanel(id)) {
    await soltar(deps.db, f.id, id);
    id = null;
  }
  // Un id reservado hace rato ya no se manda a crear: se mira si existe.
  if (id && edad(deps, id) >= VENTANA_ENVIO_MS) {
    const ev = await deps.google.leerAviso(id);
    if (esDeLaFila(ev, f)) return confirmar(deps, f, id, ev, titulo, res);
    if (!ev && edad(deps, id) < RECLAMO_SEGURO_MS) return; // puede estar creándose: después
    await soltar(deps.db, f.id, id);
    anterior = id;
    id = null;
  }
  // Un segundo intento solo si el primer id resultó borrado o ajeno (si ya se buscó
  // en Google, este es el segundo). Así son a lo sumo 3 llamadas a Google por fila.
  for (let intento = anterior ? 1 : 0; intento < 2; intento++) {
    if (!id) {
      id = await idNuevo(f.id, deps.ahora().getTime(), anterior);
      const { meta } = await reservar(deps.db, f.id, id);
      if (!meta.changes) return; // otra corrida la tomó, o ya no está activa
    }
    const { existia } = await deps.google.crearAviso({
      id, fecha: f.fecha, titulo, cambioId: f.id, hasta: reservadoEn(id) + VENTANA_ENVIO_MS,
    });
    if (!existia) {
      res.creados++;
      await listo(deps.db, f.id, id);
      return;
    }
    if (intento) return; // queda pendiente para la siguiente corrida
    const ev = await deps.google.leerAviso(id);
    if (!ev) throw new Error(`aviso ${id}: Google dice que existe pero no lo encuentra`);
    if (esDeLaFila(ev, f)) return confirmar(deps, f, id, ev, titulo, res);
    await soltar(deps.db, f.id, id);
    anterior = id;
    id = null;
  }
}

// Fila anulada con evento: borrarlo. Solo si el id es de los del panel.
async function quitar(deps, f, res) {
  const id = f.google_evento_id;
  if (esIdDelPanel(id)) {
    const r = await deps.google.eliminarEvento(id, { avisar: false });
    // Nunca existió: puede estar creándose en otra corrida. Se vuelve a mirar después.
    if (r === 'no-existe' && edad(deps, id) < RECLAMO_SEGURO_MS) return;
    if (r === 'borrado') res.borrados++;
  }
  await soltar(deps.db, f.id, id);
}

// Atiende las filas pendientes: crea, confirma o borra sus avisos. Una fila que
// falla queda pendiente; dos fallos cortan la corrida. Nunca lanza por Google.
//   -> { creados, actualizados, borrados, fallidos }
export async function sincronizarAvisos(deps, { maxFilas = MAX_FILAS_POR_CORRIDA } = {}) {
  const res = { creados: 0, actualizados: 0, borrados: 0, fallidos: 0 };
  const filas = await leerPendientes(deps.db);
  const nutris = deps.nutricionistas;

  // Sin nada que hacer en Google (sin aviso, o anulada sin evento): todas de una vez.
  // La condición se repite en la sentencia por si la fila cambió desde la lectura.
  const sinTrabajo = filas.filter((f) => !requiereGoogle(f, nutris));
  if (sinTrabajo.length) {
    await deps.db.prepare(
      `UPDATE disp_dia SET google_pendiente = 0
       WHERE google_pendiente = 1 AND google_evento_id IS NULL AND id IN (SELECT value FROM json_each(?1))
         AND (anulado_en IS NOT NULL OR id IN (SELECT value FROM json_each(?2)))`,
    ).bind(JSON.stringify(sinTrabajo.map((f) => f.id)),
      JSON.stringify(sinTrabajo.filter((f) => !conTitulo(f, nutris)).map((f) => f.id))).run();
  }

  for (const f of filas.filter((x) => requiereGoogle(x, nutris)).slice(0, maxFilas)) {
    try {
      if (f.anulado_en == null) await asegurar(deps, f, res);
      else await quitar(deps, f, res);
    } catch (e) {
      console.error('avisos de disponibilidad', f.id, e);
      if (++res.fallidos >= MAX_FALLOS_POR_CORRIDA) break;
    }
  }
  return res;
}
