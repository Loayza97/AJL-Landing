// Los editores de «Todas las semanas» de la pestaña «Disponibilidad» (spec
// 2026-11-27, «Otros estados» A y «Cómo se combinan»): lo que no es DOM. Puro y
// para el navegador (lo importa src/scripts/panel-disp-semana*.js).
//   - la semana tipo de una nutri: una fila por día de la semana, con tramos,
//     modalidad y «Se repite» (cada semana o cada dos semanas desde una fecha);
//   - el consultorio: su horario por día (un solo tramo o cerrado), el almuerzo
//     y los cuatro topes.
// Lo que se edita vale desde «Vale desde»: lo de antes de esa fecha es la versión
// que manda ese día (semana del GET del mes: la vigente hoy y las programadas).
// Solo los días y los ajustes que cambian van en el lote.
import { diaSemana, diasEntre, sumarDias } from './tiempo.mjs';
import { claveVersion, fechaConMes, horaTexto } from './cambios-disponibilidad.mjs';

export const ORDEN_DIAS = [1, 2, 3, 4, 5, 6, 0]; // de lunes a domingo
export const DIAS_CORTOS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
export const TOPES = ['tope_equipo_semana', 'tope_equipo_sabado', 'tope_nutri_semana', 'tope_nutri_sabado'];
export const NOMBRE_TOPE = {
  tope_equipo_semana: 'Tope del equipo, de lunes a viernes',
  tope_equipo_sabado: 'Tope del equipo, los sábados',
  tope_nutri_semana: 'Tope de cada nutri, de lunes a viernes',
  tope_nutri_sabado: 'Tope de cada nutri, los sábados',
};
const PASO = 30;
const SIN_CONSULTORIO = [540, 1080]; // 9 a 18: solo el punto de partida de un tramo nuevo
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const copia = (tramos) => tramos.map((t) => [...t]);
const ordenar = (tramos) => copia(tramos).sort((a, b) => a[0] - b[0]);
const mismo = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export const rangoTexto = ([d, h]) => `${horaTexto(d)}–${horaTexto(h)}`;
export const MODALIDAD_CORTA = { ambas: 'presencial y video', video: 'solo video', presencial: 'solo presencial' };

// De las versiones (semana.porNutri[id], semana.consultorio o semana.ajustes de una
// clave), la que manda en `fecha`: el «vale desde» más reciente que no la pasa.
const masReciente = (filas, fecha) => filas.filter((v) => v.valeDesde <= fecha)
  .reduce((m, v) => (!m || v.valeDesde > m.valeDesde ? v : m), null);
export const versionEn = (filas = [], dia, fecha) => masReciente(filas.filter((v) => v.dia === dia), fecha);
export const ajusteEn = (ajustes = [], clave, fecha) => masReciente(ajustes.filter((a) => a.clave === clave), fecha);

// Las versiones de ese día de la semana que empiezan después de hoy (ya programadas).
export const programadas = (filas = [], dia, hoy) => filas.filter((v) => v.dia === dia && v.valeDesde > hoy)
  .sort((a, b) => a.valeDesde.localeCompare(b.valeDesde));
export const ajustesProgramados = (ajustes = [], clave, hoy) => ajustes.filter((a) => a.clave === clave && a.valeDesde > hoy)
  .sort((a, b) => a.valeDesde.localeCompare(b.valeDesde));

// ─── Semana tipo de una nutri ───

// Lo que vale ese día de la semana en `fecha`: { tramos, modalidad, cadaDosSemanas }.
// Sin versión, no viene.
export function originalDeNutri(filas, dia, fecha) {
  const v = versionEn(filas, dia, fecha);
  return {
    tramos: copia(v?.tramos ?? []),
    modalidad: v?.modalidad ?? 'ambas',
    cadaDosSemanas: v?.tramos?.length ? v.cadaDosSemanas ?? null : null,
  };
}

