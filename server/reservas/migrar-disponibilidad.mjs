// Migración de una sola vez (spec 2026-11-27, «Puesta en marcha», pasos 3 y 4):
// los eventos de Google que hoy sacan o cierran días pasan a cambios de un día
// del panel, y la web deja de leer las palabras clave de día completo.
// Puro: recibe los eventos (eventoParaMigrar de google.mjs), la configuración
// (cargarConfig) y el equipo, y devuelve la lista que Alejandro aprueba y los
// cambios que se guardan. Escribir y borrar lo hace handleMigrar.
//
// Lo que se pasa:
//   - Los eventos de día completo con palabras clave, leídos EXACTAMENTE como el
//     motor (ausenciasDelDia): «feriado»/«cerrado» → día cerrado; «solo virtual»
//     → solo por video (o no viene, si ese día solo atiende presencial); el
//     nombre de una nutri sin «viene» → no viene. «Nico viene» no hace nada.
//   - Los eventos con hora que dicen «bloqueo», no nombran a nadie y tapan todo
//     el horario del consultorio de ese día (R31) → día cerrado. Un día sin
//     consultorio (domingo, o cerrado en el panel) no se toca: si después se abre,
//     el bloqueo tiene que seguir ahí. Cualquier otro evento con hora se queda en
//     Google y sigue bloqueando como hoy.
//
// Lo que frena la migración entera (con las palabras clave apagadas dejaría de
// contar y la web vendería esos días): un evento con palabras clave que se repite
// en Google, que sigue o que está después de hoy + 400 días, o una fecha que no
// se puede pasar al panel con las mismas horas.
//
// La garantía (R5): para cada fecha que toca la migración, las horas que vende
// el motor son idénticas antes (como está hoy), a mitad de camino (cambios
// guardados y palabras clave apagadas, eventos sin borrar) y al final (eventos
// borrados). Se comprueba aquí mismo, nutri por nutri y modalidad por modalidad:
// con los tramos que el motor usa (libresDeNutri) y, si eso no alcanza para
// decidirlo, con horasLibres. Un evento con hora que no pasa la prueba no se
// convierte; una fecha de día completo que no la pasa frena la migración.
import { ausenciasDelDia, bloqueosEntre, horasLibres, libresDeNutri, normalizar } from './disponibilidad.mjs';
import { resolverDia } from './config-disponibilidad.mjs';
import { planear, frasesDe, fechaConMes, horaTexto } from './cambios-disponibilidad.mjs';
import { fechaLima, inicioUtcMin, sumarDias, diasEntre } from './tiempo.mjs';

// Lo que mira: de hoy a hoy + 400 días (R1, el mismo límite que el panel).
export const DIAS_MIGRACION = 400;
// Borrados de Google por llamada. Subpedidos de una invocación: el token (1), la lista
// del rango (listarParaMigrar, 1 por página), lo de después de los 400 días
// (listarDespues, hasta 3 páginas), estos borrados (20) y los avisos que se programan
// después (sincronizarAvisos, hasta MAX_GOOGLE_POR_CORRIDA = 18): unos 43, bajo los 50
// del plan gratis.
export const MAX_BORRADOS_POR_CORRIDA = 20;
// Cambios de un día por lote: uno por fecha y nutri; muy por encima de lo que hay.
export const MAX_CAMBIOS_MIGRACION = 400;

const MIN_MS = 60 * 1000;
// Duraciones y pasos con que se compara: los de la web (60/60), los links de 30 min
// (30/30) y, por si acaso, horas a y media y citas largas. Si con 30/30 no se vende
// nada, con las otras tampoco (empiezan en los mismos tramos y ocupan más).
const COMBOS = [[30, 30], [60, 60], [60, 30], [90, 30], [120, 60]];
const MODALIDADES = ['presencial', 'video'];

const rango = (desde, hasta) => Array.from({ length: diasEntre(desde, hasta) + 1 }, (_, i) => sumarDias(desde, i));
const inicioDe = (fecha) => Date.parse(inicioUtcMin(fecha, 0));
const esBloqueo = (titulo) => /(^|[^a-z0-9])bloqueo([^a-z0-9]|$)/.test(normalizar(titulo));
const esViene = (titulo) => /(^|[^a-z0-9])viene([^a-z0-9]|$)/.test(normalizar(titulo));

