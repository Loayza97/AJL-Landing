// Controlador de /agenda/?l=TOKEN: horario → DNI → (ya paciente: confirmar |
// nuevo: datos) → listo. Las horas, el DNI y la cita los decide el servidor.
// Link de pareja (Plan Parejas): horario (bloques de las dos citas seguidas) → confirmar → listo, sin DNI.
import { montarSelector } from './selector-horas.js';
import { NOMBRE_MODALIDAD as MOD, nodoDonde, nodoRequisitos } from './donde.js';
import { validarDatos, hoyEnLima, revisarDocumento, pideConsentimientoTutor } from '../data/validar-datos.js';
import { contacto } from '../data/contacto.js';
import { telefonoCompleto, placeholderTelefono } from '../data/telefono.js';
import { nodoResumen } from './resumen.js';
import { vigilarCampos } from './campos.js';
import { armarFecha } from '../data/fecha-nacimiento.js';
import { mejorarFechas } from './fecha-nacimiento.js';
import { mejorarDesplegables } from './desplegable.js';

const $ = (s) => document.querySelector(s);
const token = new URLSearchParams(location.search).get('l') || '';
// volverA: tras un 409 (hora tomada) el paciente vuelve directo al paso donde
// estaba (conocido o datos) con lo que ya respondió /dni: no repite el DNI ni
// gasta otra consulta del cupo del link.
const estado = { link: null, hora: null, dni: null, tipoDoc: 'dni', selector: null, volverA: null };

function irA(paso) {
  document.querySelectorAll('.rs-paso').forEach((s) => { s.hidden = s.dataset.paso !== paso; });
  window.scrollTo(0, 0);
}

function fin(titulo, detalle, reintentar = false) {
  $('#a-fin-t').textContent = titulo;
  $('#a-fin-d').textContent = detalle;
  $('#a-fin-donde').replaceChildren();
  $('#a-reintentar').hidden = !reintentar;
  irA('fin');
}

// Cuándo empieza cada cita del bloque: la de la persona 1 y, enseguida, la de la 2.
const sumarMin = (iso, min) => new Date(Date.parse(iso) + min * 60000).toISOString();
const esPareja = () => estado.link?.pareja === true;

function pintarResumen() {
  const h = estado.hora;
  const t = estado.link.tipo;
  if (esPareja()) {
    const [n1, n2] = estado.link.nombres;
    $('#a-pareja-citas').replaceChildren(...[[n1, h.inicio], [n2, sumarMin(h.inicio, t.duracion_min)]].map(([n, iso]) => {
      const li = document.createElement('li');
      li.textContent = `${n}: ${etiqueta(iso)}`;
      return li;
    }));
  }
  // El mismo resumen de /reservar/: aquí la cita ya está pagada, así que en vez del precio va «✓ pagada».
  document.querySelectorAll('[data-resumen]').forEach((el) => {
    el.replaceChildren(nodoResumen({ titulo: t.nombre, detalle: `${h.etiqueta} · ${MOD[h.modalidad]} · con ${h.nutricionistaNombre}`, precio: '✓', sufijo: 'pagada' }));
  });
}

const fmt = new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });
const etiqueta = (iso) => { const s = fmt.format(new Date(iso)); return s.charAt(0).toUpperCase() + s.slice(1); };

// Nunca lanza: una caída de red o una respuesta que no es JSON vuelven como
// status 0 / cuerpo vacío, y cada llamador decide qué mensaje mostrar.
async function api(ruta, cuerpo) {
  let r;
  try {
    r = await fetch(ruta, cuerpo ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) } : undefined);
  } catch {
    return { status: 0, d: {} };
  }
  let d = {};
  try { d = await r.json(); } catch {}
  return { status: r.status, d };
}

const MSJ_RED = 'No pudimos conectarnos. Revisa tu conexión e inténtalo de nuevo.';
const MSJ_RED_CONFIRMAR = 'No pudimos confirmar por un problema de conexión. Si te llega el correo de confirmación, tu cita ya quedó agendada; si no, inténtalo de nuevo.';