// ¿La fila (ya mezclada) dice otra cosa que lo que vale? Sin tramos, «no viene» es igual
// a cualquier otro «no viene» (la modalidad y la alternancia no cuentan).
export function filaCambiada(ed, orig) {
  if (!ed) return false;
  const a = ordenar(ed.tramos);
  const b = ordenar(orig.tramos);
  if (!a.length && !b.length) return false;
  if (!mismo(a, b)) return true;
  return ed.modalidad !== orig.modalidad || (ed.cadaDosSemanas ?? null) !== (orig.cadaDosSemanas ?? null);
}

// ─── Lo editado se guarda campo por campo ───
// Una fila de nutri editada es un parche: solo los campos que la persona tocó.
//   { tramos?: { base, valor, tocados, estructura? }, modalidad?, cadaDosSemanas? }
// `tramos.base` es la lista que valía cuando se editó; `tocados`, las horas que la persona
// tocó («i,j»: tramo i, 0 desde / 1 hasta), que se acumulan aunque una coincida con la de otra
// fecha; `estructura`, que quitó o agregó un tramo. Al cambiar «Vale desde», el parche se
// mezcla sobre lo que vale en la nueva fecha: lo no tocado sale de esa versión (nunca de otra).

// Las horas en que `valor` difiere de `base` (mismo número de tramos), como «i,j».
const distintas = (base, valor) => {
  const b = ordenar(base);
  const fuera = [];
  if (b.length !== valor.length) return fuera;
  valor.forEach((t, i) => t.forEach((x, j) => { if (x !== b[i][j]) fuera.push(`${i},${j}`); }));
  return fuera;
};

// Los tramos editados sobre los de `orig`:
//   - «no viene» (lista vacía) sigue siendo «no viene»;
//   - si `orig` es la lista sobre la que se editó, la lista editada;
//   - con el mismo número de tramos y sin quitar ni agregar ninguno, cada hora tocada sobre
//     la de `orig` (las otras, de `orig`);
//   - si no (se quitó o agregó un tramo, aunque después queden tantos como antes, y la otra
//     versión tiene otros), no se puede mezclar: ok false.
export function mezclarTramos(p, orig) {
  if (!p) return { tramos: copia(orig), ok: true };
  const { base, valor } = p;
  if (!valor.length) return { tramos: [], ok: true };
  if (mismo(ordenar(base), ordenar(orig))) return { tramos: copia(valor), ok: true };
  if (!p.estructura && base.length === valor.length && base.length === orig.length) {
    const tocados = new Set(p.tocados ?? distintas(base, valor));
    const o = ordenar(orig);
    return { tramos: valor.map((t, i) => t.map((x, j) => (tocados.has(`${i},${j}`) ? x : o[i][j]))), ok: true };
  }
  return { tramos: copia(orig), ok: false };
}

// La fila que se ve y se manda: el parche sobre lo que vale en «Vale desde».
export function filaNutriEditada(p, orig) {
  if (!p) return { fila: orig, ok: true };
  const t = mezclarTramos(p.tramos, orig.tramos);
  const modalidad = 'modalidad' in p ? p.modalidad : orig.modalidad;
  const cada = 'cadaDosSemanas' in p ? p.cadaDosSemanas : orig.cadaDosSemanas;
  return { fila: { tramos: t.tramos, modalidad, cadaDosSemanas: t.tramos.length ? cada ?? null : null }, ok: t.ok };
}

// El parche después de tocar `campos` ({ tramos } | { modalidad } | { cadaDosSemanas }), con lo
// que vale ahora en `orig`. Un campo que vuelve a lo que vale deja de estar tocado. null: nada tocado.
// `como` (desde el editor): { tocado: [i, j] } al cambiar una hora, { estructura: true } al
// quitar o agregar un tramo.
export function editarFilaNutri(p, orig, campos, como = {}) {
  const n = { ...(p ?? {}) };
  if ('tramos' in campos) {
    if (mismo(ordenar(campos.tramos), ordenar(orig.tramos))) delete n.tramos;
    else {
      const antes = p?.tramos;
      const tocados = new Set([...(antes?.tocados ?? []), ...distintas(orig.tramos, campos.tramos)]);
      if (como.tocado) tocados.add(como.tocado.join(','));
      n.tramos = { base: copia(orig.tramos), valor: copia(campos.tramos), tocados: [...tocados].sort() };
      if (antes?.estructura || como.estructura) n.tramos.estructura = true;
    }
  }
  for (const k of ['modalidad', 'cadaDosSemanas']) {
    if (!(k in campos)) continue;
    if ((campos[k] ?? null) === (orig[k] ?? null)) delete n[k]; else n[k] = campos[k];
  }
  return Object.keys(n).length ? n : null;
}

