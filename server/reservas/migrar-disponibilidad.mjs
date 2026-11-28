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
//     el horario del consultorio de ese día (R31) → día cerrado. Cualquier otro
//     evento con hora se queda en Google y sigue bloqueando como hoy.
//
// La garantía (R5): para cada fecha que toca la migración, las horas que vende
// el motor son idénticas antes (palabras clave leídas, eventos en Google) y
// después (palabras clave apagadas, cambios guardados, eventos borrados), y
// también a mitad de camino (cambios guardados pero eventos sin borrar). Se
// comprueba aquí mismo con horasLibres: un evento con hora que no pasa la prueba
// no se convierte; uno de día completo que no la pasa frena la migración entera,
// porque con las palabras clave apagadas dejaría de contar.
import { ausenciasDelDia, bloqueosEntre, horasLibres, normalizar } from './disponibilidad.mjs';
import { resolverDia } from './config-disponibilidad.mjs';
import { planear, frasesDe, fechaConMes, horaTexto } from './cambios-disponibilidad.mjs';
import { fechaLima, inicioUtcMin, sumarDias, diasEntre } from './tiempo.mjs';

// Lo que mira: de hoy a hoy + 400 días (R1, el mismo límite que el panel).
export const DIAS_MIGRACION = 400;
// Borrados de Google por llamada: con el token, las páginas de eventos y los avisos
// que se programan después, cada invocación queda bajo los 50 subpedidos del plan gratis.
export const MAX_BORRADOS_POR_CORRIDA = 20;
// Cambios de un día por lote: uno por fecha y nutri; muy por encima de lo que hay.
export const MAX_CAMBIOS_MIGRACION = 400;
export const PREFIJO_LOTE = 'migracion';
export const esLoteDeMigracion = (lote) => typeof lote === 'string' && lote.startsWith(`${PREFIJO_LOTE}-`);

const MIN_MS = 60 * 1000;
// Duraciones y pasos con que se compara: los de la web (60/60), los links de 30 min
// (30/30) y, por si acaso, horas a y media y citas largas.
const COMBOS = [[30, 30], [60, 60], [60, 30], [90, 30], [120, 60]];
const MODALIDADES = ['presencial', 'video'];

const rango = (desde, hasta) => Array.from({ length: diasEntre(desde, hasta) + 1 }, (_, i) => sumarDias(desde, i));
const inicioDe = (fecha) => Date.parse(inicioUtcMin(fecha, 0));

// Las fechas de Lima que toca un evento (de día completo: `hasta` no se cuenta).
function fechasDe(ev) {
  if (ev.todoElDia) return diasEntre(ev.desde, ev.hasta) > 0 ? rango(ev.desde, sumarDias(ev.hasta, -1)) : [];
  const ini = Date.parse(ev.desde);
  const fin = Date.parse(ev.hasta);
  if (!(fin > ini)) return [];
  return rango(fechaLima(new Date(ini)), fechaLima(new Date(fin - 1)));
}

