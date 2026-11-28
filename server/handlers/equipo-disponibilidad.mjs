// ─── Panel del equipo · pestaña «Disponibilidad» (spec 2026-11-27) ──────────
// GET  /api/equipo/disponibilidad?mes=AAAA-MM      el mes: resumen de cada día, la semana tipo y el último cambio
// POST /api/equipo/disponibilidad/simular          { cambios } -> frases, avisos y citas que el cambio deja fuera
// POST /api/equipo/disponibilidad/guardar          { cambios, base } -> lote y citas fuera (409 si cambió el día)
// POST /api/equipo/disponibilidad/deshacer         { lote }
// GET  /api/equipo/disponibilidad/historial?antes=&limite=
// POST /api/equipo/disponibilidad/migrar           { aplicar, huella } -> la migración de los eventos de Google (solo admin)
// Todos piden la sesión del panel (deps.acceso), como «Editar cita». La cookie
// de sesión es SameSite=Strict y las escrituras son POST con JSON: otro sitio no
// puede mandarlas con la sesión de alguien.
// Si la configuración de D1 o Google no se pueden leer, 503: nunca valores por defecto.
import { json, readJson } from '../http.mjs';
import { contexto } from './reservas.mjs';
import { HASTA_DIAS_EDITAR } from './equipo-editar.mjs';
import { resolverDia } from '../reservas/config-disponibilidad.mjs';
import { resumenDia } from '../reservas/resumen-dia.mjs';
import { horasLibres, reservaCabe } from '../reservas/disponibilidad.mjs';
import {
  validarCambio, planear, frasesDe, avisosDe, baseDe, esCambioDeDia, fraseDeLote, fechaConMes, horaTexto,
  claveDeFila, VALE_MIN, CLAVES_AJUSTE,
} from '../reservas/cambios-disponibilidad.mjs';
import {
  guardarCambios, deshacerLote, historial, ultimoCambio, cargarConfig, PREFIJO_LOTE_MIGRACION,
} from '../reservas/repo-disponibilidad.mjs';
import {
  planMigracion, huellaDe, ajusteApagar, sePuedeBorrar, DIAS_MIGRACION, MAX_BORRADOS_POR_CORRIDA,
} from '../reservas/migrar-disponibilidad.mjs';
import { programarAvisos, hayAvisosPendientes, escribeCalendario } from '../reservas/avisos-disponibilidad.mjs';
import { avisosPalabrasClave } from '../reservas/aviso-palabras-clave.mjs';
import { fechaLima, sumarDias, diaSemana, diasEntre, inicioUtcMin, inicioUtc } from '../reservas/tiempo.mjs';
import { HASTA_DIAS } from '../reservas/constantes.mjs';

// Un guardado tiene a lo sumo esta cantidad de cambios: «del sáb 5 al…» de unos
// cuatro meses. Va en un solo db.batch de D1 (~6 sentencias por fecha y menos de 30
// parámetros por sentencia), todo o nada. No está comprobado si en el plan gratis el
// batch cuenta como una consulta o como una por sentencia (límite de 50 por pedido):
// por eso la puesta en marcha prueba un rango de 30 fechas en la versión de prueba
// antes de publicar, y si falla se baja este número (R38).
export const MAX_CAMBIOS = 120;
// Ni un día ni un «vale desde» más allá de esto (lo que mira la migración, R8).
const MAX_DIAS_ADELANTE = 400;
const HISTORIAL_LIMITE = 50;
const HISTORIAL_MAX = 100;

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
// Claves de `base`: un día («2026-12-05|nutri|paola», «2026-12-05|equipo|»), una
// versión de la semana («semana|nutri|nico|5|2026-12-11», «semana|consultorio||1|2026-12-07»)
// o de un ajuste («ajuste|tope_nutri_semana|2026-12-07»).
const FECHA = '\\d{4}-\\d{2}-\\d{2}';
const CLAVE_BASE = new RegExp(`^(${FECHA}\\|(nutri|equipo)\\|[a-z0-9_-]*|semana\\|(nutri\\|[a-z0-9_-]+|consultorio\\|)\\|[0-6]\\|${FECHA}`
  + `|ajuste\\|[a-z_]+\\|${FECHA})$`);