// Al cambiar «Vale desde»: los tramos que ya no se pueden mezclar se descartan (el resto del
// parche queda). `sinEfecto`: los días con modalidad o «se repite» tocados (y los tramos no)
// en que, desde esa fecha, no viene: lo tocado se queda, pero no cambia nada (se dice).
//   -> { ediciones, descartados: [dia], sinEfecto: [dia] }
export function rebasarNutri(ediciones, filas, valeDesde) {
  const nuevas = new Map();
  const descartados = [];
  const sinEfecto = [];
  for (const [dia, p] of ediciones) {
    const orig = originalDeNutri(filas, dia, valeDesde);
    const { ok } = filaNutriEditada(p, orig);
    const q = { ...p };
    if (!ok) { delete q.tramos; descartados.push(dia); }
    else if (!q.tramos && ('modalidad' in q || 'cadaDosSemanas' in q) && !orig.tramos.length) sinEfecto.push(dia);
    if (Object.keys(q).length) nuevas.set(dia, q);
  }
  return { ediciones: nuevas, descartados, sinEfecto };
}

// Los `semana-nutri` del lote: uno por día que cambió, de lunes a domingo.
//   ediciones: Map dia -> parche (solo los días tocados).
export function cambiosDeSemanaNutri({ id, valeDesde, ediciones, filas }) {
  const cambios = [];
  for (const dia of ORDEN_DIAS) {
    const p = ediciones.get(dia);
    if (!p) continue;
    const orig = originalDeNutri(filas, dia, valeDesde);
    const { fila } = filaNutriEditada(p, orig);
    if (!filaCambiada(fila, orig)) continue;
    const tramos = ordenar(fila.tramos);
    cambios.push({
      tipo: 'semana-nutri', nutricionistaId: id, dia, valeDesde, tramos,
      modalidad: fila.modalidad ?? 'ambas', cadaDosSemanas: tramos.length ? fila.cadaDosSemanas ?? null : null,
    });
  }
  return cambios;
}

// Un tramo nuevo: el horario del consultorio ese día de la semana, o 9 a 18.
export function tramoNuevo(consultorio, dia, fecha) {
  const t = versionEn(consultorio, dia, fecha)?.tramos?.[0];
  return t ? [...t] : [...SIN_CONSULTORIO];
}
// «+ otro tramo»: una hora después del último, de hasta dos horas. null si ya no cabe ninguno
// antes de las 24:00 (el botón no se muestra).
export function otroTramo(tramos) {
  const fin = Math.max(0, ...tramos.map((t) => t[1]));
  const desde = tramos.length ? fin + 60 : 900;
  if (desde + PASO > 1440) return null;
  return [desde, Math.min(desde + 120, 1440)];
}

// ─── Alternancia: «Cada dos semanas, desde …» ───

// Las fechas de ese día de la semana desde `desde` (incluida).
function delDia(dia, desde) {
  const resto = ((dia - diaSemana(desde)) % 7 + 7) % 7;
  return sumarDias(desde, resto);
}
const mismaFase = (a, b) => Math.abs(diasEntre(a, b)) % 14 === 0;

