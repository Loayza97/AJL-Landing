// Pruebas del flujo de /reservar/ en el navegador (src/scripts/reservar.js y
// selector-horas.js) con un DOM falso mínimo, sin dependencias. Cubren los dos
// bugs del pago de la auditoría del 23-nov-2026:
//   1. «Pagar» quedaba desactivado al volver al paso 4 tras una hora vencida (410).
//   2. Un doble toque en una hora mandaba dos «apartar» y retenía dos horas.
import { test } from 'node:test';
import assert from 'node:assert/strict';

// Elemento falso: guarda lo que el script le escribe y los listeners que registra.
function elemento(id = '') {
  const listeners = {};
  const hijos = new Map();
  const el = {
    id, textContent: '', innerHTML: '', hidden: false, disabled: false, checked: false, value: '',
    placeholder: '', className: '', inputMode: '', maxLength: 0, dataset: {}, style: {},
    classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
    addEventListener(tipo, fn) { (listeners[tipo] ??= []).push(fn); },
    disparar(tipo, evento) { return Promise.all((listeners[tipo] ?? []).map((fn) => fn(evento))); },
    append() {}, replaceChildren() {}, setAttribute() {}, getAttribute: () => null, focus() {}, scrollIntoView() {}, showModal() {}, close() {},
    click() { el.clics = (el.clics ?? 0) + 1; },
    querySelector(s) { if (!hijos.has(s)) hijos.set(s, elemento(s)); return hijos.get(s); },
    querySelectorAll: () => [],
    closest: () => null,
  };
  return el;
}

// Documento falso: un elemento por selector, creado al vuelo y siempre el mismo.
// grupos: lo que devuelve querySelectorAll para algunos selectores (los demás, nada).
function documentoFalso(catalogo, grupos = {}) {
  const porSelector = new Map();
  const doc = elemento('document');
  const tomar = (s) => { if (!porSelector.has(s)) porSelector.set(s, elemento(s)); return porSelector.get(s); };
  doc.querySelector = (s) => tomar(s);
  doc.querySelectorAll = (s) => grupos[s] ?? [];
  doc.getElementById = (id) => (id === 'catalogo' ? { textContent: JSON.stringify(catalogo) } : tomar(`#${id}`));
  doc.createElement = () => elemento();
  doc.createDocumentFragment = () => elemento();
  return { doc, tomar };
}

// Un toque en un botón de hora del selector.
const toqueHora = (raiz, inicio = '2026-12-01T15:00:00Z') => {
  const boton = { disabled: false, dataset: { inicio, nutri: 'n1', nombre: 'Nutri' }, classList: { contains: (c) => c === 'sel-hora' } };
  return raiz.disparar('click', { target: { closest: () => boton } });
};

// En /reservar/ tocar una hora solo la marca; «Continuar» del horario la aparta (22-dic-2026).
const continuar = (tomar) => tomar('#p3-continuar').disparar('click');
const elegirHora = async (tomar, inicio) => { await toqueHora(tomar('#p3-selector'), inicio); return continuar(tomar); };

const esperar = () => new Promise((ok) => setTimeout(ok, 0));
const json = (status, cuerpo) => ({ ok: status >= 200 && status < 300, status, json: async () => cuerpo });
const futuro = () => new Date(Date.now() + 10 * 60000).toISOString();
const reservaApartada = (token) => ({
  token, estado: 'apartada', producto: 'basico', duracion_meses: 1, forma: 'completo',
  titulo: 'Plan básico', etiqueta: 'Lunes 1 de diciembre, 10:00 a. m.', modalidad: 'video',
  monto_centimos: 25000, nutricionista: { nombre: 'Nutri' }, retencion_hasta: futuro(),
});

// Carga reservar.js con un DOM, fetch y almacenamiento falsos. `responder(url, init)` decide cada fetch.
let cargas = 0;
// `marcado`: lo que está marcado en la lista de planes del paso 1 ({ tipo, id, meses }), para probar su «Continuar».
const LISTA = '[data-lp][data-modo="reserva"]';
function listaFalsa(tomar, { tipo, id, meses }) {
  const raiz = tomar(LISTA);
  const radio = Object.assign(elemento('radio'), { checked: true, value: id, closest: () => elemento('label'),
    dataset: { tipo, meses: String(meses), pkg: 'plan de prueba', recomendado: 'si' } });
  raiz.dataset.mesesInicial = String(meses);
  raiz.querySelectorAll = (s) => (s.includes('radio') ? [radio] : []);
  raiz.querySelector('.lp-seg').querySelectorAll = () => [1, 3, 6].map((m) => Object.assign(elemento(), { dataset: { lpMeses: String(m) } }));
}
// «Continuar» de la lista de planes.
const continuarLista = (tomar) => tomar(LISTA).querySelector('[data-lp-seguir]').disparar('click', { preventDefault() {} });

async function cargarReservar({ search, responder, grupos, marcado }) {
  const { doc, tomar } = documentoFalso({ basico: { mensual: false }, constancia: { mensual: true } }, grupos);
  if (marcado) listaFalsa(tomar, marcado);
  const llamadas = [];
  const almacen = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
  const relojes = [];
  Object.assign(globalThis, {
    document: doc,
    window: Object.assign(elemento('window'), { scrollTo() {} }),
    location: { search, href: `https://prueba.local/reservar/${search}` },
    history: { state: null, replaceState() {} },
    localStorage: almacen(),
    sessionStorage: almacen(),
    matchMedia: () => ({ matches: true }),
    setInterval: (fn) => { relojes.push(fn); return relojes.length; },
    clearInterval: () => {},
    fetch: async (url, init) => { llamadas.push({ url: String(url), init }); return responder(String(url), init); },
  });
  // Cada carga es un módulo nuevo (estado propio); sus dependencias se comparten, no guardan estado.
  await import(`../../src/scripts/reservar.js?carga=${++cargas}`);
  await esperar(); await esperar();
  return { tomar, llamadas };
}

function llenarDatos(tomar) {
  const v = (s, valor) => { tomar(s).value = valor; };
  v('#f-nombres', 'Ana'); v('#f-paterno', 'Pérez'); v('#f-materno', 'Soto');
  v('#f-pais', 'PE'); v('#f-whatsapp', '987654321'); v('#f-email', 'ana@example.com');
  v('#f-nac-dia', '15'); v('#f-nac-mes', '06'); v('#f-nac-anio', '1990');
  v('#f-tipo-doc', 'dni'); v('#f-doc', '12345678');
  tomar('#f-para-yo').checked = true;
  tomar('#f-acepto').checked = true;
}