// Las fechas de Lima que toca un evento (de día completo: `hasta` no se cuenta).
function fechasDe(ev) {
  if (ev.todoElDia) return diasEntre(ev.desde, ev.hasta) > 0 ? rango(ev.desde, sumarDias(ev.hasta, -1)) : [];
  const ini = Date.parse(ev.desde);
  const fin = Date.parse(ev.hasta);
  if (!(fin > ini)) return [];
  const a = fechaLima(new Date(ini));
  const b = fechaLima(new Date(fin - 1));
  return a === b ? [a] : rango(a, b);
}

// Lo que el motor lee de un evento de día completo (sin importar la fecha: el título manda).
function efectoDe(ev, nutricionistas) {
  const e = ausenciasDelDia([{ ...ev, todoElDia: true, desde: '0000-01-01', hasta: '9999-12-31' }], '2000-01-01', nutricionistas);
  return { ...e, hay: e.cerrada || e.ausentes.size > 0 || e.soloVirtual.size > 0 };
}

// Por qué no se borra un evento de Google aunque se pase al panel (R7). null = se puede borrar.
function porQueNoSeBorra(ev, desde) {
  if (ev.panel) return 'es un aviso del panel';
  if (ev.propio || ev.reservaId) return 'es de una cita de la web';
  if (ev.invitados > 0) return 'tiene invitados';
  if (!ev.id) return 'Google no le dio id';
  if (ev.todoElDia ? ev.desde < desde : Date.parse(ev.desde) < inicioDe(desde)) return 'empezó antes de hoy y sus días pasados se quedan como están';
  return null;
}
export const sePuedeBorrar = (ev, desde) => porQueNoSeBorra(ev, desde) === null;

const ajusteApagar = (desde) => ({ tipo: 'ajuste', clave: 'palabras_clave', valor: false, valeDesde: desde });
const sinPrefijo = (frase) => frase.replace(/^Al guardar, /, '').replace(/^./, (x) => x.toUpperCase());

function horasDeEvento(ev) {
  const ini = new Date(ev.desde);
  const fin = new Date(ev.hasta);
  const min = (d) => (d.getTime() - inicioDe(fechaLima(d))) / MIN_MS;
  const a = fechaLima(ini);
  const b = fechaLima(fin);
  return a === b ? `el ${fechaConMes(a)} de ${horaTexto(min(ini))} a ${horaTexto(min(fin))}`
    : `del ${fechaConMes(a)} ${horaTexto(min(ini))} al ${fechaConMes(b)} ${horaTexto(min(fin))}`;
}

// ─── La comprobación de una fecha ───

// Las horas que el motor da a una nutri en una modalidad, sin citas ni topes ni «ahora».
// Si estas listas son iguales en dos estados, el motor da lo mismo con cualquier
// conjunto de citas: lo que cada nutri puede atender en cada hora no cambia, y las
// citas y los topes se aplican igual encima.
const lista = (fecha, dia, eventos, nutricionistas, id, modalidad, [duracionMin, pasoMin]) => horasLibres({
  fecha, modalidad, nutricionistas, eventos, reservas: [], ahora: new Date(0), dia,
  filtroNutricionista: id, desdeDias: -1e7, hastaDias: 1e7, duracionMin, pasoMin, sinTope: true,
}).map((x) => x.inicio).join(',');

// ¿Un evento con hora que la ocupa (bloqueosEntre: los mismos que cuenta el motor) tapa
// todos sus tramos de ese día? Entonces no vende nada, sin calcular hora por hora.
function tapadaPorEvento(fecha, libres, eventos, nutricionistas, id) {
  const ini = Date.parse(inicioUtcMin(fecha, Math.min(...libres.map((t) => t[0]))));
  const fin = Date.parse(inicioUtcMin(fecha, Math.max(...libres.map((t) => t[1]))));
  return bloqueosEntre(eventos, nutricionistas, ini, fin).some(({ ev, nutris }) => (nutris === null || nutris.includes(id))
    && Date.parse(ev.desde) <= ini && Date.parse(ev.hasta) >= fin);
}