// Las opciones de «Se repite»: cada semana, la alternancia que tiene (aunque sea vieja)
// y las otras semanas posibles. Todas las fechas caen ese día de la semana (la API
// rechaza otras). Valor 'cada' o la fecha.
export function opcionesAlternancia({ dia, actual = null, desde }) {
  const nombre = (f) => `Cada dos semanas, desde el ${fechaConMes(f)}`;
  const opciones = [{ valor: 'cada', texto: 'Cada semana' }];
  const valido = Boolean(actual) && diaSemana(actual) === dia;
  // La que tiene va siempre, aunque sea vieja (y aunque no cayera ese día: la API lo diría).
  if (actual) opciones.push({ valor: actual, texto: nombre(actual) });
  const primera = delDia(dia, desde);
  for (const f of [primera, sumarDias(primera, 7)]) {
    if (valido && mismaFase(f, actual)) continue;
    if (!opciones.some((o) => o.valor === f)) opciones.push({ valor: f, texto: nombre(f) });
  }
  return opciones;
}

// Las próximas `n` fechas en que le toca, desde `desde`.
export function proximasFechas({ dia, cadaDosSemanas = null, desde, n = 2 }) {
  let f = delDia(dia, desde);
  if (cadaDosSemanas && !mismaFase(f, cadaDosSemanas)) f = sumarDias(f, 7);
  const paso = cadaDosSemanas ? 14 : 7;
  return Array.from({ length: n }, (_, i) => sumarDias(f, i * paso));
}

// «próximas: 9 y 23-dic» o «próximas: 30-dic y 13-ene».
export function textoProximas(fechas) {
  const dm = (f) => `${Number(f.slice(8, 10))}-${MESES[Number(f.slice(5, 7)) - 1]}`;
  const d = (f) => String(Number(f.slice(8, 10)));
  const mismoMes = fechas.every((f) => f.slice(0, 7) === fechas[0].slice(0, 7));
  const partes = fechas.map((f, i) => (mismoMes && i < fechas.length - 1 ? d(f) : dm(f)));
  return `próximas: ${partes.length < 2 ? partes.join('') : `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}`}`;
}

// ─── «Vale desde» ───

// Desde hoy (nunca antes) y por `dias` días, más las fechas que ya tienen algo
// programado aunque caigan después (para poder corregirlo) y la elegida.
export function fechasValeDesde(hoy, { dias = 120, extra = [] } = {}) {
  const fechas = new Set();
  for (let i = 0; i < dias; i += 1) fechas.add(sumarDias(hoy, i));
  for (const f of extra) if (f && f >= hoy) fechas.add(f);
  return [...fechas].sort();
}

// ─── El consultorio, el almuerzo y los topes ───

// Lo que vale en `fecha`: { dias: { [dia]: tramo | null }, almuerzo, topes: { [clave]: min } }.
export function originalesConsultorio(semana, fecha) {
  const dias = {};
  for (const dia of ORDEN_DIAS) dias[dia] = versionEn(semana.consultorio, dia, fecha)?.tramos?.[0] ?? null;
  const valor = (clave) => ajusteEn(semana.ajustes, clave, fecha)?.valor ?? null;
  return { dias, almuerzo: valor('almuerzo'), topes: Object.fromEntries(TOPES.map((c) => [c, valor(c)])) };
}

// Un tramo solo (el consultorio de un día o el almuerzo), editado como parche { base, valor }:
// valor null es «cerrado» / «sin bloquear». Sobre lo que vale en otra fecha:
//   - cerrar (o no bloquear) sigue siendo eso;
//   - si `orig` es el de cuando se editó, el editado;
//   - si los dos tienen horario, cada hora tocada sobre la de `orig`;
//   - si no (se abrió un día cerrado y en la otra fecha abre a otra hora, o se cerró en la otra
//     fecha), no se puede mezclar: ok false.
// `tocados` (0 abre / 1 cierra) son las horas que la persona tocó, acumuladas: una que coincide
// con la de otra fecha no se pierde al volver.
export function mezclarUno(p, orig) {
  if (!p) return { valor: orig ? [...orig] : null, ok: true };
  if (!p.valor) return { valor: null, ok: true };
  if (mismo(p.base ?? null, orig ?? null)) return { valor: [...p.valor], ok: true };
  if (p.base && orig) {
    const tocados = new Set(p.tocados ?? p.valor.map((x, j) => (x !== p.base[j] ? j : null)).filter((j) => j !== null));
    return { valor: p.valor.map((x, j) => (tocados.has(j) ? x : orig[j])), ok: true };
  }
  return { valor: orig ? [...orig] : null, ok: false };
}
// El parche al elegir `valor` cuando vale `orig` (null si vuelve a lo que vale). `antes`: el
// parche que había; `tocado`: la hora que se cambió (0 o 1), desde el editor.
export function editarUno(orig, valor, { antes = null, tocado = null } = {}) {
  if (mismo(valor ?? null, orig ?? null)) return null;
  const p = { base: orig ? [...orig] : null, valor: valor ? [...valor] : null };
  if (orig && valor) {
    const tocados = new Set([...(antes?.tocados ?? []), ...valor.map((x, j) => (x !== orig[j] ? j : null)).filter((j) => j !== null)]);
    if (tocado !== null) tocados.add(tocado);
    p.tocados = [...tocados].sort();
  }
  return p;
}