function linkNoVigente() {
  fin('Este link ya no sirve', 'Ya se usó o venció. Escríbenos por WhatsApp y lo reactivamos.');
}

async function confirmar(datos, errorSel) {
  const btns = document.querySelectorAll('.rs-btn');
  btns.forEach((b) => { b.disabled = true; });
  const h = estado.hora;
  const { status, d } = await api('/api/agenda/confirmar', { l: token, inicio: h.inicio, modalidad: h.modalidad, nutricionista: h.nutricionista, dni: estado.dni, tipo_documento: estado.tipoDoc, datos });
  btns.forEach((b) => { b.disabled = false; });
  if (status === 0) {
    $(errorSel).textContent = MSJ_RED_CONFIRMAR;
  } else if (status === 200 && d.pareja) {
    listoPareja(d);
  } else if (status === 200) {
    $('#a-listo').textContent = `${d.etiqueta} · ${d.titulo} · ${MOD[d.modalidad]} · con ${d.nutricionista}`;
    $('#a-listo').append(nodoDonde(d.modalidad, d.meet));
    $('#a-listo').after(nodoRequisitos(d.modalidad));
    const donde = d.modalidad === 'video' ? 'por videollamada' : 'en el consultorio de Lince';
    // «viernes, 16 de octubre, 5:00 p. m.» → «el viernes 16 de octubre a las 5:00 p. m.»
    const f = d.etiqueta.match(/^(\S+), (.+), (\d.+)$/);
    const cuando = f ? `el ${f[1]} ${f[2]} ${f[3].startsWith('1:') ? 'a la' : 'a las'} ${f[3]}` : d.etiqueta;
    // Lo que agendó, en minúscula para la frase: «mi control de 30 min», «mi sesión de 1 hora».
    const que = d.titulo ? d.titulo.charAt(0).toLowerCase() + d.titulo.slice(1) : 'cita';
    const texto = `Hola, ya agendé mi ${que} para ${cuando} con ${d.nutricionista} ${donde}.`;
    $('#a-wa').href = `https://wa.me/${contacto.whatsappPacientes}?text=${encodeURIComponent(texto)}`;
    $('#a-gcal').href = d.google_calendar;
    $('#a-ics').href = d.ics;
    irA('listo');
  } else if (status === 409) {
    estado.volverA = esPareja() ? 'pareja' : datos ? 'datos' : 'conocido';
    $('#a-error-horario').textContent = d.error || 'Esa hora acaba de ocuparse. Elige otra.';
    irA('horario');
    estado.selector.recargar();
  } else if (status === 410) {
    linkNoVigente();
  } else if (d.motivo === 'datos') {
    irA('datos');
  } else {
    $(errorSel).textContent = d.error || 'No pudimos agendar tu cita. Intenta en un momento.';
  }
}

$('#a-form-dni').addEventListener('submit', async (e) => {
  e.preventDefault();
  const tipoDoc = $('#a-tipo-doc').value;
  const doc = revisarDocumento(tipoDoc, $('#a-dni').value);
  if (!doc.ok) { $('#a-error-dni').textContent = doc.error; return; }
  const dni = doc.documento;
  $('#a-error-dni').textContent = '';
  const { status, d } = await api('/api/agenda/dni', { l: token, dni, tipo_documento: tipoDoc });
  if (status === 410) return linkNoVigente();
  if (status === 0) { $('#a-error-dni').textContent = MSJ_RED; return; }
  if (status !== 200) { $('#a-error-dni').textContent = d.error || 'No pudimos revisar tu DNI. Intenta de nuevo.'; return; }
  estado.dni = dni;
  estado.tipoDoc = tipoDoc;
  estado.volverA = null;
  if (!d.conocido) return irA('datos');
  $('#a-hola').textContent = `Hola, ${d.nombre}`;
  const lista = $('#a-contactos');
  lista.replaceChildren(...[d.email, d.whatsapp].map((t) => { const li = document.createElement('li'); li.textContent = t; return li; }));
  irA('conocido');
});

