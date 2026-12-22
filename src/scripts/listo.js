// Pantalla de confirmación de /reservar/listo/: la misma para el pago completo, el mensual y el Plan Parejas.
// Une la spec 2026-12-16-confirmacion-sin-espera (#10) con la parte 5 de la web remasterizada (#16), según
// Alejandro el 21-dic-2026 («Fusionemos, hagamos el tercero»): «✓ Pago aceptado», fecha y hora, modalidad y
// nutricionista, dónde (lo agrega la página con nodoDonde), requisitos (nodoRequisitos), plan y monto, la nota
// de recibos del mensual, «Lo que sigue» (la página lo pone en #ls-sigue-aqui) y un solo botón, dorado,
// «Termina tu registro aquí», que abre WhatsApp de pacientes con el mensaje ya escrito. Sin botones de
// calendario: la invitación llega por correo. Solo arma texto: se puede probar sin navegador.
import { formatoSoles } from '../data/duraciones.js';
import { contacto } from '../data/contacto.js';
import { BOTON_REGISTRO } from '../data/lo-que-sigue.js';
import { NOMBRE_MODALIDAD } from './donde.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const soles = (c) => formatoSoles(Math.round(c / 100));
const donde = (modalidad) => (modalidad === 'video' ? 'por videollamada' : 'en Lince');
const nutri = (x) => x.nutricionista?.nombre ?? 'el equipo';
const nombreDe = (x) => x.nombre ?? `Paciente ${x.orden}`;
const esPareja = (d) => Array.isArray(d.pareja) && d.pareja.length > 0;

export const TEXTO_BOTON = BOTON_REGISTRO;

// Empieza como el mensaje de antes («Hola, acabo de reservar…»), que es lo que el equipo ya ve de quien compró.
export function mensajeRegistro(d) {
  if (esPareja(d)) {
    const citas = d.pareja.map((x) => `${nombreDe(x)}, ${x.etiqueta}, ${donde(x.modalidad)}, con ${nutri(x)}`).join('; ');
    return `Hola, acabamos de reservar el Plan Parejas en la web y queremos terminar nuestro registro: ${citas}. Plan: ${d.titulo}.`;
  }
  return `Hola, acabo de reservar mi primera sesión en la web y quiero terminar mi registro: ${d.etiqueta}, ${donde(d.modalidad)}, con ${nutri(d)}. Plan: ${d.titulo}.`;
}

export const enlaceRegistro = (d) => `https://wa.me/${contacto.whatsappPacientes}?text=${encodeURIComponent(mensajeRegistro(d))}`;

// Dorado (la clase base), como el botón del #16; no el verde de WhatsApp.
const boton = (d) => `<a class="rs-btn" href="${esc(enlaceRegistro(d))}" target="_blank" rel="noopener" style="text-decoration:none">${esc(TEXTO_BOTON)}</a>`;
const nota = (texto) => `<p class="rs-nota">${texto}</p>`;
const etiqueta = '<span class="rs-est rs-est--ok">✓ Pago aceptado</span>';
// Aquí la página pone la caja «Lo que sigue» (LoQueSigue.astro, ya dibujada y oculta).
const HUECO_SIGUE = '<div id="ls-sigue-aqui"></div>';

// --- Plan Parejas: una sola tarjeta para los dos (Alejandro, 22-dic-2026: «debería decir los dos nombres en una
// sola tarjeta, Ana y Luis, aunque hay citas diferentes … se me hace demasiado texto junto»). Lo que coincide
// (día, modalidad y quién atiende, dónde) se dice una vez; lo que no, completo bajo cada persona: nunca se
// inventa un dato común.
const LIMA = 'America/Lima';
const fmtClaveDia = new Intl.DateTimeFormat('en-CA', { timeZone: LIMA });
const fmtDia = new Intl.DateTimeFormat('es-PE', { timeZone: LIMA, weekday: 'long', day: 'numeric', month: 'long' });
const fmtHora = new Intl.DateTimeFormat('es-PE', { timeZone: LIMA, hour: 'numeric', minute: '2-digit', hour12: true });
// El día y la hora de una cita, en Lima; null si la respuesta no trae un `inicio` legible.
function cuando(x) {
  const t = new Date(x.inicio ?? NaN);
  return Number.isNaN(t.getTime()) ? null : { clave: fmtClaveDia.format(t), dia: fmtDia.format(t), hora: fmtHora.format(t) };
}
// «Ana y Luis»; «Ana e Irene» cuando el segundo nombre empieza con el sonido «i».
export function nombresPareja(pareja) {
  const [a, ...resto] = pareja.map(nombreDe);
  if (!resto.length) return a;
  const ultimo = resto.at(-1);
  return `${[a, ...resto.slice(0, -1)].join(', ')} ${/^h?[ií](?![aeoáéó])/i.test(ultimo) ? 'e' : 'y'} ${ultimo}`;
}
const todosIgual = (lista) => lista.every((v) => v === lista[0]);
const claveModalidad = (x) => (x.modalidad === 'video' ? 'video' : 'presencial');
const mismaAtencion = (pareja) => todosIgual(pareja.map((x) => `${x.modalidad}|${x.nutricionista?.id ?? nutri(x)}`));