// ¿Vende algo? Con 30/30 basta.
function vende(fecha, dia, eventos, nutricionistas, id, modalidad) {
  const libres = libresDeNutri(id, dia, modalidad);
  if (!libres.length || tapadaPorEvento(fecha, libres, eventos, nutricionistas, id)) return false;
  return lista(fecha, dia, eventos, nutricionistas, id, modalidad, COMBOS[0]) !== '';
}
const listas = (fecha, dia, eventos, nutricionistas, id, modalidad) => COMBOS
  .map((c) => lista(fecha, dia, eventos, nutricionistas, id, modalidad, c)).join('|');

// ¿Da el motor lo mismo antes y después en esta fecha?
//   antes: el día como está hoy (con su lectura real de las palabras clave) y todos los eventos.
//   despues: el día con los cambios y las palabras clave apagadas; con todos los eventos
//     (a mitad de camino) y sin los que se borran (al final).
//   borrar: los eventos CON HORA que se borran (los de día completo ya no cuentan después).
function mismasHoras({ fecha, antes, despues, eventos, borrar, nutricionistas }) {
  if (despues.palabrasClave) throw new Error('mismasHoras: el día de después todavía lee las palabras clave');
  const ef = ausenciasDelDia(eventos, fecha, nutricionistas, { palabrasClave: antes.palabrasClave });
  const sinBorrar = borrar.size ? eventos.filter((ev) => !borrar.has(ev)) : eventos;
  const topesIguales = antes.topeEquipoMin === despues.topeEquipoMin && antes.topeNutriMin === despues.topeNutriMin;
  const finales = borrar.size ? [eventos, sinBorrar] : [eventos];
  for (const n of nutricionistas) {
    for (const modalidad of MODALIDADES) {
      const libresAntes = libresDeNutri(n.id, antes, modalidad);
      const libresDespues = libresDeNutri(n.id, despues, modalidad);
      const tapada = ef.cerrada || ef.ausentes.has(n.id) || (modalidad === 'presencial' && ef.soloVirtual.has(n.id));
      // Antes no vende nada (las palabras clave la sacan o no tiene horario).
      if (tapada || !libresAntes.length) {
        if (!libresDespues.length) continue;
        if (finales.some((evs) => vende(fecha, despues, evs, nutricionistas, n.id, modalidad))) return false;
        continue;
      }
      // Mismos tramos, sin palabras clave que la saquen y con los mismos eventos: lo mismo.
      if (!borrar.size && topesIguales && JSON.stringify(libresAntes) === JSON.stringify(libresDespues)) continue;
      const vendeAntes = vende(fecha, antes, eventos, nutricionistas, n.id, modalidad);
      if (!vendeAntes) {
        if (!libresDespues.length) continue;
        if (finales.some((evs) => vende(fecha, despues, evs, nutricionistas, n.id, modalidad))) return false;
        continue;
      }
      if (!topesIguales) return false;
      const a = listas(fecha, antes, eventos, nutricionistas, n.id, modalidad);
      if (finales.some((evs) => listas(fecha, despues, evs, nutricionistas, n.id, modalidad) !== a)) return false;
    }
  }
  return true;
}