const bad = (status, error) => json(status, { ok: false, error });
const sinAcceso = () => bad(401, 'Necesitas entrar con un correo autorizado del equipo.');
const MSJ_LEER = 'No pudimos leer la disponibilidad. Intenta en un momento.';
const MSJ_GUARDAR = 'No pudimos guardar el cambio. Intenta en un momento.';
const MSJ_CAMBIADO = 'Alguien acaba de cambiar este día. Vuelve a abrirlo.';
const MSJ_REEMPLAZADO = 'Este cambio ya no se puede deshacer: después se guardó otro sobre el mismo día. Deshaz primero el más reciente.';
const MSJ_NO_EXISTE = 'Ese cambio ya no está: ya se deshizo o no existe.';
const MSJ_MIGRACION = 'La migración de los eventos de Google no se puede deshacer: esos eventos ya se borraron de Google '
  + 'y, sin estos cambios, la web volvería a vender esos días. Cambia cada día desde el panel.';

const porInicio = (a, b) => Date.parse(a.inicio_utc) - Date.parse(b.inicio_utc);
const fechas = (desde, hasta) => Array.from({ length: diasEntre(desde, hasta) + 1 }, (_, i) => sumarDias(desde, i));

async function entrar(request, env, deps, metodo) {
  if (request.method !== metodo) return { respuesta: bad(405, 'Método no permitido') };
  const acceso = await deps.acceso(request, env);
  if (!acceso.ok) return { respuesta: sinAcceso() };
  return { acceso };
}

// ─── Las citas fuera, con lo que el cajón muestra de cada una ───

// Nombre y WhatsApp del paciente de esas reservas, en una sola lectura.
async function pacientesDe(db, ids) {
  if (!ids.length) return new Map();
  const { results } = await db.prepare(
    `SELECT r.id, c.nombre, c.nombres, c.whatsapp FROM reservas r LEFT JOIN clientes c ON c.id = r.cliente_id
     WHERE r.id IN (SELECT value FROM json_each(?1))`,
  ).bind(JSON.stringify(ids)).all();
  return new Map(results.map((x) => [x.id, x]));
}

// «Pasar a video» solo si POST /api/equipo/editar lo aceptaría: misma hora, misma
// nutri, por video, con la disponibilidad de `dia` (las mismas reglas que editar).
function puedePasarAVideo(deps, ctx, dia, r) {
  if (r.modalidad !== 'presencial') return false;
  const dur = r.duracion_min ?? 60;
  return horasLibres({
    fecha: r.fecha_lima, dia, modalidad: 'video', nutricionistas: deps.nutricionistas, eventos: ctx.eventos,
    reservas: ctx.reservas.filter((x) => x.id !== r.id), ahora: deps.ahora(), filtroNutricionista: r.nutricionista_id,
    desdeDias: 0, hastaDias: HASTA_DIAS_EDITAR, duracionMin: dur, pasoMin: dur, sinTope: true,
  }).some((x) => x.inicio === r.inicio_utc);
}

const horaDe = (r) => horaTexto((Date.parse(r.inicio_utc) - Date.parse(inicioUtcMin(r.fecha_lima, 0))) / 60000);

function datosDeCita(deps, ctx, dia, r, paciente) {
  return {
    inicio: r.inicio_utc, hora: horaDe(r), modalidad: r.modalidad,
    paciente: paciente?.nombre || paciente?.nombres || null, whatsapp: paciente?.whatsapp ?? null,
    pasarAVideo: puedePasarAVideo(deps, ctx, dia, r),
  };
}

// ─── GET del mes ───

function rangoDelMes(mes) {
  const primero = `${mes}-01`;
  const [y, m] = mes.split('-').map(Number);
  const ultimo = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  // Del lunes de la semana del día 1 al domingo de la semana del último.
  return { desde: sumarDias(primero, -((diaSemana(primero) + 6) % 7)), hasta: sumarDias(ultimo, (7 - diaSemana(ultimo)) % 7) };
}