test('bug 1: tras una hora vencida (410), al elegir otra hora «Pagar» vuelve a estar activo', async () => {
  const { tomar, llamadas } = await cargarReservar({
    search: '?r=tok-1',
    responder: (url) => {
      if (url.startsWith('/api/reservas/opciones')) return json(200, { suscripciones: false });
      if (url.startsWith('/api/reservas/estado')) return json(200, reservaApartada('tok-1'));
      if (url.startsWith('/api/reservas/pagar')) return json(410, { error: 'Se venció el tiempo para apartar tu hora. Elige otra.' });
      if (url.startsWith('/api/reservas/horas')) return json(200, { dias: [], nutricionistas: [] });
      if (url.startsWith('/api/reservas/apartar')) return json(200, { ...reservaApartada('tok-2'), estado: undefined });
      throw new Error(`fetch inesperado: ${url}`);
    },
  });
  const boton = tomar('#p4-pagar');
  assert.equal(boton.disabled, false, 'al retomar la reserva, «Pagar» empieza activo');

  llenarDatos(tomar);
  await tomar('#p4-form').disparar('submit', { preventDefault() {} });
  assert.equal(tomar('#p3-error').textContent, 'Se venció el tiempo para apartar tu hora. Elige otra.', 'el 410 lleva al paso 3');

  // Elige otra hora en el selector del paso 3: vuelve al paso 4.
  await elegirHora(tomar);
  await esperar();
  assert.ok(llamadas.some((l) => l.url.startsWith('/api/reservas/apartar')), 'se apartó la nueva hora');
  assert.equal(boton.disabled, false, '«Pagar» tiene que responder en el paso 4 sin recargar');
});

test('bug 2: un doble toque en una hora manda un solo «apartar»; al terminar, se puede volver a elegir', async () => {
  let soltar;
  const { tomar, llamadas } = await cargarReservar({
    search: '?plan=basico',
    responder: (url) => {
      if (url.startsWith('/api/reservas/opciones')) return json(200, { suscripciones: false });
      if (url.startsWith('/api/reservas/horas')) return json(200, { dias: [], nutricionistas: [] });
      if (url.startsWith('/api/reservas/apartar')) {
        // El primer apartado queda pendiente hasta que la prueba lo suelte (con error: hora tomada).
        return new Promise((ok) => { soltar = () => ok(json(409, { error: 'Esa hora ya no está disponible.' })); });
      }
      throw new Error(`fetch inesperado: ${url}`);
    },
  });
  const apartados = () => llamadas.filter((l) => l.url.startsWith('/api/reservas/apartar')).length;
  const raiz = tomar('#p3-selector');

  await toqueHora(raiz);
  assert.equal(apartados(), 0, 'tocar la hora solo la marca: no aparta');
  assert.equal(tomar('#p3-continuar').disabled, false, 'con la hora marcada, «Continuar» se enciende');
  continuar(tomar);
  continuar(tomar);
  await esperar();
  assert.equal(apartados(), 1, 'el segundo toque en «Continuar», con el primero en curso, se ignora');

  soltar();
  await esperar(); await esperar();
  assert.equal(tomar('#p3-error').textContent, 'Esa hora ya no está disponible.');

  assert.equal(tomar('#p3-continuar').disabled, true, 'la hora tomada se desmarca y «Continuar» se apaga');
  await toqueHora(raiz);
  continuar(tomar);
  await esperar();
  assert.equal(apartados(), 2, 'terminado el primero (con error), otra hora y «Continuar» sí apartan');
});

test('selector de horas (también /reservar/reubicar/): ignora toques mientras onElegir está en curso y se suelta con éxito o con error', async () => {
  const { doc } = documentoFalso({});
  Object.assign(globalThis, {
    document: doc,
    fetch: async () => json(200, { dias: [], nutricionistas: [] }),
  });
  const { montarSelector } = await import('../../src/scripts/selector-horas.js');
  const pendientes = [];
  let elegidas = 0;
  const raiz = elemento('raiz');
  montarSelector(raiz, {
    producto: 'basico', duracion: 1,
    onElegir: () => { elegidas += 1; return new Promise((ok, mal) => pendientes.push({ ok, mal })); },
  });

  toqueHora(raiz); toqueHora(raiz); toqueHora(raiz);
  assert.equal(elegidas, 1, 'tres toques seguidos: una sola elección');

  pendientes[0].ok();
  await esperar();
  toqueHora(raiz); toqueHora(raiz);
  assert.equal(elegidas, 2, 'tras terminar con éxito se puede elegir otra vez, de a una');

  // En /reservar/reubicar/ un fallo de red rechaza onElegir: el error sigue saliendo en la consola.
  const errores = [];
  const consola = console.error;
  console.error = (e) => errores.push(e);
  pendientes[1].mal(new Error('sin conexión'));
  await esperar();
  console.error = consola;
  assert.equal(errores[0]?.message, 'sin conexión', 'el error no se pierde');
  toqueHora(raiz);
  assert.equal(elegidas, 3, 'tras un error también se suelta');
  pendientes[2].ok();
});

// ─── Plan Parejas (tarea 11): comprar en /reservar/ ────────────────────────
// Datos de prueba, inventados.
const HORAS_PAREJA = {
  dias: [{ fecha: '2026-12-10', horas: [{ hora: '17:00', inicio: '2026-12-10T22:00:00Z', nutricionista_id: 'n1' }] }],
  nutricionistas: [{ id: 'n1', nombre: 'Nutri' }],
};
// Lo que responde «apartar» para Pareja Constancia: nace en pago completo. Con `formas`, el servidor ofrece además el
// cobro mensual y la forma se elige en el paso 4.
const FORMAS_PAREJA = { completo: { monto_centimos: 195000 }, mensual: { monto_centimos: 65000, cobros: 3 } };
const apartadaPareja = (token, { formas = null } = {}) => ({
  ok: true, pareja: true, token, retencion_hasta: futuro(), titulo: 'Plan Parejas · Constancia, 3 meses',
  monto_centimos: 195000, por_persona_centimos: 97500,
  inicio: '2026-12-10T22:00:00Z', inicio_segunda: '2026-12-10T23:00:00Z', etiqueta: 'miércoles, 10 de diciembre, 5:00 p. m.',
  modalidad: 'video', nutricionista: { id: 'n1', nombre: 'Nutri' }, forma: 'completo', cobros: null,
  ...(formas ? { formas, forma_fija: false } : {}),
});
// «¿Cómo quieres pagar?» del paso 4: marcar una forma.
const elegirForma = (forma) => globalThis.document.disparar('change', { target: { name: 'forma', value: forma } });
const tocar = (selector, dataset = {}) => globalThis.document.disparar('click', {
  target: { closest: (s) => (s === selector ? { dataset } : null) },
});