// Qué «dónde» lleva la tarjeta de Parejas y en qué sitio; la página crea cada nodo (donde.js).
//  · { orden: null, modalidad, meet }   el mismo para los dos, al final de la tarjeta;
//  · { orden: null, modalidad, enlaces } por videollamada y cada quien con su link: el texto una vez y un link por persona;
//  · { orden, modalidad, meet }          distinto en cada cita: va bajo esa persona, en [data-donde="<orden>"].
export function dondePareja(pareja) {
  const porPersona = () => pareja.map((x) => ({ orden: x.orden, modalidad: x.modalidad, meet: x.meet ?? null }));
  if (!todosIgual(pareja.map(claveModalidad))) return porPersona();
  const modalidad = pareja[0].modalidad;
  if (claveModalidad(pareja[0]) === 'presencial') return [{ orden: null, modalidad, meet: null }];
  const links = pareja.map((x) => x.meet ?? null);
  if (todosIgual(links)) return [{ orden: null, modalidad, meet: links[0] }];
  if (links.every(Boolean)) return [{ orden: null, modalidad, enlaces: pareja.map((x) => ({ nombre: nombreDe(x), meet: x.meet })) }];
  return porPersona(); // una ya tiene link y la otra todavía no
}

function tarjetaPareja(d, mensual) {
  const p = d.pareja;
  const citas = p.map(cuando);
  const mismoDia = citas.every(Boolean) && todosIgual(citas.map((c) => c.clave));
  const atencionComun = mismaAtencion(p);
  const dondes = dondePareja(p);
  const atencion = (x) => `<div>${[NOMBRE_MODALIDAD[x.modalidad], `con ${nutri(x)}`].filter(Boolean).map(esc).join(' · ')}</div>`;
  const personas = p.map((x, i) => {
    // Mismo día: solo la hora. Otro día, o sin `inicio`: la fecha completa que mandó el servidor.
    const linea = `<div>${esc(nombreDe(x))} · ${esc(mismoDia ? citas[i].hora : x.etiqueta)}</div>`;
    const hueco = dondes.some((q) => q.orden === x.orden) ? `<div data-donde="${esc(x.orden)}"></div>` : '';
    const propio = (atencionComun ? '' : atencion(x)) + hueco;
    return propio ? `<div class="rs-persona">${linea}${propio}</div>` : linea;
  }).join('');
  return `<div class="rs-resumen rs-resumen--pareja"><b>${esc(nombresPareja(p))}</b>${mismoDia ? `<div>${esc(citas[0].dia)}</div>` : ''}${personas}${atencionComun ? atencion(p[0]) : ''}<div>${esc(d.titulo)} · ${soles(d.monto_centimos)}${mensual ? ' al mes' : ''} por los dos</div></div>`;
}

// Individual: la página agrega el «dónde» dentro de .rs-resumen y los requisitos después.
// Parejas: una tarjeta para los dos (tarjetaPareja; la página le pone el «dónde» con dondePareja) y los
// requisitos en #ls-requisitos.
export function htmlConfirmada(d) {
  const mensual = d.forma_pago === 'mensual';
  if (esPareja(d)) {
    return `
        ${etiqueta}
        <h1>Listo. Las dos sesiones están reservadas.</h1>
        ${tarjetaPareja(d, mensual)}
        <div id="ls-requisitos"></div>
        ${mensual ? nota('Te llega un recibo con cada cobro. Desde ese correo puedes cancelar el plan de uno o de los dos.') : ''}
        ${HUECO_SIGUE}
        ${boton(d)}
        ${nota('Cada uno recibe en su correo la invitación y la confirmación de su cita. Si necesitas mover las citas, escríbenos por WhatsApp.')}`;
  }
  return `
        ${etiqueta}
        <h1>Listo${d.nombre ? `, ${esc(d.nombre)}` : ''}. Tu primera sesión está reservada.</h1>
        <div class="rs-resumen"><div><b>${esc(d.etiqueta)}</b></div><div>${NOMBRE_MODALIDAD[d.modalidad] ?? ''} · con ${esc(nutri(d))}</div><div>${esc(d.titulo)} · ${soles(d.monto_centimos)}${mensual ? ' al mes' : ''}</div></div>
        ${mensual ? nota('Te llega un recibo con cada cobro. Desde ese correo puedes cancelar tu plan cuando quieras.') : ''}
        ${HUECO_SIGUE}
        ${boton(d)}
        ${nota('Si necesitas mover tu cita, escríbenos por WhatsApp.')}`;
}