// De cada cosa (un día de la semana de una nutri o del consultorio, un ajuste):
// la versión que rige hoy y las programadas para después. Las versiones viejas
// que ya nunca vuelven a regir no salen.
function versiones(filas, hoy) {
  const ordenadas = [...filas].sort((a, b) => (a.vale_desde < b.vale_desde ? -1 : 1));
  const vigente = ordenadas.filter((f) => f.vale_desde <= hoy).at(-1);
  return ordenadas.filter((f) => f === vigente || f.vale_desde > hoy).map((f) => ({ fila: f, vigente: f === vigente }));
}

function semanaDe(config, nutricionistas, hoy) {
  const DIAS = [0, 1, 2, 3, 4, 5, 6];
  const deSemana = (alcance, nutri) => DIAS.flatMap((dia) => versiones(config.semana.filter((s) => s.alcance === alcance
    && s.dia === dia && (s.nutricionista_id ?? null) === nutri), hoy));
  return {
    consultorio: deSemana('consultorio', null).map(({ fila: f, vigente }) => ({
      id: f.id, claveBase: claveDeFila('semana', f), dia: f.dia, valeDesde: f.vale_desde, vigente, tramos: f.tramos,
    })),
    ajustes: CLAVES_AJUSTE.flatMap((clave) => versiones(config.ajustes.filter((a) => a.clave === clave), hoy))
      .map(({ fila: f, vigente }) => ({ id: f.id, claveBase: claveDeFila('ajustes', f), clave: f.clave, valor: f.valor, valeDesde: f.vale_desde, vigente })),
    porNutri: Object.fromEntries(nutricionistas.map((n) => [n.id, deSemana('nutri', n.id).map(({ fila: f, vigente }) => ({
      id: f.id, claveBase: claveDeFila('semana', f), dia: f.dia, valeDesde: f.vale_desde, vigente, tramos: f.tramos, modalidad: f.modalidad,
      cadaDosSemanas: f.cada_dos_semanas ?? null,
    }))])),
  };
}

export async function handleDisponibilidad(request, env, deps) {
  const { acceso, respuesta } = await entrar(request, env, deps, 'GET');
  if (!acceso) return respuesta;
  const mes = new URL(request.url).searchParams.get('mes') || '';
  if (!MES.test(mes)) return bad(400, 'Falta el mes, como 2026-12.');
  if (`${mes}-01` < VALE_MIN) return bad(400, 'No hay disponibilidad guardada antes de enero de 2026.');
  const ahora = deps.ahora();
  const hoy = fechaLima(ahora);
  if (`${mes}-01` > sumarDias(hoy, MAX_DIAS_ADELANTE)) return bad(400, 'Ese mes está demasiado lejos.');
  const { desde, hasta } = rangoDelMes(mes);
  // resolverDia no resuelve antes de la siembra: esos días (la grilla de enero de 2026) van sin datos.
  const leerDesde = desde < VALE_MIN ? VALE_MIN : desde;
  try {
    const [ctx, ultimo, avisosPendientes, nombre] = await Promise.all([
      contexto(deps, leerDesde, diasEntre(leerDesde, hasta) + 1),
      ultimoCambio(deps.db),
      // Donde no se escribe en el calendario (versión de prueba) nada está «pendiente».
      escribeCalendario(deps) ? hayAvisosPendientes(deps.db, deps.nutricionistas) : false,
      nombresDelEquipo(deps.db),
    ]);
    const resueltos = fechas(desde, hasta).map((fecha) => {
      if (fecha < VALE_MIN) return { fecha };
      const dia = resolverDia(ctx.config, fecha);
      return { fecha, dia, resumen: resumenDia({ fecha, dia, nutricionistas: deps.nutricionistas, eventos: ctx.eventos,
        reservas: ctx.reservas, ahora }) };
    });
    const pacientes = await pacientesDe(deps.db, resueltos.flatMap((x) => x.resumen?.fuera.map((f) => f.reservaId) ?? []));
    const reservas = new Map(ctx.reservas.map((r) => [r.id, r]));
    const dias = resueltos.map(({ fecha, dia, resumen }) => {
      if (!resumen) return { fecha, sinDatos: true, pasado: true, base: {}, seVendeDesde: null, fuera: [] };
      return {
        ...resumen,
        fuera: resumen.fuera.map((f) => ({ ...f,
          ...datosDeCita(deps, ctx, dia, reservas.get(f.reservaId), pacientes.get(f.reservaId)) })),
        base: baseDe(ctx.config.dias, [fecha]),
        seVendeDesde: diasEntre(hoy, fecha) > HASTA_DIAS ? sumarDias(fecha, -HASTA_DIAS) : null,
      };
    });
    // Si quedó alguno sin escribir (Google falló al guardar), se reintenta al abrir el mes.
    if (avisosPendientes) programarAvisos(deps);
    return json(200, {
      ok: true, mes, desde, hasta, dias,
      nutricionistas: deps.nutricionistas.map(({ id, nombre, color }) => ({ id, nombre, color })),
      semana: semanaDe(ctx.config, deps.nutricionistas, hoy),
      ultimoCambio: ultimo ? { por: ultimo.por, en: ultimo.en, nombre: nombre(ultimo.por) } : null,
      // «Aviso en el calendario pendiente.»: algún cambio de un día todavía no está en Google.
      avisosPendientes,
      // false: esta versión no escribe avisos en el calendario (R34).
      avisosCalendario: escribeCalendario(deps),
    });
  } catch (e) {
    console.error('disponibilidad/mes', e);
    return bad(503, MSJ_LEER);
  }
}

