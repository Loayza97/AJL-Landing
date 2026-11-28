// Cambios de la pestaña «Disponibilidad» (spec 2026-11-27, «Cómo se combinan»
// y «Guardar, deshacer e historial»). Puro: valida, simula en memoria y escribe
// las frases de la vista previa. La escritura en D1 está en
// repo-disponibilidad.mjs y usa el mismo `planear`, así lo que se simula es lo
// que se guarda.
//
// Tipos de cambio (`Cambio`):
//   { tipo: 'dia-nutri', fecha, nutricionistaId, tramos, modalidad }   tramos [] = no viene
//   { tipo: 'dia-nutri-quitar', fecha, nutricionistaId }               «Volver a su horario»
//   { tipo: 'dia-equipo', fecha, cerrado?, consultorio?, almuerzoAbierto?, topeEquipoMin?, sinTope? }
//   { tipo: 'semana-nutri', nutricionistaId, dia, valeDesde, tramos, modalidad, cadaDosSemanas }
//   { tipo: 'semana-consultorio', dia, valeDesde, tramos }
//   { tipo: 'ajuste', clave, valor, valeDesde }
// Tramos en minutos desde la medianoche de Lima; dia 0 = domingo.
import { resolverDia } from './config-disponibilidad.mjs';
import { diaSemana, diasEntre, sumarDias } from './tiempo.mjs';

// Nada vale antes de la siembra: resolverDia no resuelve fechas anteriores.
export const VALE_MIN = '2026-01-01';
export const MODALIDADES = ['ambas', 'video', 'presencial'];
export const CLAVES_AJUSTE = ['tope_equipo_semana', 'tope_equipo_sabado', 'tope_nutri_semana', 'tope_nutri_sabado',
  'almuerzo', 'palabras_clave'];
const TIPOS = ['dia-nutri', 'dia-nutri-quitar', 'dia-equipo', 'semana-nutri', 'semana-consultorio', 'ajuste'];
export const esCambioDeDia = (c) => c.tipo.startsWith('dia-');

const PASO = 30;
const DIA_MIN = 1440;
const DIAS_ABREV = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const DIAS_SINGULAR = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const DIAS_PLURAL = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const CAMPOS_EQUIPO = { cerrado: 'cerrado', consultorio: 'consultorio', almuerzoAbierto: 'almuerzo_abierto',
  topeEquipoMin: 'tope_equipo_min', sinTope: 'sin_tope' };
// Una fila del equipo así no cambia nada: no se guarda.
const EQUIPO_POR_DEFECTO = { cerrado: false, consultorio: null, almuerzo_abierto: false, tope_equipo_min: null, sin_tope: false };

// ─── Formato ───

export const horaTexto = (min) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
export const horasTexto = (min) => `${String(Math.round((min / 60) * 100) / 100).replace('.', ',')} h`;
const numDia = (fecha) => Number(fecha.slice(8, 10));
const mes = (fecha) => MESES[Number(fecha.slice(5, 7)) - 1];
// «sáb 5» y «vie 11-dic».
export const fechaCorta = (fecha) => `${DIAS_ABREV[diaSemana(fecha)]} ${numDia(fecha)}`;
export const fechaConMes = (fecha) => `${fechaCorta(fecha)}-${mes(fecha)}`;
export const tramosTexto = (tramos) => tramos.map(([d, h]) => `de ${horaTexto(d)} a ${horaTexto(h)}`).join(' y ');
const MODALIDAD_TEXTO = { video: 'solo por video', presencial: 'solo presencial', ambas: 'presencial y por video' };
const unir = (partes) => (partes.length < 2 ? partes.join('') : `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}`);
const nombreDe = (nutricionistas, id) => nutricionistas?.find((n) => n.id === id)?.nombre ?? id;

// ─── Validación ───

const esFecha = (f) => {
  if (typeof f !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(f)) return false;
  const [y, m, d] = f.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10) === f;
};

