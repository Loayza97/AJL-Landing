// ─── Recurso gratis «tu plan de 2 días» ─────────────────────────────────────
// Textos, validaciones y cálculo que usan a la vez la página (/plan-2-dias/) y el
// servidor (/api/plan-2-dias). Un solo lugar: si cambia la fórmula, cambia en ambos.
//
// Reglas del cálculo:
// - Harris-Benedict con el peso corregido de consulta; factores 1,1 / 1,2 / 1,3 según
//   «Sin contar el ejercicio, ¿cómo es tu día?»; se restan 200 a mujeres y 250 a hombres;
//   un solo piso, 1 200; sin mínimos por género.
// - 7 niveles de 1 200 a 2 400. Se entrega el más cercano; en el punto medio exacto baja
//   (1 300 → 1 200; 1 301 → 1 400); más de 2 500 → 2 400.
// - Menores de 18 no reciben dieta ni correos. No se filtra por peso bajo.
// - Proteína: 1,5 g por kilo de peso ajustado como referencia; nunca decir que el plan
//   gratis la cumple.
import menus from './menus-dos-dias.js';

export const RECURSO_ID = 'plan-2-dias';
export const NIVELES = [1200, 1400, 1600, 1800, 2000, 2200, 2400];
export const PISO = 1200;
export const RESTA = { mujer: 200, hombre: 250 };
export const PROTEINA_G_KG = 1.5;
// Con qué versión de la fórmula se calculó cada plan. Cambia cuando cambie el cálculo: niveles, piso,
// resta, factores, peso corregido o redondeo.
export const VERSION_FORMULA = 'formula-2026-12-27';

export const ACTIVIDADES = [
  { id: 'sentado', texto: 'Paso casi todo el día sentado', factor: 1.1 },
  { id: 'camino', texto: 'Me siento, pero camino bastante', factor: 1.2 },
  { id: 'de-pie', texto: 'Trabajo de pie o en movimiento', factor: 1.3 },
];

// «¿Cuál es tu mayor reto con tu alimentación hoy?» (19-dic: formulario cerrado).
export const RETOS = [
  { id: 'calle', texto: 'Como en la calle o salgo seguido' },
  { id: 'antojos', texto: 'Me ganan los antojos o la ansiedad' },
  { id: 'rebote', texto: 'Empiezo bien, pero lo dejo y vuelvo a subir' },
  { id: 'tiempo', texto: 'No tengo tiempo para cocinar' },
  { id: 'que-comer', texto: 'No sé qué comer' },
];

// El verbo de la acción vive solo aquí. Lo usan el botón de la pantalla del reto, el título de la calculadora
// (antes de «plan de 2 días», que va en dorado) y la carga.
export const VERBO = { botonReto: 'Diseñar mi plan', tituloCalculadora: 'Ahora diseñemos tu', cargando: 'Diseñando tu plan…' };
// Para qué pedimos peso, talla, fecha y sexo.
export const RAZON_DATOS = 'Con estos datos calculamos tu requerimiento nutricional y armamos tu plan.';
// Aviso junto al campo del correo. La cifra es la de la serie real: correos 1 a 7, uno al día (server/recursos/correos.mjs).
// Hoy no se muestra (F4).
export const AVISO_CORREOS = 'Aquí llegan tu plan y 7 días de ejemplos.';

// Casilla opcional, sin marcar, junto a la obligatoria.
export const NOVEDADES_TEXTO = 'Opcional: quiero recibir por correo regalos, descuentos y novedades de AJL.';
// Casilla obligatoria, en la pantalla del correo y sin marcar. «el uso de mis datos» enlaza la política; novedades va aparte.
// Lleva la declaración de edad porque los
// correos empiezan antes de la calculadora, que es donde la fecha de nacimiento lo comprueba.
export const AVISO_TEXTO = 'Soy mayor de 18 y acepto el uso de mis datos para diseñar mi plan gratuito.';
export const AVISO_ENLACE = 'el uso de mis datos';
export const VERSION_PERMISOS = 'plan-2-dias-2026-12-27'; // b: «Soy mayor de 18 y acepto…»; c: opcional sin contacto; 27: opcional «regalos, descuentos y novedades»

// ── «Ya pediste tu plan» (28-dic-2026) ──
export const AVISO_YA_PIDIO = {
  titulo: 'Ya se pidió un plan con ese contacto',
  cuerpo: (correo) => `Si es tuyo, te lo enviamos a ${correo}.`,
  si: 'Sí, envíenmelo',
  no: 'No es mi correo',
  seguir: 'Armar un plan nuevo',
  // Solo dice que se envió si el servidor respondió que salió.
  resultado: (enviado, correo) => (enviado
    ? `Listo, te lo enviamos a ${correo}. Revisa también la carpeta de spam.`
    : 'No pudimos enviarlo ahora. Puedes seguir y armar tu plan aquí.'),
};

// Aviso del propio celular (memoria-plan.js).
export const EN_ESTE_CELULAR = {
  conPlan: 'Ya pediste tu plan en este navegador.',
  sinPlan: 'Dejamos llenos los datos que escribiste aquí.',
  ver: 'Ver mi plan',
  noSoyYo: 'No soy yo',
};