// ─── Simular y guardar ───

// Los cambios del cuerpo, validados para la API: el texto del primer problema o null.
// Nada del cuerpo puede hacerla fallar: si algo raro se cuela, es un 400.
function errorDeCambios(cambios, deps) {
  try {
    return primerError(cambios, deps);
  } catch (e) {
    console.error('disponibilidad/validar', e);
    return 'No entiendo este cambio.';
  }
}

function primerError(cambios, deps) {
  if (!Array.isArray(cambios) || !cambios.length) return 'No hay cambios que guardar.';
  if (cambios.length > MAX_CAMBIOS) return `Son demasiados cambios a la vez (más de ${MAX_CAMBIOS}). Guárdalos por partes.`;
  const hoy = fechaLima(deps.ahora());
  const limite = sumarDias(hoy, MAX_DIAS_ADELANTE);
  for (const c of cambios) {
    const error = validarCambio(c, deps.nutricionistas);
    if (error) return error;
    // Lo apaga solo la migración de los eventos de Google (R14).
    if (c.tipo === 'ajuste' && c.clave === 'palabras_clave') {
      return 'La lectura de las palabras clave de Google solo la cambia la migración, no el panel.';
    }
    const fecha = esCambioDeDia(c) ? c.fecha : c.valeDesde;
    if (fecha < hoy) {
      return esCambioDeDia(c) ? `El ${fechaConMes(fecha)} ya pasó: no se puede cambiar.` : '«Vale desde» no puede ser antes de hoy.';
    }
    if (fecha > limite) return `Solo se puede cambiar hasta el ${fechaConMes(limite)}-${limite.slice(0, 4)}.`;
  }
  return null;
}