// Los cambios de un día que dicen lo mismo que esos eventos ese día, cada uno con
// los eventos que lo causan. Solo los que escriben algo (planear): un «cerrado» en un
// día ya cerrado, por ejemplo, no se lista.
//   claves: los eventos de día completo que se pasan; cierra: bloqueos con hora que se pasan.
function cambiosDelDia(fecha, config, dia, nutricionistas, claves, cierra) {
  const ef = ausenciasDelDia(claves, fecha, nutricionistas);
  const motivos = []; // { cambio, por: ids de eventos }
  const efecto = new Map(claves.map((ev) => [ev, efectoDe(ev, nutricionistas)]));
  const de = (filtro) => claves.filter((ev) => filtro(efecto.get(ev))).map((ev) => ev.id);
  if (ef.cerrada || cierra.length) {
    const cerrar = { tipo: 'dia-equipo', fecha, cerrado: true };
    const por = [...de((e) => e.cerrada), ...cierra.map((ev) => ev.id)];
    motivos.push({ cambio: cerrar, por });
    // Un día que ya estaba cerrado en el panel conserva sus «abrir solo para una nutri»
    // (planear solo los anula al pasar de abierto a cerrado): esas también dejan de vender.
    const despues = resolverDia(planear(config, [cerrar]).config, fecha);
    for (const n of nutricionistas) {
      if (despues.nutris[n.id]) motivos.push({ cambio: { tipo: 'dia-nutri', fecha, nutricionistaId: n.id, tramos: [] }, por });
    }
  } else {
    for (const n of nutricionistas) {
      const suyo = dia.nutris[n.id];
      if (!suyo) continue;
      if (ef.ausentes.has(n.id)) {
        motivos.push({ cambio: { tipo: 'dia-nutri', fecha, nutricionistaId: n.id, tramos: [] }, por: de((e) => e.ausentes.has(n.id)) });
      } else if (ef.soloVirtual.has(n.id) && suyo.modalidad !== 'video') {
        // 'ambas' pasa a solo video con sus mismas horas; 'presencial' (solo presencial) no atiende.
        const tramos = suyo.modalidad === 'ambas' ? suyo.tramos.map((t) => [...t]) : [];
        motivos.push({ cambio: { tipo: 'dia-nutri', fecha, nutricionistaId: n.id, tramos, ...(tramos.length ? { modalidad: 'video' } : {}) },
          por: de((e) => e.soloVirtual.has(n.id)) });
      }
    }
  }
  const { pasos } = planear(config, motivos.map((m) => m.cambio));
  return motivos.filter((_, i) => pasos[i].creadas.length || pasos[i].anuladas.length);
}

// ─── El plan ───