function errorFecha(f, campo) {
  if (!esFecha(f)) return `La fecha «${f ?? ''}» no existe.`;
  if (f < VALE_MIN) {
    return campo === 'valeDesde' ? '«Vale desde» no puede ser antes del 1 de enero de 2026.'
      : 'No se pueden cambiar días antes del 1 de enero de 2026.';
  }
  return null;
}

const esPar = (t) => Array.isArray(t) && t.length === 2;

function errorTramo([desde, hasta]) {
  if (!Number.isInteger(desde) || !Number.isInteger(hasta) || desde % PASO || hasta % PASO) {
    return 'Las horas van de 30 en 30 minutos.';
  }
  if (desde < 0 || hasta > DIA_MIN) return 'Las horas tienen que caer dentro del día (de 0:00 a 24:00).';
  if (desde >= hasta) {
    return `El horario de ${horaTexto(desde)} a ${horaTexto(hasta)} no sirve: tiene que terminar después de empezar.`;
  }
  return null;
}

function errorTramos(tramos) {
  if (!Array.isArray(tramos) || !tramos.every(esPar)) return 'Cada horario necesita una hora de inicio y una de fin.';
  for (const t of tramos) {
    const e = errorTramo(t);
    if (e) return e;
  }
  const orden = [...tramos].sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < orden.length; i += 1) {
    if (orden[i][0] < orden[i - 1][1]) {
      return `Dos horarios se pisan: ${tramosTexto([orden[i - 1]])} y ${tramosTexto([orden[i]])}.`;
    }
  }
  return null;
}

// Con tramos hace falta una modalidad válida; sin tramos («no viene») puede faltar.
const errorModalidad = (tramos, modalidad) => {
  const puedeFaltar = !tramos.length && (modalidad === undefined || modalidad === null);
  return puedeFaltar || MODALIDADES.includes(modalidad) ? null
    : 'Falta elegir la modalidad: presencial y video, solo video o solo presencial.';
};

const errorTope = (v) => (Number.isInteger(v) && v >= 0 && v % PASO === 0 ? null
  : 'El tope tiene que ser un número de minutos de 30 en 30, sin negativos.');

const errorBooleano = (v, nombre) => (typeof v === 'boolean' ? null : `«${nombre}» solo puede ser sí o no.`);

function errorNutri(id, nutricionistas) {
  if (typeof id !== 'string' || !id) return 'Falta elegir a la nutri.';
  if (nutricionistas && !nutricionistas.some((n) => n.id === id)) return `No hay ninguna nutri con el id «${id}».`;
  return null;
}

const errorDiaSemana = (dia) => (Number.isInteger(dia) && dia >= 0 && dia <= 6 ? null : 'El día de la semana no es válido.');

function errorEquipo(c) {
  const presentes = Object.keys(CAMPOS_EQUIPO).filter((k) => c[k] !== undefined);
  if (!presentes.length) return 'Este cambio del día no cambia nada.';
  if (c.cerrado !== undefined) { const e = errorBooleano(c.cerrado, 'Cerrado'); if (e) return e; }
  if (c.almuerzoAbierto !== undefined) { const e = errorBooleano(c.almuerzoAbierto, 'Abrir el almuerzo'); if (e) return e; }
  if (c.sinTope !== undefined) { const e = errorBooleano(c.sinTope, 'Sin tope'); if (e) return e; }
  if (c.topeEquipoMin !== undefined && c.topeEquipoMin !== null) { const e = errorTope(c.topeEquipoMin); if (e) return e; }
  if (c.consultorio !== undefined && c.consultorio !== null) {
    if (!esPar(c.consultorio) || c.consultorio.some((x) => typeof x !== 'number')) {
      return 'El horario del consultorio de ese día tiene que ser una hora de apertura y una de cierre.';
    }
    return errorTramo(c.consultorio);
  }
  return null;
}