// Las citas confirmadas que todavía no empiezan y que quedan fuera POR estos
// cambios: caben hoy y no caben con los cambios (R17). Mira las fechas de los
// cambios de un día y, si hay cambios de la semana, de los topes o del almuerzo,
// todas las citas futuras desde el «vale desde» más temprano.
//   -> { ctx, fuera: [{ reservaId, inicio, hora, modalidad, paciente, nutricionista, whatsapp, pasarAVideo }] }
async function simularCambios(deps, cambios) {
  const ahora = deps.ahora();
  const deDia = [...new Set(cambios.filter(esCambioDeDia).map((c) => c.fecha))].sort();
  const vale = cambios.filter((c) => !esCambioDeDia(c)).map((c) => c.valeDesde).sort()[0] ?? null;
  const extremos = [...deDia, ...(vale ? [vale] : [])].sort();
  let desde = extremos[0];
  let hasta = extremos.at(-1);
  if (vale) {
    const ultima = await deps.db.prepare(
      `SELECT MAX(fecha_lima) AS fecha FROM reservas WHERE estado = 'confirmada' AND fecha_lima >= ?1 AND inicio_utc > ?2`,
    ).bind(vale, ahora.toISOString()).first();
    if (ultima?.fecha && ultima.fecha > hasta) hasta = ultima.fecha;
  }
  // La semana tipo de una nutri también mira las palabras clave de Google de sus fechas
  // siguientes (avisosPalabrasClave): se lee hasta el fin de la ventana de venta.
  const horizonte = sumarDias(fechaLima(ahora), HASTA_DIAS);
  if (cambios.some((c) => c.tipo === 'semana-nutri') && horizonte > hasta) hasta = horizonte;
  if (desde > hasta) desde = hasta;
  const ctx = await contexto(deps, desde, diasEntre(desde, hasta) + 1);
  const despues = planear(ctx.config, cambios).config;
  const memo = (config) => {
    const dias = new Map();
    return (fecha) => {
      if (!dias.has(fecha)) dias.set(fecha, resolverDia(config, fecha));
      return dias.get(fecha);
    };
  };
  const diaAntes = memo(ctx.config);
  const diaDespues = memo(despues);
  const toca = (fecha) => deDia.includes(fecha) || (vale !== null && fecha >= vale);
  const cabe = (dia, reserva) => !reservaCabe({ dia, nutricionistas: deps.nutricionistas, eventos: ctx.eventos, reserva });
  const quedan = ctx.reservas
    .filter((r) => r.estado === 'confirmada' && Date.parse(r.inicio_utc) > ahora.getTime() && toca(r.fecha_lima))
    .filter((r) => cabe(diaAntes(r.fecha_lima), r) && !cabe(diaDespues(r.fecha_lima), r))
    .sort(porInicio);
  const pacientes = await pacientesDe(deps.db, quedan.map((r) => r.id));
  const fuera = quedan.map((r) => {
    const { inicio, hora, modalidad, paciente, whatsapp, pasarAVideo } = datosDeCita(deps, ctx, diaDespues(r.fecha_lima), r,
      pacientes.get(r.id));
    return { reservaId: r.id, inicio, hora, modalidad, paciente, nutricionista: r.nutricionista_id, whatsapp, pasarAVideo };
  });
  return { ctx, fuera, diaDespues, despues };
}

export async function handleSimular(request, env, deps) {
  const { acceso, respuesta } = await entrar(request, env, deps, 'POST');
  if (!acceso) return respuesta;
  const { cambios } = await readJson(request);
  const error = errorDeCambios(cambios, deps);
  if (error) return bad(400, error);
  try {
    const { ctx, fuera, diaDespues, despues } = await simularCambios(deps, cambios);
    return json(200, {
      ok: true,
      frases: frasesDe(cambios, ctx.config, deps.nutricionistas),
      // Además, las palabras clave de Google que (mientras se lean) mandan sobre el panel.
      avisos: [...avisosDe(cambios, ctx.config, deps.nutricionistas),
        ...avisosPalabrasClave({ cambios, eventos: ctx.eventos, diaDe: diaDespues, nutricionistas: deps.nutricionistas,
          hasta: ctx.hasta, config: despues })],
      fuera,
    });
  } catch (e) {
    console.error('disponibilidad/simular', e);
    return bad(503, MSJ_LEER);
  }
}

const baseValida = (base) => base && typeof base === 'object' && !Array.isArray(base)
  && Object.entries(base).every(([k, v]) => CLAVE_BASE.test(k) && (v === null || typeof v === 'string'));

// base, todo junto en un objeto:
//   - lo que el GET del mes dio en `dias[].base` para CADA fecha que tocan los cambios de un día;
//   - por cada cambio de la semana o de un ajuste, su clave (claveVersion) con la id de la
//     versión que se ve en `semana` (su `claveBase`), o nada/null si esa versión no existía.
// Si algo cambió desde entonces, 409.
export async function handleGuardar(request, env, deps) {
  const { acceso, respuesta } = await entrar(request, env, deps, 'POST');
  if (!acceso) return respuesta;
  const { cambios, base = {} } = await readJson(request);
  const error = errorDeCambios(cambios, deps);
  if (error) return bad(400, error);
  if (!baseValida(base)) return bad(400, 'Datos inválidos');
  try {
    // Las citas fuera se recalculan ahora, no se confían a la última simulación.
    const { fuera } = await simularCambios(deps, cambios);
    const res = await guardarCambios(deps.db, { cambios, base, por: acceso.email, ahora: deps.ahora() });
    if (!res.ok) return bad(409, MSJ_CAMBIADO);
    // El aviso en Google, en segundo plano: no se espera y un fallo no toca el guardado.
    if (res.lote) programarAvisos(deps);
    return json(200, { ok: true, lote: res.lote, fuera: res.lote ? fuera : [] });
  } catch (e) {
    console.error('disponibilidad/guardar', e);
    return bad(503, MSJ_GUARDAR);
  }
}