// La lista y los cambios.
//   eventos: los de Google de ese rango (eventoParaMigrar, con singleEvents).
//   despues: { eventos, completo } los que hay después de `hasta` (series enteras), o null.
//   -> {
//     desde, hasta,
//     eventos: [{ eventoId, titulo, todoElDia, desde, hasta, horas, fecha, fechas, cambios, seVuelve, accion, borrar, motivo, actualizado, etag }],
//       accion: 'convertir' (pasa al panel) | 'sin-efecto' (se queda en Google como está) | 'no-se-puede' (frena la migración)
//       hasta: último día (incluido) si es de día completo; la hora de fin si es con hora.
//     cambios: Cambio[] a guardar (sin el ajuste), apagar: hay que apagar las palabras clave,
//     frases: lo que hará el lote entero, problemas: textos de lo que frena la migración,
//   }
//   conFrases: false al aplicar: las frases son solo para leer la lista (no entran en la huella).
export function planMigracion({ eventos, config, nutricionistas, desde, hasta, despues = null, conFrases = true }) {
  const finRango = sumarDias(hasta, 1);
  const finRangoMs = inicioDe(finRango);
  const dias = new Map();
  const diaDe = (fecha) => {
    if (!dias.has(fecha)) dias.set(fecha, resolverDia(config, fecha));
    return dias.get(fecha);
  };
  const leeEn = (fecha) => diaDe(fecha).palabrasClave;
  const items = [];
  const nuevo = (ev, extra) => {
    const fechas = fechasDe(ev).filter((f) => f >= desde && f <= hasta);
    const it = {
      eventoId: ev.id ?? null, titulo: ev.titulo, todoElDia: ev.todoElDia,
      desde: ev.desde, hasta: ev.todoElDia ? sumarDias(ev.hasta, -1) : ev.hasta,
      fecha: fechas[0] ?? (ev.todoElDia ? ev.desde : fechaLima(new Date(ev.desde))), fechas,
      cambios: [], seVuelve: [], accion: 'sin-efecto', borrar: false, motivo: '',
      actualizado: ev.actualizado ?? null, etag: ev.etag ?? null, ...extra,
    };
    Object.defineProperty(it, 'ev', { value: ev, enumerable: false });
    items.push(it);
    return it;
  };
  const noSePuede = (ev, motivo) => nuevo(ev, { accion: 'no-se-puede', motivo });
  const apagadaDesde = (fecha) => config.ajustes.filter((a) => a.clave === 'palabras_clave' && a.vale_desde <= fecha)
    .reduce((mejor, a) => (!mejor || a.vale_desde > mejor.vale_desde ? a : mejor), null)?.vale_desde ?? fecha;
  const ignorado = (fecha) => `La web ya no lee las palabras clave desde el ${fechaConMes(apagadaDesde(fecha))}: este evento ya no cuenta `
    + 'y no se toca. Si debe contar, ponlo en el panel.';

  // ─── Día completo ───
  for (const ev of eventos.filter((e) => !e.panel && e.todoElDia && e.hasta > desde && e.desde <= hasta)) {
    const ef = efectoDe(ev, nutricionistas);
    if (!ef.hay) {
      nuevo(ev, { motivo: esViene(ev.titulo)
        ? '«viene» no saca a nadie: la web ya no lo leía. Se queda en Google.'
        : 'No tiene palabras clave ni nombres: no cambia lo que se vende. Se queda en Google.' });
      continue;
    }
    const fechas = fechasDe(ev).filter((f) => f >= desde && f <= hasta);
    const leidas = fechas.filter(leeEn);
    // Ya no se lee (otra corrida): si el panel ya dice lo mismo, era de la migración y
    // falta borrarlo; si no, es nuevo y la web no lo cuenta: se deja, sin quitar ventas.
    const sinLeer = fechas.filter((f) => !leeEn(f));
    if (sinLeer.length) {
      const pendiente = sinLeer.find((f) => cambiosDelDia(f, config, diaDe(f), nutricionistas, [ev], []).length);
      if (pendiente) { nuevo(ev, { motivo: ignorado(pendiente) }); continue; }
    }
    if (leidas.length && (ev.serie || ev.repite)) {
      noSePuede(ev, 'Se repite en Google: con las palabras clave apagadas, sus fechas siguientes dejarían de contar. '
        + 'Pásalo a la semana tipo en el panel (o a cambios de esos días) y borra la serie en Google; luego vuelve a pedir la lista.');
      continue;
    }
    if (leidas.length && ev.hasta > finRango) {
      noSePuede(ev, `Sigue después del ${fechaConMes(hasta)}-${hasta.slice(0, 4)}, hasta donde mira la migración. `
        + 'Acórtalo en Google o pásalo a mano al panel y vuelve a pedir la lista.');
      continue;
    }
    const noBorrar = porQueNoSeBorra(ev, desde);
    nuevo(ev, { accion: 'convertir', borrar: !noBorrar,
      motivo: noBorrar ? `Pasa al panel, pero no se borra de Google: ${noBorrar}. Desde hoy la web ya no lo lee.` : '' });
  }

  // ─── Después de los 400 días: lo que con las palabras clave apagadas dejaría de contar ───
  if (despues && leeEn(hasta)) {
    // Solo los que ya salieron como «no se puede» (para no repetirlos): una fecha de la
    // serie listada sin efecto (p. ej. cambiada a mano a «… viene») no tapa la serie.
    const yaVistos = new Set(items.filter((it) => it.accion === 'no-se-puede')
      .flatMap((it) => [it.eventoId, it.ev.serie]).filter(Boolean));
    for (const ev of despues.eventos.filter((e) => !e.panel && e.todoElDia && !yaVistos.has(e.id))) {
      if (!efectoDe(ev, nutricionistas).hay) continue;
      noSePuede(ev, `${ev.repite ? 'Se repite' : 'Está'} después del ${fechaConMes(hasta)}-${hasta.slice(0, 4)}, hasta donde mira la migración: `
        + 'con las palabras clave apagadas dejaría de contar. Pásalo al panel (o a la semana tipo) y bórralo de Google.');
    }
  }

  // ─── Con hora: solo «bloqueo» sin nombres que tapa todo el consultorio ───
  for (const ev of eventos.filter((e) => !e.panel && !e.todoElDia && esBloqueo(e.titulo)
    && Date.parse(e.hasta) > inicioDe(desde) && Date.parse(e.desde) < finRangoMs)) {
    const ini = Date.parse(ev.desde);
    const fin = Date.parse(ev.hasta);
    const sigue = 'Sigue bloqueando como hoy.';
    const quien = bloqueosEntre([ev], nutricionistas, ini, fin)[0];
    if (!quien) { nuevo(ev, { motivo: `No ocupa la agenda (libre, «solo virtual» o de una cita): no se toca. ${sigue}` }); continue; }
    if (quien.nutris) { nuevo(ev, { motivo: `Nombra a una nutri: no cierra el día. ${sigue}` }); continue; }
    const noBorrar = porQueNoSeBorra(ev, desde);
    if (noBorrar) { nuevo(ev, { motivo: `No se toca: ${noBorrar}. ${sigue}` }); continue; }
    if (fin > finRangoMs) { nuevo(ev, { motivo: `Sigue después del ${fechaConMes(hasta)}: no se toca. ${sigue}` }); continue; }
    let motivo = null;
    for (const f of fechasDe(ev)) {
      const { clinica } = diaDe(f);
      if (!clinica) { motivo = `El ${fechaConMes(f)} el consultorio no abre: no se toca, así sigue ahí si ese día se abre. ${sigue}`; break; }
      if (!(ini <= Date.parse(inicioUtcMin(f, clinica[0])) && fin >= Date.parse(inicioUtcMin(f, clinica[1])))) {
        motivo = `No tapa todo el horario del consultorio del ${fechaConMes(f)} (${horaTexto(clinica[0])} a ${horaTexto(clinica[1])}). ${sigue}`;
        break;
      }
    }
    nuevo(ev, motivo ? { motivo } : { accion: 'convertir', borrar: true });
  }

  // ─── Cambios por fecha, comprobados contra el motor, hasta que no cambie nada ───
  const delDia = new Map(); // fecha -> eventos que la tocan
  for (const ev of eventos) {
    for (const f of fechasDe(ev)) {
      if (f < desde || f > hasta) continue;
      if (!delDia.has(f)) delDia.set(f, []);
      delDia.get(f).push(ev);
    }
  }
  const apagarFinal = ajusteApagar(desde);
  const planeadas = new Map(); // fecha -> [{ cambio, por }]
  const fallidas = new Set();
  const convertidosEn = (fecha) => items.filter((it) => it.accion === 'convertir' && it.fechas.includes(fecha));
  const pendientes = new Set(items.filter((it) => it.accion === 'convertir').flatMap((it) => it.fechas));
  // Cada vuelta que no cierra quita al menos un bloqueo con hora (que nunca vuelve):
  // termina siempre, a lo sumo una vuelta por fecha y por bloqueo.
  while (pendientes.size) {
    const fecha = [...pendientes].sort()[0];
    pendientes.delete(fecha);
    const deFecha = convertidosEn(fecha);
    if (!deFecha.length) { planeadas.delete(fecha); continue; }
    const antes = diaDe(fecha);
    const motivos = cambiosDelDia(fecha, config, antes, nutricionistas,
      deFecha.filter((it) => it.todoElDia && leeEn(fecha)).map((it) => it.ev), deFecha.filter((it) => !it.todoElDia).map((it) => it.ev));
    const despuesDia = resolverDia(planear(config, [...motivos.map((m) => m.cambio), apagarFinal]).config, fecha);
    const ok = mismasHoras({ fecha, antes, despues: despuesDia, eventos: delDia.get(fecha) ?? [], nutricionistas,
      // Con las palabras clave apagadas, borrar uno de día completo no cambia nada: solo cuentan los con hora.
      borrar: new Set(deFecha.filter((it) => it.borrar && !it.todoElDia).map((it) => it.ev)) });
    if (ok) { planeadas.set(fecha, motivos); fallidas.delete(fecha); continue; }
    const conHora = deFecha.filter((it) => !it.todoElDia);
    if (conHora.length) {
      for (const it of conHora) {
        it.accion = 'sin-efecto';
        it.borrar = false;
        it.motivo = `Pasarlo a día cerrado cambiaría las horas que se venden el ${fechaConMes(fecha)}: no se toca. Sigue bloqueando como hoy.`;
        for (const f of it.fechas) { planeadas.delete(f); pendientes.add(f); }
      }
      continue;
    }
    planeadas.delete(fecha);
    fallidas.add(fecha);
  }
  for (const it of items.filter((x) => x.accion === 'convertir')) {
    const fallida = it.fechas.find((f) => fallidas.has(f));
    // Una fecha que no quedó ni planeada ni fallida sería un evento que se borra sin su
    // cambio: no debería pasar nunca, pero si pasa, frena todo.
    const suelta = it.fechas.find((f) => !fallidas.has(f) && !planeadas.has(f));
    if (fallida || suelta) {
      it.accion = 'no-se-puede';
      it.borrar = false;
      it.motivo = fallida
        ? `No se puede pasar al panel sin cambiar las horas que se venden el ${fechaConMes(fallida)}. Pásalo a mano y vuelve a pedir la lista.`
        : `No se pudo comprobar el ${fechaConMes(suelta)}. No se guarda ni se borra nada.`;
    }
  }

  const cambios = [...planeadas.keys()].sort().flatMap((f) => planeadas.get(f).map((m) => m.cambio));
  for (const it of items.filter((x) => x.accion === 'convertir')) {
    it.cambios = it.fechas.flatMap((f) => (planeadas.get(f) ?? []).filter((m) => m.por.includes(it.ev.id)).map((m) => m.cambio));
    it.seVuelve = conFrases && it.cambios.length ? frasesDe(it.cambios, config, nutricionistas).map(sinPrefijo) : [];
    if (!it.motivo) {
      it.motivo = it.cambios.length ? 'Se borra de Google.'
        : 'El panel ya dice lo mismo esos días: no hace falta un cambio. Se borra de Google.';
    }
  }
  for (const it of items.filter((x) => !x.todoElDia)) it.horas = horasDeEvento(it.ev);

  // ¿Alguna fecha del rango todavía lee las palabras clave? (Sin resolver las 401 fechas.)
  const filasClave = config.ajustes.filter((a) => a.clave === 'palabras_clave');
  const apagar = leeEn(desde) || filasClave.some((a) => a.vale_desde > desde && a.vale_desde <= hasta && a.valor === true);
  const problemas = items.filter((it) => it.accion === 'no-se-puede').map((it) => `«${it.titulo}» (${it.fecha}): ${it.motivo}`);
  if (despues && !despues.completo && leeEn(hasta)) {
    problemas.push(`No se pudo revisar todo el calendario después del ${fechaConMes(hasta)}-${hasta.slice(0, 4)}: hay demasiados eventos.`);
  }
  if (cambios.length > MAX_CAMBIOS_MIGRACION) {
    problemas.push(`Son ${cambios.length} cambios de un día, más de los ${MAX_CAMBIOS_MIGRACION} que se guardan de una vez.`);
  }
  const loteEntero = apagar ? [...cambios, apagarFinal] : cambios;
  items.sort((a, b) => (a.fecha ?? '').localeCompare(b.fecha ?? '') || String(a.desde).localeCompare(String(b.desde))
    || a.titulo.localeCompare(b.titulo));
  return {
    desde, hasta, eventos: items, cambios, apagar, problemas,
    frases: conFrases && loteEntero.length ? frasesDe(loteEntero, config, nutricionistas).map(sinPrefijo) : [],
  };
}

// Lo que pide el brief: la lista, sin lo demás.
export const candidatosMigracion = (args) => planMigracion(args).eventos;

// La huella de la lista aprobada: cambia si cambia cualquier cosa que se guarda o
// se borra, o cualquier evento de la lista (Google cambia `updated` y `etag` en cada edición).
export async function huellaDe(plan) {
  const datos = JSON.stringify({
    desde: plan.desde, hasta: plan.hasta, apagar: plan.apagar, cambios: plan.cambios, problemas: plan.problemas,
    eventos: plan.eventos.map((it) => [it.eventoId, it.actualizado, it.etag, it.titulo, it.desde, it.hasta, it.accion, it.borrar, it.cambios]),
  });
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(datos));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export { ajusteApagar };