function llenarPareja(tomar, { quien = 'p1' } = {}) {
  const v = (s, valor) => { tomar(s).value = valor; };
  const persona = (n, nombre, doc, cel) => {
    v(`#f-p${n}-nombres`, nombre); v(`#f-p${n}-paterno`, 'Prueba'); v(`#f-p${n}-materno`, n === 1 ? 'Uno' : 'Dos');
    v(`#f-p${n}-tipo-doc`, 'dni'); v(`#f-p${n}-doc`, doc);
    v(`#f-p${n}-nac-dia`, '04'); v(`#f-p${n}-nac-mes`, '05'); v(`#f-p${n}-nac-anio`, '1990');
    v(`#f-p${n}-pais`, '51'); v(`#f-p${n}-whatsapp`, cel); v(`#f-p${n}-email`, `${nombre.toLowerCase()}@ejemplo.pe`);
  };
  persona(1, 'Ana', '11111111', '900000001');
  persona(2, 'Beto', '22222222', '900000002');
  for (const q of ['p1', 'p2', 'otro']) tomar(`#f-paga-${q}`).checked = q === quien;
  if (quien === 'otro') {
    v('#f-pg-nombres', 'Carla'); v('#f-pg-paterno', 'Prueba'); v('#f-pg-materno', '');
    v('#f-pg-tipo-doc', 'dni'); v('#f-pg-doc', '33333333');
    v('#f-pg-nac-dia', '01'); v('#f-pg-nac-mes', '02'); v('#f-pg-nac-anio', '1980');
    v('#f-pg-pais', '51'); v('#f-pg-whatsapp', '900000003'); v('#f-pg-email', 'carla@ejemplo.pe');
  }
  tomar('#f-autorizo-p2').checked = true;
  tomar('#f-acepto').checked = true;
}
const seguirBloque = (n) => tocar('[data-seguir]', { seguir: String(n) });
// Llena todo y pasa por los dos primeros bloques hasta «¿Quién paga?».
async function llenarBloques(tomar, opciones) {
  llenarPareja(tomar, opciones);
  await seguirBloque(1);
  await seguirBloque(2);
}

const rutasPareja = (extra = {}) => (url, init) => {
  if (url.startsWith('/api/reservas/opciones')) return json(200, { ok: true, suscripciones: true, parejas: true });
  if (url.startsWith('/api/reservas/horas')) return json(200, HORAS_PAREJA);
  if (extra[url.split('?')[0]]) return extra[url.split('?')[0]](url, init);
  throw new Error(`fetch inesperado: ${url}`);
};

test('una opción de Parejas elegida en la portada abre su calendario con bloqueMin 120, y la hora se aparta sin forma de pago', async () => {
  const { tomar, llamadas } = await cargarReservar({
    search: '?plan=parejas&opcion=pareja_constancia',
    responder: rutasPareja({ '/api/reservas/apartar': () => json(200, apartadaPareja('tok-p', { formas: FORMAS_PAREJA })) }),
  });
  await esperar(); await esperar();
  const horas = llamadas.find((l) => l.url.startsWith('/api/reservas/horas'));
  assert.ok(horas, 'se piden las horas');
  const q = new URL(horas.url, 'https://prueba.local').searchParams;
  assert.equal(q.get('producto'), 'pareja_constancia');
  assert.equal(q.get('duracion'), '3');
  // bloqueMin 120: cada hora se muestra como el rango del bloque.
  const dia = tomar('#p3-selector').querySelector('.sel-dia').innerHTML;
  assert.match(dia, /5:00\sp\.\sm\. – 7:00\sp\.\sm\./);

  await elegirHora(tomar, '2026-12-10T22:00:00Z');
  await esperar();
  const apartar = JSON.parse(llamadas.find((l) => l.url.startsWith('/api/reservas/apartar')).init.body);
  assert.equal(apartar.producto, 'pareja_constancia');
  assert.equal(apartar.duracion, 3);
  assert.equal(apartar.forma, undefined, 'la forma de pago ya no viaja al apartar: se elige en el paso 4');
  assert.equal(apartar.inicio, '2026-12-10T22:00:00Z');
});

test('la opción de 1 mes de Parejas pide las horas con duración 1', async () => {
  const { llamadas } = await cargarReservar({ search: '?plan=parejas&opcion=pareja_mes', responder: rutasPareja() });
  await esperar(); await esperar();
  const q = new URL(llamadas.find((l) => l.url.startsWith('/api/reservas/horas')).url, 'https://prueba.local').searchParams;
  assert.equal(q.get('producto'), 'pareja_mes');
  assert.equal(q.get('duracion'), '1');
});

test('selector de horas sin bloqueMin: la hora sola, como hoy', async () => {
  const { doc } = documentoFalso({});
  Object.assign(globalThis, { document: doc, fetch: async () => json(200, HORAS_PAREJA) });
  const { montarSelector } = await import('../../src/scripts/selector-horas.js');
  const raiz = elemento('raiz');
  montarSelector(raiz, { producto: 'basico', duracion: 1, onElegir: () => {} });
  await esperar(); await esperar();
  const dia = raiz.querySelector('.sel-dia').innerHTML;
  assert.match(dia, /<b>5:00 p\. m\.<\/b>/);
  assert.doesNotMatch(dia, /–/);
});

test('p4 de pareja muestra los dos pacientes y oculta los campos individuales', async () => {
  const { tomar } = await cargarReservar({
    search: '?plan=parejas&opcion=pareja_constancia',
    responder: rutasPareja({ '/api/reservas/apartar': () => json(200, apartadaPareja('tok-p')) }),
  });
  await esperar(); await esperar();
  await elegirHora(tomar, '2026-12-10T22:00:00Z');
  await esperar();
  assert.equal(tomar('#f-pareja').hidden, false, 'se ven los dos pacientes');
  assert.equal(tomar('#f-individual').hidden, true, 'los campos de una persona se ocultan');
  assert.equal(tomar('#p4-pagar').textContent, 'Pagar S/1.950 con Mercado Pago', 'el botón dice el total de los dos');
  assert.equal(tomar('#l-acepto-sus').hidden, true);
});

test('pagar en pareja manda p1, p2, quien_paga y autorizo_p2', async () => {
  const pagos = [];
  const { tomar } = await cargarReservar({
    search: '?plan=parejas&opcion=pareja_constancia',
    responder: rutasPareja({
      '/api/reservas/apartar': () => json(200, apartadaPareja('tok-p')),
      '/api/reservas/pagar': (url, init) => { pagos.push(JSON.parse(init.body)); return json(200, { ok: true, url: 'https://mp.local/pagar' }); },
    }),
  });
  await esperar(); await esperar();
  await elegirHora(tomar, '2026-12-10T22:00:00Z');
  await esperar();

  await llenarBloques(tomar, { quien: 'p2' });
  await tomar('#p4-form').disparar('submit', { preventDefault() {} });
  assert.equal(tomar('#p4-error').textContent, '');
  assert.equal(pagos.length, 1);
  const c = pagos[0];
  assert.equal(c.token, 'tok-p');
  assert.equal(c.quien_paga, 'p2');
  assert.equal(c.autorizo_p2, true);
  assert.equal(c.acepto, true);
  assert.equal(c.pagador, undefined, 'si paga un paciente, no va pagador');
  assert.deepEqual(Object.keys(c.p1).sort(), ['apellido_materno', 'apellido_paterno', 'consentimiento_tutor', 'documento', 'email', 'fecha_nacimiento', 'nombres', 'pais', 'tipo_documento', 'whatsapp']);
  assert.equal(c.p1.documento, '11111111');
  assert.equal(c.p1.fecha_nacimiento, '1990-05-04');
  assert.equal(c.p1.whatsapp, '+51900000001');
  assert.equal(c.p2.nombres, 'Beto');
  assert.equal(c.p2.email, 'beto@ejemplo.pe');
  assert.equal(location.href, 'https://mp.local/pagar');

  // Paga otra persona: van sus datos, con su fecha de nacimiento.
  tomar('#p4-pagar').disabled = false;
  llenarPareja(tomar, { quien: 'otro' });
  await tomar('#p4-form').disparar('submit', { preventDefault() {} });
  const o = pagos[1];
  assert.equal(o.quien_paga, 'otro');
  assert.deepEqual(o.pagador, { nombres: 'Carla', apellido_paterno: 'Prueba', apellido_materno: '', tipo_documento: 'dni', documento: '33333333', fecha_nacimiento: '1980-02-01', pais: '51', whatsapp: '+51900000003', email: 'carla@ejemplo.pe' });
});

