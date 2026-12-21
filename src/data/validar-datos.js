// Validación de los datos del paso 4 de /reservar. La usan el navegador (para
// avisar antes) y el servidor (que es el que decide). Sin dependencias.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const NOMBRE = /^(?=.*\p{L})[\p{L}\p{M}' .-]{2,60}$/u;
const DOCUMENTO = { dni: /^\d{8}$/, ce: /^[A-Z0-9]{9,12}$/, pasaporte: /^[A-Z0-9]{6,12}$/ };

const limpio = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').replace(/[’ʼ‘]/g, "'");
const mal = (error) => ({ ok: false, error });

// Las mismas reglas, campo por campo, para el ✓ verde de los formularios (src/data/campo-valido.js).
export const esNombre = (valor) => NOMBRE.test(limpio(valor));
export const esCorreo = (valor) => EMAIL.test(String(valor ?? '').trim().toLowerCase());

export const hoyEnLima = (fecha) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(fecha);

function fechaReal(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [a, m, d] = s.split('-').map(Number);
  const f = new Date(Date.UTC(a, m - 1, d));
  return f.getUTCFullYear() === a && f.getUTCMonth() === m - 1 && f.getUTCDate() === d;
}

function edad(nacimiento, hoy) {
  const [a, m, d] = nacimiento.split('-').map(Number);
  const [ha, hm, hd] = hoy.split('-').map(Number);
  return ha - a - (hm < m || (hm === m && hd < d) ? 1 : 0);
}

// Tipo y número de documento, ya limpio (sin espacios, puntos ni guiones, en
// mayúsculas). Lo usan /reservar y los links de agenda.
export function revisarDocumento(tipo, valor) {
  if (!Object.hasOwn(DOCUMENTO, String(tipo ?? ''))) return mal('Elige tu tipo de documento.');
  const documento = String(valor ?? '').replace(/[\s.-]+/g, '').toUpperCase();
  if (!DOCUMENTO[tipo].test(documento)) {
    return mal(tipo === 'dni' ? 'Escribe tu DNI (8 dígitos).' : 'Revisa el número de tu documento.');
  }
  return { ok: true, documento };
}

// Nombres, apellidos y documento de una persona. `quien` cambia el texto del error («tus» / «del paciente»).
function persona(nombresV, paternoV, maternoV, tipoV, docV, deTi) {
  const nombres = limpio(nombresV);
  const paterno = limpio(paternoV);
  const materno = limpio(maternoV);
  if (!NOMBRE.test(nombres)) return mal(deTi ? 'Escribe tus nombres.' : 'Escribe los nombres del paciente.');
  if (!NOMBRE.test(paterno)) return mal(deTi ? 'Escribe tu apellido paterno.' : 'Escribe los apellidos del paciente.');
  if (materno && !NOMBRE.test(materno)) return mal('Revisa tu apellido materno.');
  const tipo = String(tipoV ?? '');
  const doc = revisarDocumento(tipo, docV);
  if (!doc.ok) return deTi ? doc : mal(doc.error.replace('Elige tu', 'Elige el').replace('Escribe tu DNI', 'Escribe el DNI del paciente').replace('de tu documento', 'del documento del paciente').replace('tu documento', 'el documento del paciente'));
  return { ok: true, nombres, paterno, materno, tipo, documento: doc.documento };
}

function nacimientoValido(valor, hoyLima, deTi) {
  const nacimiento = String(valor ?? '').trim();
  const error = mal(deTi ? 'Revisa tu fecha de nacimiento.' : 'Revisa la fecha de nacimiento del paciente.');
  if (!fechaReal(nacimiento)) return error;
  const anios = edad(nacimiento, hoyLima);
  if (anios < 5 || anios > 100) return error; // desde los 5 años, con un adulto (decisión 3 del rediseño web, 22-nov-2026)
  return { ok: true, nacimiento };
}