// Datos llenos al abrir el enlace personal del correo, en cualquier celular.
export const TUS_DATOS = {
  texto: (correo, whatsapp) => `Estos son los datos de tu pedido. Correo: ${correo}${whatsapp ? `. WhatsApp: ${whatsapp}` : ''}. Si algo cambió, corrígelo y te mostramos tu plan actualizado.`,
  ver: 'Ver el plan que ya tengo',
};

// ── Validaciones (las mismas en la página y en el servidor) ──
export const limpiarNombre = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
export const nombreValido = (s) => /^[\p{L}][\p{L} '.-]{0,59}$/u.test(limpiarNombre(s));
export const primerNombre = (s) => limpiarNombre(s).split(' ')[0] || '';
export const limpiarEmail = (s) => String(s ?? '').trim().toLowerCase().slice(0, 120);
export const emailValido = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(limpiarEmail(s));
export const whatsappValido = (s) => /^\+\d{9,15}$/.test(String(s ?? '')) && (!String(s).startsWith('+51') || /^\+519\d{8}$/.test(String(s)));

/** Número con coma o punto; null si no es número. */
export const numero = (v) => {
  const n = parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

/** Edad cumplida a la fecha `hoy` desde 'AAAA-MM-DD'; null si la fecha no existe, es futura o da más de 100. */
export function edadDe(nacimiento, hoy = new Date()) {
  const q = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(nacimiento ?? ''));
  if (!q) return null;
  const [y, m, d] = [+q[1], +q[2], +q[3]];
  const n = new Date(Date.UTC(y, m - 1, d));
  if (n.getUTCMonth() !== m - 1 || n.getUTCDate() !== d) return null;
  const hy = hoy.getUTCFullYear(), hm = hoy.getUTCMonth() + 1, hd = hoy.getUTCDate();
  const e = hy - y - (hm < m || (hm === m && hd < d) ? 1 : 0);
  return e < 0 || e > 100 ? null : e;
}

/** Peso corregido de consulta (PRD-PLAN-AJL 6.3): IMC ≤ 25, el real; < 30, el de IMC 25; ≥ 30, el promedio. */
export function pesoCorregido(peso, tallaCm) {
  const m = tallaCm / 100, imc = peso / (m * m), p25 = 25 * m * m;
  return imc <= 25 ? peso : imc < 30 ? p25 : (peso + p25) / 2;
}

/** Nivel más cercano; el punto medio exacto baja; de 1 200 a 2 400. */
export function nivelDe(kcal) {
  return Math.min(2400, Math.max(1200, Math.ceil((kcal - 100) / 200) * 200));
}

/**
 * Revisa los datos de la calculadora y calcula. Devuelve { ok:false, error } con el texto para la
 * persona, o { ok:true, edad, menor, kcal, nivel, pesoAjustado, proteinaRef }.
 * datos: { sexo: 'mujer'|'hombre', peso, talla, nacimiento: 'AAAA-MM-DD', actividad }
 */
export function calcular(datos, hoy = new Date()) {
  const peso = numero(datos?.peso);
  let talla = numero(datos?.talla);
  if (talla !== null && talla < 3) talla *= 100;          // escribió 1,62 en metros
  const act = ACTIVIDADES.find((a) => a.id === datos?.actividad);
  const sexo = datos?.sexo === 'hombre' || datos?.sexo === 'mujer' ? datos.sexo : null;
  if (!peso || !talla || !datos?.nacimiento || !sexo || !act) return { ok: false, error: 'Completa todos tus datos para ver tu plan.' };
  const edad = edadDe(datos.nacimiento, hoy);
  if (edad === null) return { ok: false, error: 'Revisa tu fecha de nacimiento: día, mes y año.' };
  if (peso < 25 || peso > 350 || talla < 100 || talla > 230) return { ok: false, error: 'Revisa tu peso y tu talla: algún dato no parece correcto.' };
  const q = pesoCorregido(peso, talla);
  const hombre = sexo === 'hombre';
  const basal = hombre ? 66.5 + 13.7 * q + 5 * talla - 6.8 * edad : 655 + 9.6 * q + 1.8 * talla - 4.7 * edad;
  const kcal = Math.max(basal * act.factor - RESTA[sexo], PISO);
  return {
    ok: true, edad, menor: edad < 18, kcal: Math.round(kcal), nivel: nivelDe(kcal),
    talla: Math.round(talla * 10) / 10, pesoAjustado: Math.round(q * 10) / 10,
    proteinaRef: Math.round(q * PROTEINA_G_KG),
  };
}

/** Los dos días del nivel: { casa, calle }, tal como salen del banco aprobado (23-dic-2026). */
export function diasDelNivel(nivel) {
  const d = menus.dias.filter((x) => x.nivel === nivel);
  return { casa: d.find((x) => x.dia === 'casa'), calle: d.find((x) => x.dia === 'calle') };
}

export const formatoMiles = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');

// Macros del día para el resultado (prueba 2, 25-dic-2026): «76 g», o «76 a 80 g» si los dos días difieren.
export const gramos = (g) => `${Math.round(g)} g`;

// Frase de la proteína: cuánta trae el día y que en consulta se ajusta al peso.
export const fraseProteina = (casa, calle) =>
  `Proteína: tu día en casa trae unos ${casa} g y tu día en la calle, unos ${calle} g. En consulta la ajustamos a tu peso.`;