$('#a-confirmar-conocido').addEventListener('click', () => confirmar(undefined, '#a-error-conocido'));
$('#a-confirmar-pareja').addEventListener('click', () => confirmar(undefined, '#a-error-pareja'));

// Las dos citas quedaron agendadas: una línea y un calendario (.ics) por persona.
function listoPareja(d) {
  $('#a-listo-t').textContent = 'Las dos citas están agendadas';
  $('#a-listo-d').textContent = 'Cada uno recibe la invitación en su correo. Ya están también en nuestro calendario.';
  const detalle = document.createElement('div');
  detalle.textContent = `${d.titulo} · ${MOD[d.modalidad]} · con ${d.nutricionista}`;
  // Por videollamada cada cita tiene su propio Meet; en el consultorio, la dirección va una vez.
  const video = d.modalidad === 'video';
  const lineas = d.citas.flatMap((c) => {
    const b = document.createElement('b');
    b.textContent = `${c.nombre}: ${c.etiqueta}`;
    return video ? [b, nodoDonde('video', c.meet)] : [b, document.createElement('br')];
  });
  $('#a-listo').replaceChildren(detalle, ...lineas, ...(video ? [] : [nodoDonde(d.modalidad, null)]));
  $('#a-listo').after(nodoRequisitos(d.modalidad));
  const donde = d.modalidad === 'video' ? 'por videollamada' : 'en el consultorio de Lince';
  const que = d.titulo ? d.titulo.charAt(0).toLowerCase() + d.titulo.slice(1) : 'cita';
  const citas = d.citas.map((c) => `${c.nombre}, ${c.etiqueta}`).join('; ');
  const texto = `Hola, ya agendamos nuestras citas (${que}) con ${d.nutricionista} ${donde}: ${citas}.`;
  $('#a-wa').href = `https://wa.me/${contacto.whatsappPacientes}?text=${encodeURIComponent(texto)}`;
  // El enlace de Google Calendar de la respuesta es solo el de la primera cita: aquí va un .ics por persona.
  $('#a-gcal').hidden = true;
  $('#a-ics').hidden = true;
  $('#a-ics-pareja').replaceChildren(...d.citas.map((c) => {
    const a = document.createElement('a');
    a.className = 'rs-btn rs-btn--ghost';
    a.href = c.ics;
    a.textContent = `Calendario de ${c.nombre} (.ics)`;
    return a;
  }));
  irA('listo');
}

$('#a-pais').addEventListener('change', () => { $('#a-whatsapp').placeholder = placeholderTelefono($('#a-pais').value); });

// AAAA-MM-DD desde la caja «DD / MM / AAAA» (FechaNacimiento.astro), como mandaban las tres listas.
const nacimientoAgenda = () => armarFecha($('#a-nac-dia').value, $('#a-nac-mes').value, $('#a-nac-anio').value);
mejorarFechas($('#a-form-datos'));
// Listas propias de documento y país (src/scripts/desplegable.js), en los dos formularios.
mejorarDesplegables($('#a-form-dni'));
mejorarDesplegables($('#a-form-datos'));
// Paciente menor de 14: casilla del padre, madre o tutor (política de privacidad, sección 10).
function sincronizarTutor() {
  $('#a-l-tutor').hidden = !pideConsentimientoTutor(nacimientoAgenda(), hoyEnLima(new Date()));
}
for (const s of ['dia', 'mes', 'anio']) $(`#a-nac-${s}`).addEventListener('input', sincronizarTutor);
sincronizarTutor();
window.addEventListener('pageshow', sincronizarTutor);

$('#a-form-datos').addEventListener('submit', (e) => {
  e.preventDefault();
  const whatsapp = telefonoCompleto($('#a-pais').value, $('#a-whatsapp').value);
  const datos = {
    apellido_paterno: $('#a-paterno').value, apellido_materno: $('#a-materno').value, nombres: $('#a-nombres').value,
    email: $('#a-email').value, whatsapp,
    fecha_nacimiento: nacimientoAgenda(),
    consentimiento_tutor: !$('#a-l-tutor').hidden && $('#a-tutor').checked,
    acepto: $('#a-acepto').checked,
  };
  const v = validarDatos({ ...datos, tipo_documento: estado.tipoDoc, documento: estado.dni }, hoyEnLima(new Date()), { pago: false });
  if (!v.ok) { $('#a-error-datos').textContent = v.error; return; }
  $('#a-error-datos').textContent = '';
  confirmar(datos, '#a-error-datos');
});