// Menores de 14: el consentimiento para tratar sus datos lo da el padre, la madre o el tutor (Reglamento de la
// Ley 29733, DS 016-2024-JUS; política de privacidad, sección 10). El navegador lo usa para mostrar la casilla.
export const EDAD_CONSENTIMIENTO_PROPIO = 14;
const MAYORIA_DE_EDAD = 18; // quien paga en /reservar/ (Alejandro, 22-nov-2026)
const ERROR_MENOR_PAGA = 'Quien paga tiene que ser mayor de edad. Escribe primero los datos de un adulto; si la sesión es para un menor, elige «Para otra persona».';
export const pideConsentimientoTutor = (nacimiento, hoyLima) =>
  fechaReal(String(nacimiento ?? '')) && edad(nacimiento, hoyLima) < EDAD_CONSENTIMIENTO_PROPIO;

// Paso 4 «Datos de pago» (spec 2026-11-10; campos del 21-dic-2026): primero quien paga (sus datos van a Mercado
// Pago), con su fecha de nacimiento siempre: tiene que ser mayor de edad, pague para quien pague. Si la sesión no
// es para él (para_mi === false), el paciente: nombres, apellidos en un solo campo (van en apellido_paterno, con el
// materno vacío), documento y fecha. cliente = el paciente; su correo es el suyo o, si no lo dio, el de quien paga, y su WhatsApp el de quien paga.
// Paciente de menos de 14 años: hace falta consentimiento_tutor === true. Otra persona de 14 o más: hace falta
// autorizo_paciente === true. /agenda/ no cobra y pasa { pago: false }: ahí los datos son del paciente.

// Datos de quien paga (nombres, apellidos, documento, WhatsApp y correo); la fecha de nacimiento la suma validarDatos.
// La usan validarDatos y, en parejas, validarDatosPareja cuando paga otra persona.
function validarPagador(d) {
  const p = persona(d.nombres, d.apellido_paterno, d.apellido_materno, d.tipo_documento, d.documento, true);
  if (!p.ok) return p;
  const whatsapp = String(d.whatsapp ?? '').replace(/[^\d+]/g, '');
  if (!/^\+?\d{9,15}$/.test(whatsapp)) return mal('Revisa tu número de WhatsApp.');
  const email = String(d.email ?? '').trim().toLowerCase();
  if (!EMAIL.test(email)) return mal('Revisa tu correo.');
  const pagador = { nombres: p.nombres, apellido_paterno: p.paterno, apellido_materno: p.materno || null,
    tipo_documento: p.tipo, documento: p.documento, whatsapp, email };
  return { ok: true, p, pagador };
}

export function validarDatos(d, hoyLima, { pago = true } = {}) {
  const vp = validarPagador(d);
  if (!vp.ok) return vp;
  const { p, pagador } = vp;
  const { whatsapp, email } = pagador;
  const paraMi = d.para_mi !== false;
  const suya = nacimientoValido(d.fecha_nacimiento, hoyLima, true);
  if (!suya.ok) return suya;
  if (pago && edad(suya.nacimiento, hoyLima) < MAYORIA_DE_EDAD) return mal(ERROR_MENOR_PAGA);
  pagador.fecha_nacimiento = suya.nacimiento;
  let paciente = { ...p, nacimiento: suya.nacimiento, email };
  if (!paraMi) {
    const q = persona(d.paciente_nombres, d.paciente_apellidos, '', d.paciente_tipo_documento, d.paciente_documento, false);
    if (!q.ok) return q;
    const n = nacimientoValido(d.paciente_fecha_nacimiento, hoyLima, false);
    if (!n.ok) return n;
    const correo = String(d.paciente_email ?? '').trim().toLowerCase();
    if (correo && !EMAIL.test(correo)) return mal('Revisa el correo del paciente.');
    paciente = { ...q, nacimiento: n.nacimiento, email: correo || email };
  }
  const consentimientoTutor = pideConsentimientoTutor(paciente.nacimiento, hoyLima);
  if (consentimientoTutor && d.consentimiento_tutor !== true) {
    return mal('Para continuar, marca la casilla de consentimiento del padre, madre o tutor.');
  }
  if (!paraMi && !consentimientoTutor && d.autorizo_paciente !== true) {
    return mal('Para continuar, marca que tienes la autorización del paciente para compartir sus datos.');
  }
  if (d.acepto !== true) return mal('Para continuar, acepta las condiciones del servicio.');
  return {
    ok: true,
    paraMi,
    consentimientoTutor,
    pagador,
    cliente: {
      nombre: [paciente.nombres, paciente.paterno, paciente.materno].filter(Boolean).join(' '), nombres: paciente.nombres,
      apellido_paterno: paciente.paterno, apellido_materno: paciente.materno || null, fecha_nacimiento: paciente.nacimiento,
      tipo_documento: paciente.tipo, dni: paciente.documento, whatsapp, email: paciente.email,
    },
  };
}