function errorAjuste({ clave, valor }) {
  if (!CLAVES_AJUSTE.includes(clave)) return `No conozco el ajuste «${clave}».`;
  if (clave === 'palabras_clave') return errorBooleano(valor, 'Palabras clave');
  if (clave === 'almuerzo') {
    // null es «sin almuerzo»: el motor no bloquea nada (dia.almuerzo vacío).
    if (valor === null) return null;
    if (!esPar(valor) || valor.some((x) => typeof x !== 'number')) {
      return 'El almuerzo tiene que ser una hora de inicio y una de fin, o ninguno.';
    }
    return errorTramo(valor);
  }
  return errorTope(valor);
}

// El texto del primer problema, listo para mostrar, o null. Sin `nutricionistas`
// no se comprueba que la nutri exista.
export function validarCambio(c, nutricionistas) {
  if (!c || typeof c !== 'object' || !TIPOS.includes(c.tipo)) return 'No entiendo este cambio.';
  const primero = (...errores) => errores.find(Boolean) ?? null;
  switch (c.tipo) {
    case 'dia-nutri': {
      const e = primero(errorFecha(c.fecha, 'fecha'), errorNutri(c.nutricionistaId, nutricionistas), errorTramos(c.tramos));
      return e ?? errorModalidad(c.tramos, c.modalidad);
    }
    case 'dia-nutri-quitar':
      return primero(errorFecha(c.fecha, 'fecha'), errorNutri(c.nutricionistaId, nutricionistas));
    case 'dia-equipo':
      return primero(errorFecha(c.fecha, 'fecha'), errorEquipo(c));
    case 'semana-nutri': {
      const e = primero(errorNutri(c.nutricionistaId, nutricionistas), errorDiaSemana(c.dia),
        errorFecha(c.valeDesde, 'valeDesde'), errorTramos(c.tramos));
      if (e) return e;
      const m = errorModalidad(c.tramos, c.modalidad);
      if (m) return m;
      if (c.cadaDosSemanas !== undefined && c.cadaDosSemanas !== null) {
        if (!esFecha(c.cadaDosSemanas)) return `La fecha «${c.cadaDosSemanas}» no existe.`;
        if (diaSemana(c.cadaDosSemanas) !== c.dia) {
          return `«Cada dos semanas» tiene que empezar un ${DIAS_SINGULAR[c.dia]}: el ${fechaConMes(c.cadaDosSemanas)} no lo es.`;
        }
      }
      return null;
    }
    case 'semana-consultorio': {
      const e = primero(errorDiaSemana(c.dia), errorFecha(c.valeDesde, 'valeDesde'), errorTramos(c.tramos));
      if (e) return e;
      return c.tramos.length > 1 ? 'El consultorio tiene un solo horario por día.' : null;
    }
    case 'ajuste':
      return primero(errorFecha(c.valeDesde, 'valeDesde'), errorAjuste(c));
    default:
      return 'No entiendo este cambio.';
  }
}

// ─── Simular (y planear lo que se escribe) ───

const ordenar = (tramos) => tramos.map((t) => [...t]).sort((a, b) => a[0] - b[0]);
const contenidoEquipo = (f) => Object.fromEntries(Object.keys(EQUIPO_POR_DEFECTO).map((k) => [k, f[k]]));
const mismo = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const filaDiaNueva = (id, f) => ({
  id, nutricionista_id: null, tramos: null, modalidad: null, ...EQUIPO_POR_DEFECTO,
  google_evento_id: null, google_pendiente: false, ...f,
});