// ─── Deshacer e historial ───

export async function handleDeshacer(request, env, deps) {
  const { acceso, respuesta } = await entrar(request, env, deps, 'POST');
  if (!acceso) return respuesta;
  const { lote } = await readJson(request);
  if (typeof lote !== 'string' || !lote) return bad(400, 'Datos inválidos');
  try {
    const res = await deshacerLote(deps.db, { lote, por: acceso.email, ahora: deps.ahora() });
    if (res.ok) {
      programarAvisos(deps);
      return json(200, { ok: true });
    }
    if (res.motivo === 'migracion') return bad(409, MSJ_MIGRACION);
    return res.motivo === 'reemplazado' ? bad(409, MSJ_REEMPLAZADO) : bad(404, MSJ_NO_EXISTE);
  } catch (e) {
    console.error('disponibilidad/deshacer', e);
    return bad(503, 'No pudimos deshacer el cambio. Intenta en un momento.');
  }
}

// Quién hizo cada cambio, para el historial y «Último cambio: Romi»: el nombre que tiene en
// /panel/usuarios/ (equipo_usuarios). Los súper usuarios y fijos vienen de secretos y no tienen
// nombre guardado: lo de antes de la @, con mayúscula. La tabla es corta: se lee entera.
export const nombreDeCorreo = (correo) => {
  const t = String(correo).split('@')[0];
  return t ? `${t[0].toUpperCase()}${t.slice(1)}` : String(correo);
};
async function nombresDelEquipo(db) {
  const { results } = await db.prepare('SELECT email, nombre FROM equipo_usuarios').all();
  const mapa = new Map(results.map((r) => [r.email, r.nombre]));
  return (correo) => (correo == null ? null : mapa.get(String(correo).trim().toLowerCase()) ?? nombreDeCorreo(correo));
}

const entero = (texto, min, max) => (/^\d+$/.test(texto) && Number(texto) >= min && Number(texto) <= max ? Number(texto) : null);

export async function handleHistorial(request, env, deps) {
  const { acceso, respuesta } = await entrar(request, env, deps, 'GET');
  if (!acceso) return respuesta;
  const q = new URL(request.url).searchParams;
  const antes = q.has('antes') ? entero(q.get('antes'), 1, Number.MAX_SAFE_INTEGER) : undefined;
  const limite = q.has('limite') ? entero(q.get('limite'), 1, HISTORIAL_MAX) : HISTORIAL_LIMITE;
  if (antes === null || limite === null) return bad(400, 'Datos inválidos');
  try {
    const [lotes, nombre] = await Promise.all([historial(deps.db, { antes: antes ?? null, limite }), nombresDelEquipo(deps.db)]);
    return json(200, {
      ok: true,
      cambios: lotes.map((l) => ({
        lote: l.lote, orden: l.orden, por: l.por, porNombre: nombre(l.por), en: l.en, frase: fraseDeLote(l.cambios, deps.nutricionistas),
        deshecho: l.deshecho, deshechoPor: l.deshechoPor, deshechoPorNombre: nombre(l.deshechoPor), deshechoEn: l.deshechoEn,
      })),
      // Para la página siguiente: ?antes=<siguiente>. null si no hay más.
      siguiente: lotes.length === limite ? lotes.at(-1).orden : null,
    });
  } catch (e) {
    console.error('disponibilidad/historial', e);
    return bad(503, MSJ_LEER);
  }
}