// Plan Parejas (spec 2026-12-02, «Compra»): datos del Paciente 1 y del Paciente 2, y quién paga
// ('p1' | 'p2' | 'otro'). Cada paciente pasa por validarDatos con las reglas de hoy (menor de edad,
// consentimiento del tutor); el paciente que paga, además, tiene que ser mayor de edad. Si paga otra
// persona, sus datos van en `pagador`, con las reglas de quien paga pero sin fecha de nacimiento. Documentos y
// WhatsApp distintos entre los dos pacientes. `autorizo_p2`: quien compra declara tener la autorización
// de la otra persona para compartir sus datos.
// Devuelve { ok, pacientes: [cliente1, cliente2], pagador, quienPaga } o { ok: false, error, campo }.
const QUIEN_PAGA = ['p1', 'p2', 'otro'];
const MENOR_PAGA = /^Quien paga tiene que ser mayor de edad/;
const ultimos9 = (w) => w.replace(/\D/g, '').slice(-9);

// Los errores de cada paciente se escriben para quien compra, no para el paciente: «Revisa tu correo»
// pasa a «revisa el correo». Los mensajes del flujo individual no cambian.
const TERCERA = [[/\bde tu documento/, 'del documento'], [/\btus nombres/, 'los nombres'], [/\btu apellido/, 'el apellido'], [/\btu fecha/, 'la fecha'], [/\btu DNI/, 'el DNI'],
  [/\btu tipo/, 'el tipo'], [/\btu documento/, 'el documento'], [/\btu número/, 'el número'], [/\btu correo/, 'el correo']];
const enTerceraPersona = (msg) => {
  let t = msg;
  for (const [re, por] of TERCERA) t = t.replace(re, por);
  return /^[A-ZÁÉÍÓÚ][a-záéíóúñ]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t;
};

export function validarDatosPareja(d, hoyLima) {
  const quienPaga = String(d?.quien_paga ?? '');
  if (!QUIEN_PAGA.includes(quienPaga)) return { ...mal('Elige quién paga.'), campo: 'quien_paga' };
  const pacientes = [];
  let pagador = null;
  for (const [i, clave] of [[1, 'p1'], [2, 'p2']]) {
    const p = d[clave] ?? {};
    const paga = quienPaga === clave;
    const v = validarDatos({ ...p, para_mi: true, acepto: true, consentimiento_tutor: p.consentimiento_tutor === true }, hoyLima, { pago: paga });
    if (!v.ok) {
      const error = MENOR_PAGA.test(v.error)
        ? 'Quien paga tiene que ser mayor de edad. Si es menor, elige «Otra persona» en quién paga y escribe los datos de un adulto.'
        : `Paciente ${i}: ${enTerceraPersona(v.error)}`;
      return { ...mal(error), campo: clave };
    }
    pacientes.push(v.cliente);
    if (paga) pagador = v.pagador;
  }
  if (pacientes[0].dni === pacientes[1].dni) {
    return { ...mal('El documento del Paciente 2 es el mismo del Paciente 1. Cada uno escribe el suyo.'), campo: 'p2.documento' };
  }
  if (ultimos9(pacientes[0].whatsapp) === ultimos9(pacientes[1].whatsapp)) {
    return { ...mal('El WhatsApp del Paciente 2 es el mismo del Paciente 1. Cada uno escribe el suyo.'), campo: 'p2.whatsapp' };
  }
  if (quienPaga === 'otro') {
    // Los mismos datos y errores de quien paga en el flujo individual, sin fecha de nacimiento.
    const v = validarPagador(d.pagador ?? {});
    if (!v.ok) return { ...v, campo: 'pagador' };
    pagador = v.pagador;
  }
  if (d.autorizo_p2 !== true) {
    return { ...mal('Para continuar, marca que tienes la autorización de la otra persona para compartir sus datos.'), campo: 'autorizo_p2' };
  }
  if (d.acepto !== true) return mal('Para continuar, acepta las condiciones del servicio.');
  return { ok: true, pacientes, pagador, quienPaga };
}