// Aplica los cambios en orden sobre las filas activas de `config` (la forma de
// cargarConfig) y dice qué filas existentes se anulan y cuáles se crean. Una fila
// creada y reemplazada en el mismo lote no se escribe. Lo usan aplicarCambios
// (simular) y guardarCambios (escribir).
//   -> { config, anular: [{ tabla, id }], crear: [{ tabla, fila }] }, tabla: 'semana' | 'ajustes' | 'dias'
export function planear(config, cambios, { nuevoId } = {}) {
  let n = 0;
  const id = nuevoId ?? (() => { n += 1; return `nuevo-${n}`; });
  const estado = { semana: [...config.semana], ajustes: [...config.ajustes], dias: [...config.dias] };
  const nuevas = new Set();
  const anular = [];

  const quitar = (tabla, cumple) => {
    estado[tabla] = estado[tabla].filter((f) => {
      if (!cumple(f)) return true;
      if (nuevas.has(f)) nuevas.delete(f);
      else anular.push({ tabla, id: f.id });
      return false;
    });
  };
  const poner = (tabla, fila) => {
    estado[tabla].push(fila);
    nuevas.add(fila);
  };
  const deNutri = (fecha, nutri) => (f) => f.fecha === fecha && f.alcance === 'nutri' && f.nutricionista_id === nutri;
  const delEquipo = (fecha) => (f) => f.fecha === fecha && f.alcance === 'equipo';

  for (const c of cambios) {
    switch (c.tipo) {
      case 'dia-nutri': {
        quitar('dias', deNutri(c.fecha, c.nutricionistaId));
        poner('dias', filaDiaNueva(id(), {
          fecha: c.fecha, alcance: 'nutri', nutricionista_id: c.nutricionistaId, tramos: ordenar(c.tramos),
          modalidad: c.tramos.length ? c.modalidad : null,
        }));
        break;
      }
      case 'dia-nutri-quitar':
        quitar('dias', deNutri(c.fecha, c.nutricionistaId));
        break;
      case 'dia-equipo': {
        const previa = estado.dias.find(delEquipo(c.fecha));
        const antes = previa ? contenidoEquipo(previa) : { ...EQUIPO_POR_DEFECTO };
        // Lo que no viene en el cambio se hereda de la fila activa de ese día.
        const despues = { ...antes };
        for (const [campo, columna] of Object.entries(CAMPOS_EQUIPO)) {
          if (c[campo] !== undefined) despues[columna] = c[campo];
        }
        if (mismo(antes, despues)) break;
        // Solo al pasar de abierto a cerrado se anulan los cambios de nutri de ese día:
        // así cambiar el tope de un día cerrado conserva «Abrir solo para una nutri».
        if (!antes.cerrado && despues.cerrado) quitar('dias', (f) => f.fecha === c.fecha && f.alcance === 'nutri');
        quitar('dias', delEquipo(c.fecha));
        if (!mismo(despues, EQUIPO_POR_DEFECTO)) {
          poner('dias', filaDiaNueva(id(), { fecha: c.fecha, alcance: 'equipo', ...despues }));
        }
        break;
      }
      case 'semana-nutri':
      case 'semana-consultorio': {
        const alcance = c.tipo === 'semana-nutri' ? 'nutri' : 'consultorio';
        const nutri = alcance === 'nutri' ? c.nutricionistaId : null;
        quitar('semana', (f) => f.alcance === alcance && (f.nutricionista_id ?? null) === nutri
          && f.dia === c.dia && f.vale_desde === c.valeDesde);
        poner('semana', {
          id: id(), alcance, nutricionista_id: nutri, dia: c.dia, vale_desde: c.valeDesde, tramos: ordenar(c.tramos),
          modalidad: alcance === 'nutri' ? (MODALIDADES.includes(c.modalidad) ? c.modalidad : 'ambas') : null,
          cada_dos_semanas: alcance === 'nutri' ? c.cadaDosSemanas ?? null : null,
        });
        break;
      }
      case 'ajuste':
        quitar('ajustes', (f) => f.clave === c.clave && f.vale_desde === c.valeDesde);
        poner('ajustes', { id: id(), clave: c.clave, valor: c.valor, vale_desde: c.valeDesde });
        break;
      default:
        throw new Error(`planear: tipo de cambio desconocido «${c.tipo}»`);
    }
  }

  const tablaDe = (fila) => Object.keys(estado).find((t) => estado[t].includes(fila));
  return { config: estado, anular, crear: [...nuevas].map((fila) => ({ tabla: tablaDe(fila), fila })) };
}