$('#a-reintentar').addEventListener('click', () => { irA('cargando'); iniciar(); });

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-volver], [data-ir]');
  if (b) irA(b.dataset.volver || b.dataset.ir);
});

async function iniciar() {
  if (!token) return fin('Falta el link', 'Abre el link completo que te mandamos por WhatsApp.');
  const { status, d } = await api(`/api/agenda/link?l=${encodeURIComponent(token)}`);
  if (status === 0) return fin('No pudimos abrir tu link', MSJ_RED, true);
  if (status === 404) return fin('Este link no existe', d.error || 'Escríbenos por WhatsApp y te mandamos uno nuevo.');
  if (status !== 200) return fin('No pudimos abrir tu link', 'Intenta de nuevo en un momento.');
  estado.link = d;
  if (d.estado === 'agendado' && d.pareja) {
    fin('Este link ya se usó', `Con él se agendaron las citas de ${d.nombres.join(' y ')}, desde el ${d.cita.etiqueta}, ${MOD[d.cita.modalidad]}, con ${d.cita.nutricionista}. Si hay que cambiarlas, escríbenos.`);
    return $('#a-fin-donde').append(nodoDonde(d.cita.modalidad, d.cita.meet));
  }
  if (d.estado === 'agendado') {
    fin('Este link ya se usó', `Con él se agendó tu cita: ${d.cita.etiqueta}, ${MOD[d.cita.modalidad]}, con ${d.cita.nutricionista}. Si necesitas cambiarla, escríbenos.`);
    return $('#a-fin-donde').append(nodoDonde(d.cita.modalidad, d.cita.meet));
  }
  if (d.estado === 'vencido') return fin('Este link venció', 'Escríbenos por WhatsApp y lo reactivamos.');
  $('#a-tipo').textContent = `${d.tipo.nombre} · ${d.tipo.etiqueta}`;
  if (d.pareja) {
    $('#a-horario-t').textContent = 'Agenda las dos citas';
    $('#a-horario-d').textContent = `Elige la hora para ${d.nombres[0]} y ${d.nombres[1]}. Las sesiones van seguidas.`;
  }
  estado.selector = montarSelector($('#a-selector'), {
    // Pareja: cada hora es el inicio del bloque de las dos citas (1 h para 30 min, 2 h para 60 min).
    bloqueMin: d.pareja ? 2 * d.tipo.duracion_min : null,
    modalidades: d.tipo.modalidades,
    // Elegida de entrada por turnos al crear el link; el paciente puede cambiarla o quitarla.
    nutricionista: d.nutricionista_sugerida || '',
    urlHoras: (p) => { p.set('l', token); return `/api/agenda/horas?${p}`; },
    // El link venció o se usó en otra pestaña mientras elegía: pantalla de link no vigente.
    onError: (status) => { if (status !== 410) return false; linkNoVigente(); return true; },
    onElegir: (h) => {
      estado.hora = { ...h, etiqueta: etiqueta(h.inicio) };
      $('#a-error-horario').textContent = '';
      pintarResumen();
      if (esPareja()) return irA('pareja');
      irA(estado.dni && estado.volverA ? estado.volverA : 'dni');
    },
  });
  irA('horario');
}

iniciar();

$('#a-tipo-doc').addEventListener('change', () => {
  const dni = $('#a-tipo-doc').value === 'dni';
  $('#a-dni').inputMode = dni ? 'numeric' : 'text';
  $('#a-dni').maxLength = dni ? 10 : 14;
  $('#a-dni').placeholder = dni ? '8 dígitos' : '';
  $('#a-error-dni').textContent = '';
});

// El ✓ verde de los campos válidos (solo pinta; los errores se siguen diciendo al enviar).
vigilarCampos();