test('paso 4 de pareja: un bloque a la vez; no se avanza con datos inválidos', async () => {
  const { tomar } = await cargarReservar({
    search: '?plan=parejas&opcion=pareja_mes', responder: rutasPareja({ '/api/reservas/apartar': () => json(200, apartadaPareja('tok-p')) }),
  });
  await esperar(); await esperar();
  await elegirHora(tomar, '2026-12-10T22:00:00Z');
  await esperar();
  const abiertos = () => [1, 2, 3].filter((n) => !tomar(`#f-b${n}-panel`).inert);
  assert.deepEqual(abiertos(), [1]);
  assert.deepEqual([2, 3].map((n) => tomar(`#f-b${n}-cab`).disabled), [true, true], 'los que faltan no se pueden tocar');

  let enfocado = null;
  tomar('#f-p1-nombres').focus = () => { enfocado = 'f-p1-nombres'; };
  await seguirBloque(1);
  assert.equal(tomar('#f-b1-error').textContent, 'Escribe tus nombres.');
  assert.equal(enfocado, 'f-p1-nombres');
  assert.deepEqual(abiertos(), [1]);

  llenarPareja(tomar);
  tomar('#f-autorizo-p2').checked = false;
  await seguirBloque(1);
  assert.deepEqual(abiertos(), [2]);
  assert.equal(tomar('#f-b1-error').textContent, '');
  assert.equal(tomar('#f-b1-nombre').textContent, 'Ana Prueba');
  assert.equal(tomar('#f-b1-cab').querySelector('.rs-per-n').textContent, '✓');
  await tomar('#p4-form').disparar('submit', { preventDefault() {} }); // Enter en un campo: no paga, sigue
  assert.match(tomar('#f-b2-error').textContent, /autorización de tu pareja/);
  assert.deepEqual(abiertos(), [2]);
  tomar('#f-autorizo-p2').checked = true;
  await seguirBloque(2);
  assert.deepEqual(abiertos(), [3]);

  // «Editar» el primero: con un dato mal no se vuelve hacia adelante.
  await tocar('[data-bloque]', { bloque: '1' });
  assert.deepEqual(abiertos(), [1]);
  tomar('#f-p1-email').value = 'malo';
  await tocar('[data-bloque]', { bloque: '3' });
  assert.deepEqual(abiertos(), [1]);
  assert.equal(tomar('#f-b1-error').textContent, 'Revisa tu correo.');
  tomar('#f-p1-email').value = 'ana@ejemplo.pe';
  await seguirBloque(1);
  assert.deepEqual(abiertos(), [3], 'con los dos listos vuelve a «¿Quién paga?»');
});

test('pagar en pareja: un error del servidor abre el bloque que corresponde', async () => {
  const pagos = [];
  const { tomar } = await cargarReservar({
    search: '?plan=parejas&opcion=pareja_mes',
    responder: rutasPareja({
      '/api/reservas/apartar': () => json(200, apartadaPareja('tok-p')),
      '/api/reservas/pagar': (url, init) => { pagos.push(JSON.parse(init.body)); return json(400, { error: 'El documento de tu pareja es el mismo que el tuyo. Escribe el suyo.', campo: 'p2.documento' }); },
    }),
  });
  await esperar(); await esperar();
  await elegirHora(tomar, '2026-12-10T22:00:00Z');
  await esperar();
  await llenarBloques(tomar);

  let enfocado = null;
  tomar('#f-p2-doc').focus = () => { enfocado = 'f-p2-doc'; };
  await tomar('#p4-form').disparar('submit', { preventDefault() {} });
  assert.equal(pagos.length, 1);
  assert.equal(tomar('#f-b2-panel').inert, false, 'se abre «Los datos de tu pareja»');
  assert.equal(tomar('#f-b3-panel').inert, true);
  assert.match(tomar('#f-b2-error').textContent, /^El documento de tu pareja/);
  assert.equal(enfocado, 'f-p2-doc', 'el campo del error recibe el foco');
  assert.equal(tomar('#p4-pagar').disabled, false);
});

test('retomar una reserva de pareja (?r=) vuelve al formulario de dos', async () => {
  const { tomar } = await cargarReservar({
    search: '?r=tok-p',
    responder: rutasPareja({
      '/api/reservas/estado': () => json(200, {
        ok: true, estado: 'apartada', titulo: 'Plan Parejas · Constancia, 3 meses', producto: 'pareja_constancia', duracion_meses: 3,
        monto_centimos: 195000, retencion_hasta: futuro(), inicio: '2026-12-10T22:00:00Z', etiqueta: 'miércoles, 10 de diciembre, 5:00 p. m.',
        modalidad: 'video', nutricionista: { id: 'n1', nombre: 'Nutri' }, forma_pago: 'completo', cobros: null,
        pareja: [
          { orden: 1, inicio: '2026-12-10T22:00:00Z', etiqueta: 'miércoles, 10 de diciembre, 5:00 p. m.', modalidad: 'video' },
          { orden: 2, inicio: '2026-12-10T23:00:00Z', etiqueta: 'miércoles, 10 de diciembre, 6:00 p. m.', modalidad: 'video' },
        ],
      }),
    }),
  });
  assert.equal(tomar('#f-pareja').hidden, false);
  assert.equal(tomar('#f-individual').hidden, true);
  assert.equal(tomar('#p4-pagar').textContent, 'Pagar S/1.950 con Mercado Pago');
});