// La configuración como quedaría al guardar, para simular. Supone cambios ya
// validados y que `config` trae los días que tocan.
export const aplicarCambios = (config, cambios) => planear(config, cambios).config;

// Ningún guardado ni deshacer puede dejar a resolverDia sin ajuste o sin horario
// del consultorio para alguna fecha desde VALE_MIN. Devuelve el problema o null.
export function configResoluble(config) {
  for (const clave of CLAVES_AJUSTE) {
    if (!config.ajustes.some((a) => a.clave === clave && a.vale_desde <= VALE_MIN)) {
      return `quedaría sin el ajuste «${clave}»`;
    }
  }
  for (let dia = 0; dia < 7; dia += 1) {
    if (!config.semana.some((s) => s.alcance === 'consultorio' && s.dia === dia && s.vale_desde <= VALE_MIN)) {
      return `quedaría sin horario del consultorio los ${DIAS_PLURAL[dia]}`;
    }
  }
  return null;
}

// La `base` de guardarCambios para esas fechas: { "<fecha>|<alcance>|<nutri>": id }
// de cada fila activa (la del equipo con la nutri vacía). Una clave que falta es null.
export const claveBase = (f) => `${f.fecha}|${f.alcance}|${f.nutricionista_id ?? ''}`;
export const baseDe = (dias, fechas) => Object.fromEntries(dias
  .filter((d) => fechas.includes(d.fecha)).map((d) => [claveBase(d), d.id]));

// ─── Frases de la vista previa ───

// Cambios de un día iguales en fechas seguidas van en una sola frase («del sáb 5 al lun 7»).
function agrupar(cambios) {
  const grupos = [];
  for (const c of cambios) {
    const ultimo = grupos.at(-1);
    const { fecha, ...resto } = c;
    if (ultimo && esCambioDeDia(c) && mismo(ultimo.resto, resto) && sumarDias(ultimo.hasta, 1) === fecha) {
      ultimo.hasta = fecha;
    } else {
      grupos.push({ c, resto, desde: fecha, hasta: fecha });
    }
  }
  return grupos;
}

function cuando({ desde, hasta }) {
  if (desde === hasta) return `el ${fechaCorta(desde)}`;
  const conMes = desde.slice(0, 7) !== hasta.slice(0, 7);
  const f = conMes ? fechaConMes : fechaCorta;
  return `del ${f(desde)} al ${f(hasta)}`;
}

const NOMBRE_AJUSTE = {
  tope_equipo_semana: 'el tope del equipo de lunes a viernes',
  tope_equipo_sabado: 'el tope del equipo de los sábados',
  tope_nutri_semana: 'el tope de cada nutri de lunes a viernes',
  tope_nutri_sabado: 'el tope de cada nutri de los sábados',
  almuerzo: 'el almuerzo',
  palabras_clave: 'la lectura de palabras clave',
};

function fraseAjuste({ clave, valor }) {
  if (clave === 'almuerzo') {
    return valor ? `el almuerzo quedará bloqueado ${tramosTexto([valor])}` : 'el almuerzo ya no se bloqueará';
  }
  if (clave === 'palabras_clave') {
    return `la web ${valor ? 'leerá' : 'dejará de leer'} las palabras clave de los eventos de día completo`;
  }
  return `${NOMBRE_AJUSTE[clave]} será de ${horasTexto(valor)}`;
}

// La primera fecha desde `desde` en que le toca a quien va cada dos semanas.
function primeraQueToca(desde, cada) {
  const resto = ((diasEntre(cada, desde) % 14) + 14) % 14;
  return resto === 0 ? desde : sumarDias(desde, 14 - resto);
}