// Los cambios del consultorio: los días que cambiaron (`semana-consultorio`) y los
// ajustes que cambiaron (`ajuste`), con el mismo «vale desde».
//   ed: { dias: Map dia -> parche, almuerzo?: parche, topes: { clave: min } } (solo lo tocado:
//   un tope es un valor elegido, vale tal cual en cualquier fecha)
export function cambiosDeConsultorio({ valeDesde, semana, ed }) {
  const orig = originalesConsultorio(semana, valeDesde);
  const cambios = [];
  for (const dia of ORDEN_DIAS) {
    const p = ed.dias.get(dia);
    if (!p) continue;
    const { valor } = mezclarUno(p, orig.dias[dia]);
    if (mismo(valor, orig.dias[dia])) continue;
    cambios.push({ tipo: 'semana-consultorio', dia, valeDesde, tramos: valor ? [[...valor]] : [] });
  }
  if (ed.almuerzo) {
    const { valor } = mezclarUno(ed.almuerzo, orig.almuerzo);
    if (!mismo(valor, orig.almuerzo)) cambios.push({ tipo: 'ajuste', clave: 'almuerzo', valor, valeDesde });
  }
  for (const clave of TOPES) {
    const v = ed.topes?.[clave];
    if (v !== undefined && v !== orig.topes[clave]) cambios.push({ tipo: 'ajuste', clave, valor: v, valeDesde });
  }
  return cambios;
}

// Al cambiar «Vale desde»: los días (y el almuerzo) que ya no se pueden mezclar se descartan.
//   -> { dias, almuerzo, descartados: [dia | 'almuerzo'] }
export function rebasarConsultorio(ed, semana, valeDesde) {
  const orig = originalesConsultorio(semana, valeDesde);
  const dias = new Map();
  const descartados = [];
  for (const [dia, p] of ed.dias) {
    if (mezclarUno(p, orig.dias[dia]).ok) dias.set(dia, p); else descartados.push(dia);
  }
  let { almuerzo } = ed;
  if (almuerzo && !mezclarUno(almuerzo, orig.almuerzo).ok) { almuerzo = undefined; descartados.push('almuerzo'); }
  return { dias, almuerzo, descartados };
}

// La lista de un tope: de 0,5 a 12 h de 30 en 30, con el elegido y el que vale aunque no estén.
export function topesDeLista(...actuales) {
  const valores = new Set(Array.from({ length: 24 }, (_, i) => (i + 1) * PASO));
  for (const v of actuales) if (Number.isInteger(v)) valores.add(v);
  return [...valores].sort((a, b) => a - b);
}

// ─── La base del lote ───

// Para cada cambio de la semana o de un ajuste, la id de la versión con su misma
// clave en lo que se leyó (semana del GET del mes), o null si es nueva. Si otra
// persona guardó esa versión después, guardar responde 409.
export function baseDeSemana(cambios, semana) {
  const base = {};
  const todas = [...(semana.consultorio ?? []), ...(semana.ajustes ?? []), ...Object.values(semana.porNutri ?? {}).flat()];
  for (const c of cambios) {
    const clave = claveVersion(c);
    if (!clave) continue;
    base[clave] = todas.find((v) => v.claveBase === clave)?.id ?? null;
  }
  return base;
}