test('un doble toque en un bloque manda un solo apartar', async () => {
  let soltar;
  const { tomar, llamadas } = await cargarReservar({
    search: '?plan=parejas&opcion=pareja_acompanamiento',
    responder: rutasPareja({
      '/api/reservas/apartar': () => new Promise((ok) => { soltar = () => ok(json(200, apartadaPareja('tok-p'))); }),
    }),
  });
  await esperar(); await esperar();
  const raiz = tomar('#p3-selector');
  await toqueHora(raiz, '2026-12-10T22:00:00Z');
  continuar(tomar);
  continuar(tomar);
  await esperar();
  assert.equal(llamadas.filter((l) => l.url.startsWith('/api/reservas/apartar')).length, 1);
  soltar();
  await esperar(); await esperar();
  assert.equal(tomar('#f-pareja').hidden, false);
});

// ─── Paso 1: la lista de planes (ListaPlanes.astro) y sus links ──────────────

test('paso 1: «Continuar» con un plan y sus meses pide las horas de ese plan y esa duración', async () => {
  const { tomar, llamadas } = await cargarReservar({
    search: '', marcado: { tipo: 'individual', id: 'constancia', meses: 6 },
    responder: rutasPareja(),
  });
  assert.ok(!llamadas.some((l) => l.url.startsWith('/api/reservas/horas')), 'sin link, se queda en el paso 1');
  await continuarLista(tomar);
  await esperar(); await esperar();
  const q = new URL(llamadas.find((l) => l.url.startsWith('/api/reservas/horas')).url, 'https://prueba.local').searchParams;
  assert.equal(q.get('producto'), 'constancia');
  assert.equal(q.get('duracion'), '6');
});

test('paso 1: «Continuar» con una opción de Parejas pide las horas del bloque de esa opción', async () => {
  const { tomar, llamadas } = await cargarReservar({
    search: '?plan=parejas', marcado: { tipo: 'pareja', id: 'pareja_acompanamiento', meses: 3 },
    responder: rutasPareja(),
  });
  assert.ok(!llamadas.some((l) => l.url.startsWith('/api/reservas/horas')), '?plan=parejas se queda en el paso 1, con Parejas abierto');
  await continuarLista(tomar);
  await esperar(); await esperar();
  const q = new URL(llamadas.find((l) => l.url.startsWith('/api/reservas/horas')).url, 'https://prueba.local').searchParams;
  assert.equal(q.get('producto'), 'pareja_acompanamiento');
  assert.equal(q.get('duracion'), '3');
});

test('links: ?plan=constancia se queda en el paso 1; con &meses=3 va directo al calendario', async () => {
  const sinMeses = await cargarReservar({ search: '?plan=constancia', responder: rutasPareja() });
  await esperar(); await esperar();
  assert.ok(!sinMeses.llamadas.some((l) => l.url.startsWith('/api/reservas/horas')));
  const conMeses = await cargarReservar({ search: '?plan=constancia&meses=3&forma=mensual', responder: rutasPareja() });
  await esperar(); await esperar();
  const q = new URL(conMeses.llamadas.find((l) => l.url.startsWith('/api/reservas/horas')).url, 'https://prueba.local').searchParams;
  assert.equal(q.get('producto'), 'constancia');
  assert.equal(q.get('duracion'), '3');
});

test('venta de parejas cerrada (u opciones caído): no se abre el calendario de bloques; «Continuar» lleva a WhatsApp', async () => {
  for (const opciones of [() => json(200, { ok: true, suscripciones: true, parejas: false }), () => json(200, { ok: true, suscripciones: true }),
    () => { throw new Error('sin red'); }]) {
    const { tomar, llamadas } = await cargarReservar({
      search: '?plan=parejas&opcion=pareja_constancia', marcado: { tipo: 'pareja', id: 'pareja_constancia', meses: 3 },
      responder: (url) => {
        if (url.startsWith('/api/reservas/opciones')) return opciones();
        throw new Error(`fetch inesperado: ${url}`);
      },
    });
    await esperar(); await esperar();
    assert.ok(!llamadas.some((l) => l.url.startsWith('/api/reservas/horas')), 'el link no abre el calendario');
    await continuarLista(tomar);
    await esperar(); await esperar();
    assert.ok(!llamadas.some((l) => l.url.startsWith('/api/reservas/horas')), '«Continuar» tampoco');
    assert.equal(tomar(`${LISTA} .lp-dudas`).clics, 1, 'abre el WhatsApp del Plan Parejas');
  }
});

// ─── «¿Cómo quieres pagar?» en el paso 4 (22-dic-2026) ───────────────────────
// La forma se elige después de apartar la hora, con los montos que cotizó el servidor (`formas`), y viaja con «Pagar».
const FORMAS_6M = { completo: { monto_centimos: 195000 }, mensual: { monto_centimos: 32500, cobros: 6 } };
const apartada6m = (token, extra = {}) => ({
  ...reservaApartada(token), producto: 'constancia', duracion_meses: 6, titulo: '2 sesiones al mes · 6 meses',
  monto_centimos: 195000, forma: undefined, forma_pago: 'completo', cobros: null, formas: FORMAS_6M, forma_fija: false, ...extra,
});
const rutasForma = (reserva, pagos, extra = {}) => (url, init) => {
  if (url.startsWith('/api/reservas/opciones')) return json(200, { suscripciones: true, parejas: true });
  if (url.startsWith('/api/reservas/estado')) return json(200, reserva);
  if (url.startsWith('/api/reservas/pagar')) { pagos.push(JSON.parse(init.body)); return json(200, { ok: true, url: 'https://mp.local/pagar' }); }
  if (extra[url.split('?')[0]]) return extra[url.split('?')[0]](url, init);
  throw new Error(`fetch inesperado: ${url}`);
};

test('paso 4: con cobro mensual disponible, viene marcado; al cambiar a «Todo ahora» se repinta el pago', async () => {
  const pagos = [];
  const { tomar } = await cargarReservar({ search: '?r=tok-6', responder: rutasForma(apartada6m('tok-6'), pagos) });
  assert.equal(tomar('#p4-forma').hidden, false, 'se pregunta cómo pagar');
  assert.equal(tomar('#p4-forma-t').textContent, '¿Cómo quieres pagar?');
  assert.equal(tomar('#p4-pagar').textContent, 'Pagar S/325 al mes con Mercado Pago', 'el cobro cada mes viene marcado');
  assert.equal(tomar('#l-acepto-sus').hidden, false);
  assert.match(tomar('#t-acepto-sus').textContent, /^Acepto 6 cobros mensuales automáticos de S\/325 /);
  assert.equal(tomar('#p4-solo-tarjeta').hidden, true, 'la fila ya dice «solo con tarjeta»: el aviso no se repite');
  assert.equal(tomar('#p4-transferir').hidden, true, 'con cobro mensual no hay transferencia');
  assert.equal(tomar('#p4-yape').hidden, true);

  await elegirForma('completo');
  assert.equal(tomar('#p4-pagar').textContent, 'Pagar S/1.950 con Mercado Pago');
  assert.equal(tomar('#l-acepto-sus').hidden, true);
  assert.equal(tomar('#p4-solo-tarjeta').hidden, true);
  assert.equal(tomar('#p4-transferir').hidden, false);
  assert.equal(tomar('#p4-yape').hidden, false, 'el aviso del límite de Yape vuelve con el monto completo');

  llenarDatos(tomar);
  await tomar('#p4-form').disparar('submit', { preventDefault() {} });
  assert.equal(pagos.length, 1);
  assert.equal(pagos[0].forma, 'completo', 'la forma marcada viaja con el pago');
});