function fraseEquipo(grupo, config, nutricionistas) {
  const { c } = grupo;
  const partes = [];
  if (c.cerrado === true) partes.push('queda cerrado y la web no ofrecerá horas a nadie');
  if (c.cerrado === false) partes.push('vuelve a abrir');
  if (c.consultorio) partes.push(`el consultorio abrirá ${tramosTexto([c.consultorio])}`);
  if (c.consultorio === null) partes.push('el consultorio vuelve a su horario de siempre');
  if (c.almuerzoAbierto === true) partes.push('el almuerzo queda abierto');
  if (c.almuerzoAbierto === false) partes.push('el almuerzo vuelve a bloquearse');
  if (Number.isInteger(c.topeEquipoMin)) partes.push(`el tope del equipo será de ${horasTexto(c.topeEquipoMin)}`);
  if (c.topeEquipoMin === null) partes.push('el tope del equipo vuelve al de siempre');
  if (c.sinTope === true) partes.push('no habrá tope');
  if (c.sinTope === false) partes.push('vuelven los topes de siempre');
  let frase = `Al guardar, ${cuando(grupo)} ${unir(partes)}.`;
  if (c.cerrado === true) {
    // Los cambios de nutri que el cierre anula (solo si el día estaba abierto).
    const delRango = (f) => f.fecha >= grupo.desde && f.fecha <= grupo.hasta;
    const abiertas = config.dias.filter((f) => delRango(f) && f.alcance === 'nutri'
      && !config.dias.some((e) => e.alcance === 'equipo' && e.fecha === f.fecha && e.cerrado));
    const nombres = [...new Set(nutricionistas.filter((n) => abiertas.some((f) => f.nutricionista_id === n.id))
      .map((n) => n.nombre))];
    if (nombres.length) {
      frase += ` Se anula${nombres.length > 1 ? 'n los cambios' : ' el cambio'} de ${unir(nombres)} de ese día.`;
    }
  }
  return frase;
}

// Una frase por cambio (o por grupo de días seguidos), en futuro: «Al guardar, …».
export function frasesDe(cambios, config, nutricionistas) {
  return agrupar(cambios).map((grupo) => {
    const { c } = grupo;
    const nombre = nombreDe(nutricionistas, c.nutricionistaId);
    switch (c.tipo) {
      case 'dia-nutri':
        if (!c.tramos.length) return `Al guardar, ${cuando(grupo)} la web no ofrecerá horas de ${nombre}: no viene.`;
        return `Al guardar, ${cuando(grupo)} la web ofrecerá a ${nombre} ${MODALIDAD_TEXTO[c.modalidad]}, ${tramosTexto(ordenar(c.tramos))}.`;
      case 'dia-nutri-quitar':
        return grupo.desde === grupo.hasta
          ? `Al guardar, ${cuando(grupo)} ${nombre} vuelve a su horario de los ${DIAS_PLURAL[diaSemana(grupo.desde)]}.`
          : `Al guardar, ${cuando(grupo)} ${nombre} vuelve a su horario de siempre.`;
      case 'dia-equipo':
        return fraseEquipo(grupo, config, nutricionistas);
      case 'semana-nutri': {
        const desde = `desde el ${fechaConMes(c.valeDesde)}`;
        const dias = DIAS_PLURAL[c.dia];
        if (!c.tramos.length) return `Al guardar, ${desde} la web no ofrecerá a ${nombre} los ${dias}.`;
        const modalidad = MODALIDAD_TEXTO[c.modalidad];
        if (c.cadaDosSemanas) {
          const toca = fechaConMes(primeraQueToca(c.valeDesde, c.cadaDosSemanas));
          return `Al guardar, ${desde} la web ofrecerá a ${nombre} cada dos ${dias} ${tramosTexto(ordenar(c.tramos))}, ${modalidad} (le toca el ${toca}).`;
        }
        return `Al guardar, ${desde} la web ofrecerá a ${nombre} los ${dias} ${tramosTexto(ordenar(c.tramos))}, ${modalidad}.`;
      }
      case 'semana-consultorio': {
        const desde = `desde el ${fechaConMes(c.valeDesde)}`;
        const dias = DIAS_PLURAL[c.dia];
        return c.tramos.length
          ? `Al guardar, ${desde} el consultorio abrirá los ${dias} ${tramosTexto(c.tramos)}.`
          : `Al guardar, ${desde} el consultorio estará cerrado los ${dias}.`;
      }
      case 'ajuste':
        return `Al guardar, desde el ${fechaConMes(c.valeDesde)} ${fraseAjuste(c)}.`;
      default:
        return '';
    }
  });
}