// ─── Migración de los eventos de Google (spec 2026-11-27, «Puesta en marcha», R31 y R32) ───
//
// Una sola vez, solo un súper usuario. Mira de hoy a hoy + 400 días.
//   { aplicar: false }          -> la lista para aprobar y su `huella`. No escribe nada.
//   { aplicar: true, huella }   -> si la lista sigue siendo esa: guarda los cambios y apaga
//     las palabras clave (un solo lote, «migracion-<fecha>»), y recién entonces borra de
//     Google los eventos convertidos, de a MAX_BORRADOS_POR_CORRIDA. Si quedan o alguno
//     falla, se vuelve a pedir la lista y a aplicarla: lo ya guardado no se repite.
//     Solo donde el panel puede escribir en el calendario (DISPONIBILIDAD_CALENDARIO y un
//     pedido que llegó a www.ajlnutricion.com o ajlnutricion.com: calendarioDeEnv).
// En ningún momento la web vende un día que hoy está bloqueado: con las palabras clave
// apagadas, un evento sin borrar ya no cuenta, y los cambios ya están guardados.
const MSJ_LISTA_CAMBIO = 'La lista cambió desde que la revisaste (alguien tocó el calendario o el panel). '
  + 'Vuelve a pedirla con «aplicar: false», revísala y aplica esa.';
const MSJ_HUELLA = 'Falta la huella de la lista que aprobaste: primero pídela con «aplicar: false».';
// La versión de prueba (y una copia local) usa el mismo calendario con otra base: aplicar allí
// borraría eventos reales.
const MSJ_SIN_CALENDARIO = 'Aquí no se puede aplicar la migración: esta versión no escribe en el calendario '
  + '(es la de prueba o una copia local, no se abrió desde www.ajlnutricion.com, o falta DISPONIBILIDAD_CALENDARIO en producción). '
  + 'Solo se puede pedir la lista, con «aplicar: false». '
  + 'No se guardó ni se borró nada.';

async function soloAdmin(request, env, deps) {
  const { acceso, respuesta } = await entrar(request, env, deps, 'POST');
  if (!acceso) return { respuesta };
  if (!acceso.admin) return { respuesta: bad(403, 'La migración es solo para súper usuarios.') };
  return { acceso };
}

async function leerPlan(deps, { conFrases = true } = {}) {
  const desde = fechaLima(deps.ahora());
  const hasta = sumarDias(desde, DIAS_MIGRACION);
  const finUtc = inicioUtc(sumarDias(hasta, 1), 0);
  // Además, lo que hay después de los 400 días (series enteras): un evento con palabras
  // clave ahí dejaría de contar al apagarlas (frena la migración).
  const [eventos, despues, config] = await Promise.all([
    deps.google.listarParaMigrar(inicioUtc(desde, 0), finUtc),
    deps.google.listarDespues(finUtc, { maxPaginas: 3 }),
    cargarConfig(deps.db, { desde, hasta }),
  ]);
  const plan = planMigracion({ eventos, despues, config, nutricionistas: deps.nutricionistas, desde, hasta, conFrases });
  return { plan, config, huella: await huellaDe(plan) };
}

const borrables = (plan) => plan.eventos.filter((it) => it.borrar && sePuedeBorrar(it.ev, plan.desde));

function vistaDelPlan(plan, huella) {
  const aBorrar = borrables(plan).length;
  return {
    desde: plan.desde, hasta: plan.hasta, huella,
    eventos: plan.eventos.map(({ eventoId, titulo, todoElDia, desde, hasta, horas, fechas, cambios, seVuelve, accion, borrar, motivo }) => ({
      eventoId, titulo, todoElDia, desde, hasta, horas: horas ?? null, fechas, cambios, seVuelve, accion, borrar, motivo,
    })),
    cambios: plan.cambios.length, apagarPalabrasClave: plan.apagar, frases: plan.frases, problemas: plan.problemas,
    aBorrar,
    corridas: Math.max(1, Math.ceil(aBorrar / MAX_BORRADOS_POR_CORRIDA)),
  };
}