test('paso 4: el cobro mensual exige aceptar los cobros, y viaja como forma mensual', async () => {
  const pagos = [];
  const { tomar } = await cargarReservar({ search: '?r=tok-6', responder: rutasForma(apartada6m('tok-6'), pagos) });
  llenarDatos(tomar);
  await tomar('#p4-form').disparar('submit', { preventDefault() {} });
  assert.equal(pagos.length, 0);
  assert.equal(tomar('#p4-error').textContent, 'Para continuar, acepta los cobros mensuales automáticos.');
  tomar('#f-acepto-sus').checked = true;
  await tomar('#p4-form').disparar('submit', { preventDefault() {} });
  assert.equal(pagos.length, 1);
  assert.equal(pagos[0].forma, 'mensual');
  assert.equal(pagos[0].acepto_suscripcion, true);
});

test('paso 4: sin cobro mensual disponible, o con la forma ya fija, no se pregunta y el pago no manda forma', async () => {
  // 1 mes, o cobro mensual cerrado: el servidor manda mensual null.
  const pagos = [];
  const sin = await cargarReservar({ search: '?r=tok-1',
    responder: rutasForma(apartada6m('tok-1', { formas: { completo: { monto_centimos: 195000 }, mensual: null } }), pagos) });
  assert.equal(sin.tomar('#p4-forma').hidden, true);
  assert.equal(sin.tomar('#p4-pagar').textContent, 'Pagar S/1.950 con Mercado Pago');
  llenarDatos(sin.tomar);
  await sin.tomar('#p4-form').disparar('submit', { preventDefault() {} });
  assert.equal(Object.hasOwn(pagos[0], 'forma'), false);

  // Ya tocó «Pagar» con el cobro mensual (estado pagando): la forma quedó fija y se muestra tal cual.
  const fija = await cargarReservar({ search: '?r=tok-f',
    responder: rutasForma(apartada6m('tok-f', { estado: 'pagando', forma_pago: 'mensual', monto_centimos: 32500, cobros: 6, forma_fija: true }), []) });
  assert.equal(fija.tomar('#p4-forma').hidden, true);
  assert.equal(fija.tomar('#p4-pagar').textContent, 'Pagar S/325 al mes con Mercado Pago');
  assert.equal(fija.tomar('#p4-transferir').hidden, true);
  assert.equal(fija.tomar('#p4-solo-tarjeta').hidden, false, 'sin la pregunta, el aviso de solo tarjeta sí va');

  // Un servidor que todavía no manda `formas` (página nueva, función vieja): como antes.
  const vieja = await cargarReservar({ search: '?r=tok-v', responder: rutasForma(reservaApartada('tok-v'), []) });
  assert.equal(vieja.tomar('#p4-forma').hidden, true);
  assert.equal(vieja.tomar('#p4-pagar').textContent, 'Pagar S/250 con Mercado Pago');
});

test('paso 4: la forma elegida sigue marcada al cambiar de hora', async () => {
  const pagos = [];
  const { tomar } = await cargarReservar({
    search: '?r=tok-6',
    responder: rutasForma(apartada6m('tok-6'), pagos, {
      '/api/reservas/horas': () => json(200, { dias: [], nutricionistas: [] }),
      '/api/reservas/apartar': () => json(200, { ...apartada6m('tok-7'), estado: undefined }),
    }),
  });
  await elegirForma('completo');
  await tocar('button[data-producto],button[data-volver]', { volver: 'p3' });
  await elegirHora(tomar);
  await esperar();
  assert.equal(tomar('#p4-pagar').textContent, 'Pagar S/1.950 con Mercado Pago', 'no vuelve sola al cobro mensual');
});

test('paso 4 de pareja: «¿Cómo quieren pagar?» con los montos de los dos; el cobro mensual viene marcado', async () => {
  const pagos = [];
  const { tomar } = await cargarReservar({
    search: '?plan=parejas&opcion=pareja_constancia',
    responder: rutasPareja({
      '/api/reservas/apartar': () => json(200, apartadaPareja('tok-p', { formas: FORMAS_PAREJA })),
      '/api/reservas/pagar': (url, init) => { pagos.push(JSON.parse(init.body)); return json(200, { ok: true, url: 'https://mp.local/pagar' }); },
    }),
  });
  await esperar(); await esperar();
  await elegirHora(tomar, '2026-12-10T22:00:00Z');
  await esperar();
  assert.equal(tomar('#p4-forma').hidden, false);
  assert.equal(tomar('#p4-forma-t').textContent, '¿Cómo quieren pagar?');
  assert.equal(tomar('#p4-pagar').textContent, 'Pagar S/650 al mes con Mercado Pago');
  assert.match(tomar('#t-acepto-sus').textContent, /^Acepto 3 cobros mensuales automáticos de S\/650 por los dos\./);
  assert.match(tomar('#t-acepto-sus').textContent, /su cuota \(S\/325\)/);
  await elegirForma('completo');
  assert.equal(tomar('#p4-pagar').textContent, 'Pagar S/1.950 con Mercado Pago');
  assert.equal(tomar('#l-acepto-sus').hidden, true);

  await llenarBloques(tomar, { quien: 'p1' });
  await tomar('#p4-form').disparar('submit', { preventDefault() {} });
  assert.equal(pagos.length, 1);
  assert.equal(pagos[0].forma, 'completo');
});

// ─── «¿Para quién es la sesión?» (21-dic-2026) ───────────────────────────────
// Dos botones, ninguno marcado al inicio. La fecha de quien paga va siempre; con «Para otra persona» se
// suman los datos del paciente, con sus apellidos en un campo, su propia fecha y la autorización.
const rutasIndividual = (pagos) => (url, init) => {
  if (url.startsWith('/api/reservas/opciones')) return json(200, { suscripciones: false });
  if (url.startsWith('/api/reservas/estado')) return json(200, reservaApartada('tok-q'));
  if (url.startsWith('/api/reservas/pagar')) { pagos.push(JSON.parse(init.body)); return json(200, { ok: true, url: 'https://mp.local/pagar' }); }
  throw new Error(`fetch inesperado: ${url}`);
};

test('para quién: sin elegir no se paga y el error sale junto a la pregunta', async () => {
  const pagos = [];
  const { tomar } = await cargarReservar({ search: '?r=tok-q', responder: rutasIndividual(pagos) });
  llenarDatos(tomar);
  tomar('#f-para-yo').checked = false;
  tomar('#f-para-otra').checked = false;
  await tomar('#p4-form').disparar('submit', { preventDefault() {} });
  assert.equal(pagos.length, 0, 'no se llama a pagar');
  assert.equal(tomar('#f-para-error').textContent, 'Elige para quién es la sesión.');
  assert.equal(tomar('#p4-pagar').disabled, false, '«Pagar» sigue activo');
});