// ─── Avisos antes de guardar ───

// «Este vale del 7 al 10-dic; desde el 11 manda el otro.»
function avisoProgramado(sujeto, verbo, desde, otro) {
  const hasta = sumarDias(otro, -1);
  let rango;
  if (desde === hasta) rango = `solo el ${numDia(desde)}-${mes(desde)}`;
  else if (desde.slice(0, 7) === hasta.slice(0, 7)) rango = `del ${numDia(desde)} al ${numDia(hasta)}-${mes(hasta)}`;
  else rango = `del ${numDia(desde)}-${mes(desde)} al ${numDia(hasta)}-${mes(hasta)}`;
  const inicio = otro.slice(0, 7) === hasta.slice(0, 7) ? `${numDia(otro)}` : `${numDia(otro)}-${mes(otro)}`;
  return `${sujeto} ya ${verbo} un cambio desde el ${fechaConMes(otro)}. Este vale ${rango}; desde el ${inicio} manda el otro.`;
}

const proximaVersion = (filas, desde) => filas.map((f) => f.vale_desde).filter((v) => v > desde).sort()[0] ?? null;

// Lo que conviene saber antes de guardar: que ya hay un cambio programado
// después de este «vale desde», y que un tramo presencial de un día abre el
// consultorio fuera de su horario.
export function avisosDe(cambios, config, nutricionistas) {
  const avisos = [];
  const simulado = aplicarCambios(config, cambios);
  for (const c of cambios) {
    if (c.tipo === 'semana-nutri' || c.tipo === 'semana-consultorio') {
      const nutri = c.tipo === 'semana-nutri' ? c.nutricionistaId : null;
      const otro = proximaVersion(config.semana.filter((s) => s.dia === c.dia && (s.nutricionista_id ?? null) === nutri
        && s.alcance === (nutri ? 'nutri' : 'consultorio')), c.valeDesde);
      const sujeto = nutri ? `Los ${DIAS_PLURAL[c.dia]} de ${nombreDe(nutricionistas, nutri)}`
        : `Los ${DIAS_PLURAL[c.dia]} del consultorio`;
      if (otro) avisos.push(avisoProgramado(sujeto, 'tienen', c.valeDesde, otro));
    } else if (c.tipo === 'ajuste') {
      const otro = proximaVersion(config.ajustes.filter((a) => a.clave === c.clave), c.valeDesde);
      const sujeto = NOMBRE_AJUSTE[c.clave].replace(/^./, (l) => l.toUpperCase());
      if (otro) avisos.push(avisoProgramado(sujeto, 'tiene', c.valeDesde, otro));
    } else if (c.tipo === 'dia-nutri' && c.tramos.length && c.modalidad !== 'video') {
      let dia;
      try { dia = resolverDia(simulado, c.fecha); } catch { continue; }
      const nombre = nombreDe(nutricionistas, c.nutricionistaId);
      const desde = Math.min(...c.tramos.map((t) => t[0]));
      const hasta = Math.max(...c.tramos.map((t) => t[1]));
      if (!dia.clinica) avisos.push(`El consultorio está cerrado ese día: abrirá solo para ${nombre}.`);
      else {
        if (desde < dia.clinica[0]) {
          avisos.push(`El consultorio abre a las ${horaTexto(dia.clinica[0])}: ese día abrirá antes para ${nombre}.`);
        }
        if (hasta > dia.clinica[1]) {
          avisos.push(`El consultorio cierra a las ${horaTexto(dia.clinica[1])}: ese día cerrará más tarde para ${nombre}.`);
        }
      }
    }
  }
  return [...new Set(avisos)];
}