export async function handleMigrar(request, env, deps) {
  const { acceso, respuesta } = await soloAdmin(request, env, deps);
  if (!acceso) return respuesta;
  const { aplicar, huella: aprobada } = await readJson(request);
  if (typeof aplicar !== 'boolean') return bad(400, 'Falta «aplicar»: false para ver la lista, true para aplicarla.');
  if (aplicar && !escribeCalendario(deps)) return bad(403, MSJ_SIN_CALENDARIO);
  if (aplicar && (typeof aprobada !== 'string' || !/^[0-9a-f]{64}$/.test(aprobada))) return bad(400, MSJ_HUELLA);

  let leido;
  try {
    // Al aplicar no hacen falta las frases: menos CPU (plan gratis de Workers, 10 ms).
    leido = await leerPlan(deps, { conFrases: !aplicar });
  } catch (e) {
    console.error('disponibilidad/migrar', e);
    return bad(503, 'No pudimos leer el calendario o la disponibilidad. Intenta en un momento.');
  }
  const { plan, config, huella } = leido;
  if (!aplicar) return json(200, { ok: true, aplicado: false, ...vistaDelPlan(plan, huella) });

  if (huella !== aprobada) return bad(409, MSJ_LISTA_CAMBIO);
  if (plan.problemas.length) {
    return json(422, { ok: false, error: 'Hay eventos que no se pueden pasar al panel sin cambiar lo que se vende. Nada se guardó ni se borró.',
      problemas: plan.problemas });
  }

  // 1. Cambios y palabras clave apagadas, en un solo lote: o todo o nada.
  let lote = null;
  const cambios = plan.apagar ? [...plan.cambios, ajusteApagar(plan.desde)] : plan.cambios;
  if (cambios.length) {
    const fechas = [...new Set(plan.cambios.map((c) => c.fecha))];
    const base = { ...baseDe(config.dias, fechas) };
    if (plan.apagar) {
      base[`ajuste|palabras_clave|${plan.desde}`] = config.ajustes
        .find((a) => a.clave === 'palabras_clave' && a.vale_desde === plan.desde)?.id ?? null;
    }
    try {
      const res = await guardarCambios(deps.db, { cambios, base, por: acceso.email, ahora: deps.ahora(),
        prefijoLote: `${PREFIJO_LOTE_MIGRACION}-${plan.desde}` });
      if (!res.ok) return bad(409, MSJ_LISTA_CAMBIO);
      lote = res.lote;
    } catch (e) {
      console.error('disponibilidad/migrar/guardar', e);
      return bad(503, 'No pudimos guardar los cambios. No se borró nada de Google. Intenta en un momento.');
    }
  }

  // 2. Recién ahora, los eventos convertidos, de a pocos. Un fallo no deshace lo guardado:
  // ese evento ya no cuenta y se reintenta en la próxima corrida.
  const pendientes = borrables(plan);
  const borrados = [];
  const fallidos = [];
  for (const it of pendientes.slice(0, MAX_BORRADOS_POR_CORRIDA)) {
    try {
      // Solo si sigue como en la lista (If-Match): si alguien lo cambió, no se borra.
      const r = await deps.google.eliminarEvento(it.eventoId, { avisar: false, etag: it.etag });
      if (r === 'cambiado') {
        fallidos.push({ eventoId: it.eventoId, titulo: it.titulo,
          error: 'Alguien lo cambió en Google desde la lista: no se borró. Vuelve a pedir la lista.' });
        continue;
      }
      borrados.push({ eventoId: it.eventoId, titulo: it.titulo, resultado: r });
    } catch (e) {
      console.error('disponibilidad/migrar/borrar', it.eventoId, e);
      fallidos.push({ eventoId: it.eventoId, titulo: it.titulo, error: 'Google no dejó borrarlo. Se reintenta en la próxima corrida.' });
      // Dos fallos son Google caído: se para y se reintenta después.
      if (fallidos.length >= 2) break;
    }
  }
  if (lote) programarAvisos(deps);
  const quedan = pendientes.length - borrados.length;
  return json(200, {
    ok: true, aplicado: true, lote, apagadasAhora: plan.apagar,
    guardados: plan.cambios.length, borrados, fallidos, quedan,
    mensaje: quedan
      ? `Guardado. Quedan ${quedan} eventos por borrar de Google: la web ya vende lo mismo con o sin ellos. `
        + 'Vuelve a pedir la lista y aplícala otra vez para terminar.'
      : 'Guardado. Ya está en la web.',
  });
}