test('para quién: «Para mí» manda para_mi true y la fecha de quien paga, sin campos del paciente', async () => {
  const pagos = [];
  const { tomar } = await cargarReservar({ search: '?r=tok-q', responder: rutasIndividual(pagos) });
  llenarDatos(tomar);
  // La caja acepta un día o un mes de una cifra: se completa con 0.
  tomar('#f-nac-dia').value = '5'; tomar('#f-nac-mes').value = '6';
  await tomar('#p4-form').disparar('submit', { preventDefault() {} });
  assert.equal(tomar('#p4-error').textContent, '');
  assert.equal(pagos.length, 1);
  assert.equal(pagos[0].para_mi, true);
  assert.equal(pagos[0].fecha_nacimiento, '1990-06-05');
  assert.equal(pagos[0].whatsapp, '+51987654321', 'la opción es el país; al servidor va el código');
  assert.deepEqual(Object.keys(pagos[0]).filter((k) => k.startsWith('paciente_')), []);
  assert.equal(tomar('#f-para-error').textContent, '');
});

test('para quién: «Para otra persona» manda para_mi false, los datos del paciente y las dos fechas', async () => {
  const pagos = [];
  const { tomar } = await cargarReservar({ search: '?r=tok-q', responder: rutasIndividual(pagos) });
  llenarDatos(tomar);
  tomar('#f-para-yo').checked = false;
  tomar('#f-para-otra').checked = true;
  const v = (s, valor) => { tomar(s).value = valor; };
  v('#f-pac-nombres', 'Lucía'); v('#f-pac-apellidos', 'Prueba Dos');
  v('#f-pac-tipo-doc', 'dni'); v('#f-pac-doc', '87654321');
  v('#f-pac-nac-dia', '01'); v('#f-pac-nac-mes', '06'); v('#f-pac-nac-anio', '2000');
  // Sin la autorización no se paga.
  await tomar('#p4-form').disparar('submit', { preventDefault() {} });
  assert.equal(pagos.length, 0);
  assert.match(tomar('#p4-error').textContent, /autorización del paciente/);
  tomar('#f-autorizo-paciente').checked = true;
  // El correo del paciente es opcional y está siempre a la vista (21-dic-2026): vacío no bloquea.
  v('#f-pac-email', '');
  await tomar('#p4-form').disparar('submit', { preventDefault() {} });
  assert.equal(tomar('#p4-error').textContent, '');
  assert.equal(pagos.length, 1);
  const c = pagos[0];
  assert.equal(c.para_mi, false);
  assert.equal(c.fecha_nacimiento, '1990-06-15');
  assert.equal(c.paciente_apellidos, 'Prueba Dos');
  assert.equal(c.paciente_email, '');
  assert.equal(c.paciente_fecha_nacimiento, '2000-06-01');
  assert.equal(c.paciente_nombres, 'Lucía');
  assert.equal(c.paciente_documento, '87654321');
  assert.equal(c.nombres, 'Ana', 'quien paga sigue siendo quien llena arriba');
  assert.deepEqual(Object.keys(c).sort(), ['acepto', 'acepto_suscripcion', 'apellido_materno', 'apellido_paterno', 'autorizo_paciente', 'consentimiento_tutor', 'dispositivo',
    'documento', 'email', 'fecha_nacimiento', 'nombres', 'novedades', 'paciente_apellidos',
    'paciente_documento', 'paciente_email', 'paciente_fecha_nacimiento', 'paciente_nombres', 'paciente_tipo_documento', 'para_mi', 'tipo_documento', 'token', 'whatsapp']);
});

test('correo del paciente: siempre a la vista, opcional, y si se escribe se valida y viaja con el pago', async () => {
  const pagos = [];
  const { tomar } = await cargarReservar({ search: '?r=tok-q', responder: rutasIndividual(pagos) });
  llenarDatos(tomar);
  tomar('#f-para-yo').checked = false;
  tomar('#f-para-otra').checked = true;
  tomar('#f-autorizo-paciente').checked = true;
  const v = (s, valor) => { tomar(s).value = valor; };
  v('#f-pac-nombres', 'Lucía'); v('#f-pac-apellidos', 'Prueba'); v('#f-pac-tipo-doc', 'dni'); v('#f-pac-doc', '87654321');
  v('#f-pac-nac-dia', '01'); v('#f-pac-nac-mes', '06'); v('#f-pac-nac-anio', '2000');
  v('#f-pac-email', 'malo');
  await tomar('#p4-form').disparar('submit', { preventDefault() {} });
  assert.equal(tomar('#p4-error').textContent, 'Revisa el correo del paciente.');
  v('#f-pac-email', 'lucia@ejemplo.pe');
  await tomar('#p4-form').disparar('submit', { preventDefault() {} });
  assert.equal(pagos[0].paciente_email, 'lucia@ejemplo.pe');
});

// ─── Pago por transferencia (21-dic-2026) ───────────────────────────────────
const respuestasRetomar = (reserva, extra = {}) => (url) => {
  if (url.startsWith('/api/reservas/opciones')) return json(200, { suscripciones: true });
  if (url.startsWith('/api/reservas/estado')) return json(200, reserva);
  if (extra[url.split('?')[0]]) return extra[url.split('?')[0]](url);
  throw new Error(`fetch inesperado: ${url}`);
};

test('transferencia: el botón sale solo en pago completo, no en el cobro mensual', async () => {
  const completo = await cargarReservar({ search: '?r=tok-c', responder: respuestasRetomar(reservaApartada('tok-c')) });
  assert.equal(completo.tomar('#p4-transferir').hidden, false);
  const mensual = await cargarReservar({ search: '?r=tok-m',
    responder: respuestasRetomar({ ...reservaApartada('tok-m'), forma: undefined, forma_pago: 'mensual', cobros: 3 }) });
  assert.equal(mensual.tomar('#p4-transferir').hidden, true);
});