// Lo que el motor lee de un evento de día completo (sin importar la fecha: el título manda).
function efectoDe(ev, nutricionistas) {
  const e = ausenciasDelDia([{ ...ev, desde: '0000-01-01', hasta: '9999-12-31' }], '2000-01-01', nutricionistas);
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

// Las horas que vende el motor ese día, una lista por nutri, modalidad y duración,
// sin citas, sin topes y sin «ahora». Si estas listas son iguales en dos estados,
// el motor da lo mismo con cualquier conjunto de citas: lo que cada nutri puede
// atender en cada hora no cambia, y las citas y los topes se aplican igual encima.
// Los topes del día entran en la comparación solo si se vende algo.
function horasDelDia(fecha, dia, eventos, nutricionistas) {
  const listas = [];
  for (const modalidad of MODALIDADES) {
    for (const n of nutricionistas) {
      for (const [duracionMin, pasoMin] of COMBOS) {
        listas.push(horasLibres({
          fecha, modalidad, nutricionistas, eventos, reservas: [], ahora: new Date(0), dia,
          filtroNutricionista: n.id, desdeDias: -1e7, hastaDias: 1e7, duracionMin, pasoMin, sinTope: true,
        }).map((h) => h.inicio).join(','));
      }
    }
  }
  const vende = listas.some(Boolean);
  return JSON.stringify({ listas, topes: vende ? [dia.topeEquipoMin, dia.topeNutriMin] : null });
}

// Los cambios de un día que dicen lo mismo que esos eventos ese día.
//   claves: los eventos de día completo que se pasan; cierra: algún bloqueo con hora se pasa.
function cambiosDelDia(fecha, config, nutricionistas, claves, cierra) {
  const dia = resolverDia(config, fecha);
  const ef = ausenciasDelDia(claves, fecha, nutricionistas);
  const motivos = []; // { cambio, por: ids de eventos }
  const de = (filtro) => claves.filter(filtro).map((ev) => ev.id);
  if (ef.cerrada || cierra.length) {
    const cerrar = { tipo: 'dia-equipo', fecha, cerrado: true };
    const por = [...de((ev) => efectoDe(ev, nutricionistas).cerrada), ...cierra.map((ev) => ev.id)];
    motivos.push({ cambio: cerrar, por });
    // Un día que ya estaba cerrado en el panel conserva sus «abrir solo para una nutri»
    // (planear solo los anula al pasar de abierto a cerrado): esas también dejan de vender.
    const despues = resolverDia(planear(config, [cerrar]).config, fecha);
    for (const n of nutricionistas) {
      if (despues.nutris[n.id]) {
        motivos.push({ cambio: { tipo: 'dia-nutri', fecha, nutricionistaId: n.id, tramos: [] }, por });
      }
    }
    return motivos;
  }
  for (const n of nutricionistas) {
    const suyo = dia.nutris[n.id];
    if (!suyo) continue;
    const efe = (ev) => efectoDe(ev, nutricionistas);
    if (ef.ausentes.has(n.id)) {
      motivos.push({ cambio: { tipo: 'dia-nutri', fecha, nutricionistaId: n.id, tramos: [] },
        por: de((ev) => efe(ev).ausentes.has(n.id)) });
    } else if (ef.soloVirtual.has(n.id) && suyo.modalidad !== 'video') {
      // 'ambas' pasa a solo video con sus mismas horas; 'presencial' (solo presencial) no atiende.
      const tramos = suyo.modalidad === 'ambas' ? suyo.tramos.map((t) => [...t]) : [];
      motivos.push({ cambio: { tipo: 'dia-nutri', fecha, nutricionistaId: n.id, tramos, ...(tramos.length ? { modalidad: 'video' } : {}) },
        por: de((ev) => efe(ev).soloVirtual.has(n.id)) });
    }
  }
  return motivos;
}

const ajusteApagar = (desde) => ({ tipo: 'ajuste', clave: 'palabras_clave', valor: false, valeDesde: desde });

// ¿Alguna fecha del rango todavía lee las palabras clave?
function leePalabrasClave(config, desde, hasta) {
  const filas = config.ajustes.filter((a) => a.clave === 'palabras_clave');
  const vigenteEn = (fecha) => filas.filter((a) => a.vale_desde <= fecha).sort((a, b) => (a.vale_desde < b.vale_desde ? 1 : -1))[0];
  if (vigenteEn(desde)?.valor === true) return true;
  return filas.some((a) => a.vale_desde > desde && a.vale_desde <= hasta && a.valor === true);
}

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

// La lista y los cambios.
//   eventos: los de Google de ese rango (eventoParaMigrar).
//   -> {
//     desde, hasta,
//     eventos: [{ eventoId, titulo, todoElDia, desde, hasta, fecha, fechas, cambios, seVuelve, accion, borrar, motivo, actualizado }],
//       accion: 'convertir' (pasa al panel) | 'sin-efecto' (se queda en Google como está) | 'no-se-puede' (frena la migración)
//       hasta: último día (incluido) si es de día completo; la hora de fin si es con hora.
//     cambios: Cambio[] a guardar (sin el ajuste), apagar: hay que apagar las palabras clave,
//     frases: lo que hará el lote entero, problemas: textos de lo que frena la migración,
//   }
export function planMigracion({ eventos, config, nutricionistas, desde, hasta }) {
  const finRango = sumarDias(hasta, 1);
  const finRangoMs = inicioDe(finRango);
  const visibles = eventos.filter((ev) => !ev.panel);
  const items = [];
  const nuevo = (ev, extra) => {
    const fechas = fechasDe(ev).filter((f) => f >= desde && f <= hasta);
    const it = {
      eventoId: ev.id ?? null, titulo: ev.titulo, todoElDia: ev.todoElDia,
      desde: ev.desde, hasta: ev.todoElDia ? sumarDias(ev.hasta, -1) : ev.hasta,
      fecha: fechas[0] ?? null, fechas, cambios: [], seVuelve: [], accion: 'sin-efecto', borrar: false, motivo: '',
      actualizado: ev.actualizado ?? null, ...extra,
    };
    Object.defineProperty(it, 'ev', { value: ev, enumerable: false });
    items.push(it);
    return it;
  };

  // ─── Día completo ───
  for (const ev of visibles.filter((e) => e.todoElDia && e.hasta > desde && e.desde <= hasta)) {
    const ef = efectoDe(ev, nutricionistas);
    if (!ef.hay) {
      const t = normalizar(ev.titulo);
      nuevo(ev, { motivo: /(^|[^a-z0-9])viene([^a-z0-9]|$)/.test(t)
        ? '«viene» no saca a nadie: la web ya no lo leía. Se queda en Google.'
        : 'No tiene palabras clave ni nombres: no cambia lo que se vende. Se queda en Google.' });
      continue;
    }
    if (ev.hasta > finRango) {
      nuevo(ev, { accion: 'no-se-puede',
        motivo: `Sigue después del ${fechaConMes(hasta)}-${hasta.slice(0, 4)}, hasta donde mira la migración. `
          + 'Acórtalo en Google o pásalo a mano al panel y vuelve a pedir la lista.' });
      continue;
    }
    const noBorrar = porQueNoSeBorra(ev, desde);
    nuevo(ev, { accion: 'convertir', borrar: !noBorrar,
      motivo: noBorrar ? `Pasa al panel, pero no se borra de Google: ${noBorrar}. Desde hoy la web ya no lo lee.` : '' });
  }

  // ─── Con hora: solo «bloqueo» sin nombres que tapa todo el consultorio ───
  for (const ev of visibles.filter((e) => !e.todoElDia && Date.parse(e.hasta) > inicioDe(desde) && Date.parse(e.desde) < finRangoMs)) {
    if (!normalizar(ev.titulo).includes('bloqueo')) continue;
    const ini = Date.parse(ev.desde);
    const fin = Date.parse(ev.hasta);
    const sigue = 'Sigue bloqueando como hoy.';
    const quien = bloqueosEntre([ev], nutricionistas, ini, fin)[0];
    if (!quien) { nuevo(ev, { motivo: `No ocupa la agenda (libre, «solo virtual» o de una cita): no se toca. ${sigue}` }); continue; }
    if (quien.nutris) { nuevo(ev, { motivo: `Nombra a una nutri: no cierra el día. ${sigue}` }); continue; }
    const noBorrar = porQueNoSeBorra(ev, desde);
    if (noBorrar) { nuevo(ev, { motivo: `No se toca: ${noBorrar}. ${sigue}` }); continue; }
    if (fin > finRangoMs) { nuevo(ev, { motivo: `Sigue después del ${fechaConMes(hasta)}: no se toca. ${sigue}` }); continue; }
    const corto = fechasDe(ev).find((f) => {
      const { clinica } = resolverDia(config, f);
      return clinica && !(ini <= Date.parse(inicioUtcMin(f, clinica[0])) && fin >= Date.parse(inicioUtcMin(f, clinica[1])));
    });
    if (corto) {
      const { clinica } = resolverDia(config, corto);
      nuevo(ev, { motivo: `No tapa todo el horario del consultorio del ${fechaConMes(corto)} (${horaTexto(clinica[0])} a ${horaTexto(clinica[1])}). ${sigue}` });
      continue;
    }
    nuevo(ev, { accion: 'convertir', borrar: true, motivo: '' });
  }

  // ─── Cambios por fecha, comprobados contra el motor ───
  const apagar = leePalabrasClave(config, desde, hasta);
  const todosPorFecha = new Map();
  for (const ev of eventos) {
    for (const f of fechasDe(ev)) {
      if (f < desde || f > hasta) continue;
      if (!todosPorFecha.has(f)) todosPorFecha.set(f, []);
      todosPorFecha.get(f).push(ev);
    }
  }
  const porFecha = new Map(); // fecha -> [{ cambio, por }]
  const fallidas = new Set();
  for (let vuelta = 0; vuelta < 50; vuelta += 1) {
    porFecha.clear();
    fallidas.clear();
    const convertidos = items.filter((it) => it.accion === 'convertir');
    const fechas = [...new Set(convertidos.flatMap((it) => it.fechas))].sort();
    let rehacer = false;
    for (const fecha of fechas) {
      const deFecha = convertidos.filter((it) => it.fechas.includes(fecha));
      const claves = deFecha.filter((it) => it.todoElDia).map((it) => it.ev);
      const cierra = deFecha.filter((it) => !it.todoElDia).map((it) => it.ev);
      const motivos = cambiosDelDia(fecha, config, nutricionistas, claves, cierra);
      const borrar = new Set(deFecha.filter((it) => it.borrar).map((it) => it.ev));
      const delDia = todosPorFecha.get(fecha) ?? [];
      const antes = horasDelDia(fecha, { ...resolverDia(config, fecha), palabrasClave: true }, delDia, nutricionistas);
      const despuesConfig = planear(config, [...motivos.map((m) => m.cambio), ajusteApagar(desde)]).config;
      const despues = resolverDia(despuesConfig, fecha);
      // A mitad de camino (guardado, sin borrar) y al final (borrados).
      const iguales = horasDelDia(fecha, despues, delDia, nutricionistas) === antes
        && horasDelDia(fecha, despues, delDia.filter((ev) => !borrar.has(ev)), nutricionistas) === antes;
      if (iguales) { porFecha.set(fecha, motivos); continue; }
      if (cierra.length) {
        for (const it of deFecha.filter((x) => !x.todoElDia)) {
          it.accion = 'sin-efecto';
          it.borrar = false;
          it.motivo = `Pasarlo a día cerrado cambiaría las horas que se venden el ${fechaConMes(fecha)}: no se toca. Sigue bloqueando como hoy.`;
        }
        rehacer = true;
        break;
      }
      fallidas.add(fecha);
    }
    if (!rehacer) break;
  }
  for (const it of items.filter((x) => x.accion === 'convertir' && x.fechas.some((f) => fallidas.has(f)))) {
    const f = it.fechas.find((x) => fallidas.has(x));
    it.accion = 'no-se-puede';
    it.borrar = false;
    it.motivo = `No se puede pasar al panel sin cambiar las horas que se venden el ${fechaConMes(f)}. Pásalo a mano y vuelve a pedir la lista.`;
  }

  const cambios = [...porFecha.keys()].sort().flatMap((f) => (fallidas.has(f) ? [] : porFecha.get(f).map((m) => m.cambio)));
  for (const it of items.filter((x) => x.accion === 'convertir')) {
    it.cambios = it.fechas.flatMap((f) => (porFecha.get(f) ?? []).filter((m) => m.por.includes(it.ev.id)).map((m) => m.cambio));
    it.seVuelve = it.cambios.length ? frasesDe(it.cambios, config, nutricionistas).map(sinPrefijo) : [];
    if (!it.cambios.length && !it.motivo) {
      it.motivo = 'Esos días ya no venden lo que este evento sacaba: no hace falta un cambio en el panel.';
    }
    if (it.borrar && !it.motivo) it.motivo = 'Se borra de Google.';
  }
  for (const it of items.filter((x) => !x.todoElDia)) it.horas = horasDeEvento(it.ev);

  const problemas = items.filter((it) => it.accion === 'no-se-puede').map((it) => `«${it.titulo}»: ${it.motivo}`);
  if (cambios.length > MAX_CAMBIOS_MIGRACION) {
    problemas.push(`Son ${cambios.length} cambios de un día, más de los ${MAX_CAMBIOS_MIGRACION} que se guardan de una vez.`);
  }
  const loteEntero = apagar ? [...cambios, ajusteApagar(desde)] : cambios;
  items.sort((a, b) => (a.fecha ?? '').localeCompare(b.fecha ?? '') || String(a.desde).localeCompare(String(b.desde))
    || a.titulo.localeCompare(b.titulo));
  return {
    desde, hasta, eventos: items, cambios, apagar, problemas,
    frases: loteEntero.length ? frasesDe(loteEntero, config, nutricionistas).map(sinPrefijo) : [],
  };
}

// Lo que pide el brief: la lista, sin lo demás.
export const candidatosMigracion = (args) => planMigracion(args).eventos;

// La huella de la lista aprobada: cambia si cambia cualquier cosa que se guarda o
// se borra, o cualquier evento de la lista (Google cambia `updated` en cada edición).
export async function huellaDe(plan) {
  const datos = JSON.stringify({
    desde: plan.desde, hasta: plan.hasta, apagar: plan.apagar, cambios: plan.cambios, problemas: plan.problemas,
    eventos: plan.eventos.map((it) => [it.eventoId, it.actualizado, it.titulo, it.desde, it.hasta, it.accion, it.borrar, it.cambios]),
  });
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(datos));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export { ajusteApagar };