test('transferencia: valida, llama al endpoint nuevo y arma el enlace de WhatsApp al 912 con el mensaje', async () => {
  const hasta = '2026-12-01T00:15:00Z'; // 7:15 p. m. en Lima
  const { tomar, llamadas } = await cargarReservar({
    search: '?r=tok-t',
    responder: respuestasRetomar(reservaApartada('tok-t'), {
      '/api/reservas/transferencia': () => json(200, { ...reservaApartada('tok-t'), estado: 'pagando', forma_pago: 'transferencia',
        codigo: 'AB12CD', retencion_hasta: hasta, nombre: 'Ana' }),
    }),
  });
  // Sin datos: no llama al servidor (misma validación que Mercado Pago) y el botón vuelve a quedar activo.
  await tomar('#p4-transferir').disparar('click', { preventDefault() {} });
  assert.ok(!llamadas.some((l) => l.url.startsWith('/api/reservas/transferencia')));
  assert.equal(tomar('#p4-transferir').disabled, false);

  llenarDatos(tomar);
  await tomar('#p4-transferir').disparar('click', { preventDefault() {} });
  const envio = llamadas.find((l) => l.url === '/api/reservas/transferencia');
  assert.ok(envio, 'se llamó al endpoint de transferencia');
  assert.equal(JSON.parse(envio.init.body).token, 'tok-t');
  assert.ok(!llamadas.some((l) => l.url.startsWith('/api/reservas/pagar')), 'no abre Mercado Pago');
  assert.equal(tomar('#pt-monto').textContent, 'S/250');
  assert.equal(tomar('#pt-codigo').textContent, 'AB12CD');
  assert.equal(tomar('#pt-hasta').textContent, '7:15 p. m.');
  const href = tomar('#pt-wa').href;
  assert.ok(href.startsWith('https://wa.me/51912846283?text='), href);
  const texto = decodeURIComponent(href.split('?text=')[1]);
  assert.match(texto, /transferencia de S\/250/);
  assert.match(texto, /AB12CD/);
  assert.match(texto, /Plan básico/);
  assert.match(texto, /Lunes 1 de diciembre, 10:00 a\. m\./);
  assert.match(texto, /Ana Pérez/);
  assert.match(texto, /Adjunto mi comprobante\.$/);
});

test('transferencia: al volver con ?r= de una transferencia en curso, abre la pantalla de la cuenta', async () => {
  const { tomar } = await cargarReservar({ search: '?r=tok-v',
    responder: respuestasRetomar({ ...reservaApartada('tok-v'), estado: 'pagando', forma_pago: 'transferencia', codigo: 'ZZ99YY', nombre: 'Ana' }) });
  assert.equal(tomar('#pt-codigo').textContent, 'ZZ99YY');
  assert.match(decodeURIComponent(tomar('#pt-wa').href), /A nombre de Ana\./);
});

// ─── Pago con Culqi (29-dic-2026) ───────────────────────────────────────────
const reservaCulqi = (token) => ({ ...reservaApartada(token), pasarela: 'culqi' });
async function pagarCulqi(cobro, alAbrir = (c) => { c.token = { id: 'tkn_test_abcdefgh12' }; c.culqi(); }) {
  const r = await cargarReservar({ search: '?r=tok-c', responder: (url) => {
    if (url.startsWith('/api/reservas/opciones')) return json(200, { suscripciones: true });
    if (url.startsWith('/api/reservas/estado')) return json(200, reservaCulqi('tok-c'));
    if (url.startsWith('/api/reservas/pagar')) return json(200, { ok: true, culqi: { llave: 'pk_test_x', monto_centimos: 25000, titulo: 'Plan', email: 'ana@example.com', nombres: 'Ana', apellidos: 'P', yape: true } });
    if (url.startsWith('/api/reservas/cobrar-culqi')) return cobro;
    if (url.startsWith('/api/reservas/horas')) return json(200, { dias: [], nutricionistas: [] });
    throw new Error(`fetch inesperado: ${url}`);
  } });
  window.location = { origin: 'https://prueba.local', href: 'https://prueba.local/reservar/' };
  window.removeEventListener = () => {};
  window.Culqi3DS = { reset() {}, generateDevice: async () => 'huella' };
  window.CulqiCheckout = class { open() { this.isOpen = true; setTimeout(() => alAbrir(this), 0); } close() { this.isOpen = false; } };
  llenarDatos(r.tomar);
  const antes = location.href;
  await r.tomar('#p4-form').disparar('submit', { preventDefault() {} });
  return { ...r, antes, cobros: r.llamadas.filter((l) => l.url.startsWith('/api/reservas/cobrar-culqi')) };
}

test('Culqi: al cobrar avisa que está procesando y va a la página final', async () => {
  const { tomar, cobros } = await pagarCulqi(json(200, { ok: true, estado: 'confirmada' }));
  assert.equal(tomar('#p4-pagar').textContent, 'Procesando tu pago…');
  assert.equal(location.href, '/reservar/listo/?r=tok-c');
  assert.equal(JSON.parse(cobros[0].init.body).token, 'tok-c');
});
test('Culqi: rechazada muestra el motivo y deja intentar de nuevo', async () => {
  const { tomar, antes } = await pagarCulqi(json(402, { error: 'Llama a tu banco.', motivo: 'rechazado' }));
  assert.equal(tomar('#p4-error').textContent, 'Llama a tu banco.');
  assert.equal(tomar('#p4-pagar').disabled, false);
  assert.equal(location.href, antes);
});
test('Culqi: cerrar la ventana reactiva el botón y no cobra', async () => {
  const { tomar, cobros } = await pagarCulqi(null, (c) => { c.closeCheckout(); c.close(); });
  assert.equal(tomar('#p4-pagar').disabled, false);
  assert.equal(tomar('#p4-pagar').textContent, 'Pagar S/250 con tarjeta o Yape');
  assert.equal(cobros.length, 0);
});
test('Culqi: sin saber si se cobró, va a la espera y el botón sigue apagado', async () => {
  const { tomar } = await pagarCulqi(json(500, {}));
  assert.equal(location.href, '/reservar/listo/?r=tok-c');
  assert.equal(tomar('#p4-pagar').disabled, true);
});
test('Culqi: hora vencida lleva a elegir otra', async () => {
  const { tomar } = await pagarCulqi(json(410, { error: 'Se venció el tiempo para pagar. Elige tu hora de nuevo.', motivo: 'vencida' }));
  assert.match(tomar('#p3-error').textContent, /Se venció/);
});
test('el código del link viaja al apartar; sin código no se manda', async () => {
  for (const [search, k] of [['?plan=basico&k=codigo-de-prueba', 'codigo-de-prueba'], ['?plan=basico', undefined]]) {
    const { tomar, llamadas } = await cargarReservar({ search, responder: (url) => {
      if (url.startsWith('/api/reservas/opciones')) return json(200, { suscripciones: false });
      if (url.startsWith('/api/reservas/horas')) return json(200, { dias: [], nutricionistas: [] });
      return json(200, { ...reservaApartada('t'), estado: undefined });
    } });
    await elegirHora(tomar);
    assert.equal(JSON.parse(llamadas.find((l) => l.url.startsWith('/api/reservas/apartar')).init.body).k, k);
  }
});
test('retomar una reserva con un cobro sin resolver: va a la espera, no al formulario', async () => {
  await cargarReservar({ search: '?r=tok-x', responder: (url) => (url.startsWith('/api/reservas/estado')
    ? json(200, { ...reservaCulqi('tok-x'), estado: 'expirada', cobro_en_curso: true }) : json(200, { suscripciones: false })) });
  assert.equal(location.href, '/reservar/listo/?r=tok-x');
});
