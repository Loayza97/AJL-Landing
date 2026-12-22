// Catálogo único: la misma lista de planes en la portada y en el paso 1 de /reservar/ (ListaPlanes.astro,
// aprobada por Alejandro el 22-dic-2026, mockup C2): una barra de meses, «Planes para ti», «Planes para venir
// de a dos» (el Plan Parejas, recogido) y la evaluación. Sin «Una sola sesión».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { destinoLink, linkParejas } from '../../src/data/links-reserva.js';
import { OPCIONES_PAREJA } from '../../src/data/pago-parejas.js';
import { plans, planParejas, planesFamiliares, incluyenTodos, monthlyPlans } from '../../src/data/plans.js';

const leer = (ruta) => readFileSync(new URL(`../../${ruta}`, import.meta.url), 'utf8');
// Lo que se ve: sin comentarios (// …, /* … */, <!-- … -->), que pueden nombrar lo que se quitó.
const sinComentarios = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*\/\/.*$/gm, '');
const planes = leer('src/components/Plans.astro');
const franja = leer('src/components/IncluyenFranja.astro');
const lista = leer('src/components/ListaPlanes.astro');
const listaJs = leer('src/scripts/lista-planes.js');
const portada = leer('src/pages/index.astro');
const reservar = leer('src/pages/reservar/index.astro');

test('familiares: una lista de opciones, con Parejas como la única hoy', () => {
  assert.equal(planesFamiliares.titulo, 'Planes familiares');
  assert.equal(planesFamiliares.badge, 'Nuevo');
  assert.equal(planesFamiliares.resumen, 'Plan Parejas: para venir de a dos. Pronto, más opciones.');
  assert.ok(Array.isArray(planesFamiliares.opciones));
  assert.deepEqual(planesFamiliares.opciones.map((o) => o.id), [planParejas.id]);
});

test('familiares: Parejas en tres tarjetas, con los precios de planParejas y una sola recomendada', () => {
  const [op] = planesFamiliares.opciones;
  assert.deepEqual(op.tarjetas.map((t) => t.id), ['pareja_mes', 'pareja_constancia', 'pareja_acompanamiento']);
  assert.deepEqual(op.tarjetas.map((t) => t.nombre), ['3 sesiones · 1 mes', '7 sesiones · 3 meses', '5 sesiones · 3 meses']);
  assert.deepEqual(op.tarjetas.map((t) => t.precio), [420, 325, 275]);
  assert.deepEqual(op.tarjetas.map((t) => t.losDos), [840, 650, 550]);
  assert.deepEqual(op.tarjetas.map((t) => t.unidad), ['cada uno', 'al mes, cada uno', 'al mes, cada uno']);
  assert.deepEqual(op.tarjetas.map((t) => t.unidadLosDos), ['los dos', 'al mes los dos', 'al mes los dos']);
  assert.deepEqual(op.tarjetas.filter((t) => t.highlight).map((t) => t.id), ['pareja_constancia']);
  assert.equal(op.badge, 'Recomendado');
});

test('familiares: la misma franja de tres ideas, «para cada uno», con su propio detalle', () => {
  const [op] = planesFamiliares.opciones;
  assert.equal(op.nota, 'para cada uno');
  assert.equal(op.incluye.length, incluyenTodos.length);
  for (const x of op.incluye) assert.ok(x.titulo && x.detalle.length > 40, x.titulo);
  assert.equal(op.intro, 'Un plan pensado para la vida en pareja: comer juntos, salir y seguir disfrutando.');
});

test('portada: un solo catálogo, sin «Una sola sesión» ni el bloque grande de Parejas', () => {
  assert.ok(!/singlePlan|ap-sola|Una sola sesión|ap-i\b/.test(sinComentarios(planes + lista)), 'sigue la sesión suelta');
  assert.ok(!portada.includes('<PlanParejas'), 'la portada aún pinta el bloque grande de Parejas');
  assert.ok(!planes.includes('href="#section-parejas"'), 'la pastilla «NUEVO Plan Parejas · Ver ↓» sigue arriba');
});

// Alejandro, 22-dic-2026: la portada y la lista de planes «deberían estar iguales»; «el tab del plan parejas
// pareciese que viene como que de otro flujo».
test('la misma lista de planes en la portada y en el paso 1 de /reservar/', () => {
  assert.equal((planes.match(/<ListaPlanes modo="portada"/g) || []).length, 1);
  assert.equal((reservar.match(/<ListaPlanes modo="reserva"/g) || []).length, 1);
  // Las pantallas «¿Por cuánto tiempo?» y la propia del Plan Parejas ya no existen.
  for (const paso of ['p2', 'pp']) assert.ok(!reservar.includes(`data-paso="${paso}"`), `sigue la pantalla ${paso}`);
  assert.deepEqual([...reservar.matchAll(/class="rs-paso" data-paso="(\w+)"/g)].map((m) => m[1]), ['p1', 'p3', 'p4', 'pt']);
  assert.ok(!reservar.includes('PlanParejas'), 'la página ya no importa la pantalla de Parejas');
});

test('lista de planes: una sola barra de meses, que entra en 6 y cambia el precio de todas las filas', () => {
  assert.equal((lista.match(/class="lp-seg"/g) || []).length, 1, 'una sola barra para todos los planes');
  assert.match(lista, /const MESES = \[1, 3, 6\];\s*const MESES_INICIAL = 6;/);
  assert.match(lista, /data-precios=\{MESES\.map\(\(m\) => precios\[m\]\)\.join\(','\)\}>\{precios\[MESES_INICIAL\]\}/);
  assert.ok(lista.indexOf('<IncluyenLista') < lista.indexOf('class="lp-seg"'), 'lo que incluyen va antes de la barra');
  assert.ok(lista.indexOf('Planes para ti') < lista.indexOf('Planes para venir de a dos'));
  assert.ok(lista.indexOf('Planes para venir de a dos') < lista.indexOf('data-lp-seguir'), 'un solo botón, después de los dos grupos');
  assert.equal((lista.match(/data-lp-seguir/g) || []).length, 1);
});

test('lista de planes: el Plan Parejas es una fila recogida que se abre, corta y sin movimiento si se pide', () => {
  assert.match(lista, /class="lp-fam" data-lp-fam aria-expanded="false" aria-controls=\{`\$\{nombre\}-parejas`\}/);
  assert.ok(lista.includes('desde {formatoSoles(planParejasDesde())} al mes cada uno'));
  assert.ok(lista.includes('OPCIONES_PAREJA.map'), 'las filas salen de los datos');
  assert.match(lista, /hidden=\{o\.meses !== 3\}/, 'al abrirse muestra las de 3 meses');
  assert.ok(lista.includes('class="desp lp-famdet"'), 'se abre con el desplegable común (global.css)');
  assert.match(lista, /prefers-reduced-motion: reduce[\s\S]*\.lp-famdet/);
  // Parejas existe en 1 y 3 meses: con 6 marcado, al abrirlo la barra pasa a 3.
  assert.match(listaJs, /const MESES_PAREJA = \[1, 3\];/);
  assert.match(listaJs, /if \(!MESES_PAREJA\.includes\(meses\)\) ponerMeses\(3\);/);
});

test('lo que incluyen: una sola lista con el detalle de cada beneficio, la misma en la portada y en /reservar/', () => {
  const il = leer('src/components/IncluyenLista.astro');
  assert.ok(il.includes('Todos los planes incluyen'));
  assert.equal((lista.match(/<IncluyenLista/g) || []).length, 1, 'en la lista de planes sale una sola vez');
  assert.ok(!planes.includes('<IncluyenLista') && !reservar.includes('<IncluyenLista'), 'las páginas no la repiten: viene con la lista de planes');
  // Lo propio de Parejas y de la evaluación va detrás de un enlace, sin repetir la lista.
  assert.equal((lista.match(/<IncluyenFranja soloBoton/g) || []).length, 2);
  assert.ok(lista.includes('detalle={planParejas.incluye}'));
  // «Qué incluye» del plan marcado (22-dic-2026): los tres textos van en la página, empiezan por las sesiones
  // del mes y el script muestra el del plan marcado.
  assert.ok(lista.includes('<div class="desp is-on lp-det-zona" data-lp-det>'));
  assert.match(lista, /<p><b>\{p\.incluyeMes\.total\}:<\/b> \{p\.incluyeMes\.desglose\}<\/p>/);
  assert.ok(lista.includes('{p.firstMonthEval && <p><b>El primer mes, además:</b> {EVAL_PRIMER_MES}</p>}'));
  assert.ok(listaJs.includes("d.hidden = d.dataset.lpDetPlan !== r.value"));
  // La flecha va pegada a la última palabra y cada línea abre su detalle.
  assert.match(il, /class="il-nw">\{ultima\}<i class="il-fl"/);
  assert.match(il, /aria-expanded="false" aria-controls=\{`\$\{id\}-\$\{i\}`\}/);
  assert.ok(franja.includes('Ver qué incluye'), 'la franja queda para el enlace suelto');
});

test('lista de planes: el botón lleva a la reserva con lo marcado; WhatsApp queda para dudas de Parejas', () => {
  assert.ok(listaJs.includes('`/reservar/?plan=parejas&opcion=${r.value}`'), 'una opción de Parejas lleva su opción');
  assert.ok(listaJs.includes('`/reservar/?plan=${r.value}&meses=${meses}`'), 'un plan lleva sus meses');
  for (const o of OPCIONES_PAREJA) {
    assert.equal(linkParejas(o.id), `/reservar/?plan=parejas&opcion=${o.id}`);
    const q = new URLSearchParams(linkParejas(o.id).split('?')[1]);
    assert.deepEqual(destinoLink(q.get('plan'), null, null, q.get('opcion')), { paso: 'p3', plan: o.id, pareja: true, meses: o.meses });
  }
  assert.equal((lista.match(/data-wa-section=/g) || []).length, 1, 'un solo enlace a WhatsApp');
  assert.match(lista, /data-wa-pkg=\{planParejas\.name\}/);
  assert.match(lista, /data-wa-msg=\{planParejas\.waMensaje\}/);
  assert.ok(lista.includes('¿Dudas? Escríbenos'));
  // Con la venta web de Parejas cerrada, «Continuar» abre ese WhatsApp.
  assert.ok(leer('src/scripts/reservar.js').includes("if (!(await parejasAbiertas)) { document.querySelector('[data-lp][data-modo=\"reserva\"] .lp-dudas')?.click(); return; }"));
});

test('/reservar/: el paso 1 ya no ofrece «Una sola sesión», pero los links viejos a basico siguen sirviendo', () => {
  assert.ok(!reservar.includes('data-producto="basico"'));
  assert.ok(!sinComentarios(reservar).includes('Una sola sesión'));
  assert.ok(reservar.includes('catalogo.basico'), 'el catálogo del navegador aún conoce basico (?plan=basico)');
  assert.ok(Object.hasOwn(plans, 'basico'), 'el servidor sigue cotizando basico');
});

test('textos: sin comunidad ni «en la app» en lo que ve el paciente (las asesorías grupales volvieron el 22-dic-2026)', () => {
  const prohibido = /en la app|comunidad|clases? en vivo/i;
  const datos = JSON.stringify({ plans, planParejas, planesFamiliares });
  assert.ok(!prohibido.test(datos), datos.match(prohibido)?.[0]);
  for (const ruta of ['src/components/Plans.astro', 'src/components/ListaPlanes.astro', 'src/scripts/lista-planes.js', 'src/components/IncluyenFranja.astro', 'src/components/IncluyenLista.astro',
    'src/components/HowItWorks.astro', 'src/components/FAQ.astro']) {
    const m = sinComentarios(leer(ruta)).match(prohibido);
    assert.ok(!m, `${ruta}: «${m?.[0]}»`);
  }
  // Lo que incluye cada plan sale de los datos de arriba.
  assert.ok(lista.includes('p.incluyeMes.total'));
});

test('evaluación: ya no tiene sección en la portada y se sigue vendiendo en /reservar/', () => {
  assert.ok(!/<Evaluation\b/.test(leer('src/pages/index.astro')), 'la portada no dibuja la sección');
  for (const f of ['Encabezado', 'Hero', 'FAQ', 'Plans', 'Testimonials', 'CtaFinal', 'Footer', 'Ubicacion', 'VideoComoTrabajamos']) {
    assert.ok(!leer(`src/components/${f}.astro`).includes('section-evaluation'), `${f} no apunta a la sección que salió`);
  }
  assert.ok(lista.includes('class="lp-eval-btn" data-producto="evaluacion"'), 'en /reservar/ es un botón que abre su calendario');
  assert.ok(lista.includes('class="lp-eval-btn" href="/reservar/?plan=evaluacion"'), 'en la portada es un enlace a la reserva');
});

test('evaluación: avisa antes de pagar que no incluye plan de alimentación', () => {
  assert.ok(plans.evaluacion.checkoutSummary.includes('No incluye plan de alimentación'));
  assert.match(lista, /Evaluación · 30 minutos[\s\S]{0,60}No incluye plan de alimentación/);
});

test('textos: «la misma nutricionista» y «una nutricionista» pasan a una forma que sirve para hombre o mujer', () => {
  for (const ruta of ['src/pages/condiciones.astro', 'src/pages/reservar/index.astro', 'src/pages/reservar/reubicar.astro', 'src/pages/panel/index.astro', 'src/data/plans.js'])
    assert.ok(!/(la misma|(?<!un o )una) nutricionista/i.test(sinComentarios(leer(ruta))), ruta);
});

test('textos: la FAQ y «Así funciona» ya no ofrecen la sesión única', () => {
  for (const ruta of ['src/components/FAQ.astro', 'src/components/HowItWorks.astro'])
    assert.ok(!/sesión única|una sola sesión/i.test(sinComentarios(leer(ruta))), ruta);
});

test('Parejas: tomar las dos sesiones juntas es una recomendación, no una regla', () => {
  assert.equal(planParejas.incluye[0].detalle, 'Les recomendamos tomarlas el mismo día, una después de la otra. La primera es como una sesión conjunta de 2 horas, una hora para cada uno: así conocemos mejor cómo come cada uno, sus rutinas y lo que comparten. Si les conviene más, también podemos separarlas. En Lince o por videollamada.');
  assert.equal(planParejas.incluye[1].detalle, 'Cada uno tiene su propio plan, según su objetivo y lo que le gusta comer. Los armamos pensando también en lo que comparten: sus rutinas, las comidas juntos y los días que salen.');
  assert.ok(!Object.hasOwn(planParejas, 'nota'), 'la nota repetía la regla anterior');
  const condiciones = leer('src/pages/condiciones.astro');
  assert.ok(!condiciones.includes('Sus sesiones van seguidas'));
  assert.match(condiciones, /Les recomendamos tomar sus sesiones seguidas, el mismo día[^<]*pidiéndolo por WhatsApp/);
});

test('la evaluación: misma tarjeta que Parejas y la devolución de los S/80 dicha igual en todas partes (21-dic-2026)', () => {
  const [consiste, devolucion] = plans.evaluacion.detalle;
  assert.equal(consiste.titulo, 'En qué consiste');
  assert.equal(devolucion.titulo, 'Si te suscribes al terminar');
  assert.match(devolucion.detalle, /^Si te suscribes al terminar la evaluación por 3 o 6 meses, te devolvemos los S\/80\. Cuando acaban los 30 minutos/);
  // Desde el 21-dic-2026 (opción C) va en una caja aparte, debajo de «Continuar», con su propio botón.
  assert.match(lista, /<aside class="lp-eval"[\s\S]{0,700}data-producto="evaluacion"/);
  assert.ok(lista.indexOf('data-lp-seguir') < lista.indexOf('<aside class="lp-eval"'), 'debajo del botón de los planes');
  for (const f of ['src/pages/condiciones.astro', 'src/data/condiciones.js', 'src/components/FAQ.astro']) {
    const t = leer(f);
    assert.match(t, /en la misma cita y antes de la entrevista a profundidad/, f);
    assert.match(t, /3 o 6 meses.{0,130}te devolvemos los S\/80.{0,20} después de confirmar el pago del paquete/, f);
    assert.match(t, /Más tarde ese (mismo )?día ya no aplica/, f);
  }
});

test('privacidad: las edades de quienes compran se miran en conjunto, en la política y en su resumen (21-dic-2026)', () => {
  const politica = leer('src/pages/privacidad.astro');
  assert.ok(politica.includes('De quien paga pedimos siempre la fecha de nacimiento: para comprobar que es mayor de edad y para conocer, en conjunto, las edades de quienes compran y así orientar nuestros servicios y nuestra publicidad.'));
  assert.match(politica, /<td>Conocer, en conjunto y sin identificar a nadie, las edades/);
  assert.match(leer('src/data/condiciones.js'), /miramos, en conjunto, las edades de quienes compran/);
});

test('/reservar/: filas con bolita, un solo botón, y «¿Cómo quieres pagar?» en el paso de datos, sin cuotas (22-dic-2026)', () => {
  const js = leer('src/scripts/reservar.js');
  const pagina = sinComentarios(reservar);
  assert.ok(!pagina.includes('class:list={[\'rs-plan\''), 'ya no hay tarjetas grandes con botón por plan');
  assert.match(lista, /checked=\{p\.id === recomendado\.id\}/, 'el recomendado viene marcado');
  // La forma de pago se pregunta al final (Alejandro, 22-dic-2026: «debería salir en la tab de pago»).
  const p4 = pagina.slice(pagina.indexOf('data-paso="p4"'), pagina.indexOf('data-paso="pt"'));
  assert.match(p4, /id="p4-forma" hidden>\s*<h2 id="p4-forma-t">¿Cómo quieres pagar\?<\/h2>/);
  assert.ok(p4.indexOf('id="p4-forma"') < p4.indexOf('id="p4-pagar"'), 'antes del botón de pagar');
  assert.ok(p4.indexOf('value="mensual"') < p4.indexOf('value="completo"'), 'el cobro cada mes va primero');
  assert.ok(!pagina.slice(0, pagina.indexOf('data-paso="p4"')).includes('name="forma"'), 'antes del paso 4 no se pregunta la forma');
  assert.ok(js.includes("estado.eligeForma ? (estado.formaElegida ?? 'mensual')"), 'el cobro cada mes viene marcado');
  // Al apartar la hora ya no viaja la forma: el servidor la fija al pagar.
  assert.ok(!/apartar'[\s\S]{0,300}forma: estado\.forma/.test(js), 'apartar sigue mandando la forma');
  assert.ok(js.includes("if (estado.eligeForma) datos = { ...datos, forma: transferencia ? 'completo' : estado.forma };"));
  assert.ok(!/12 cuotas/.test(pagina + js + lista), 'sin «hasta 12 cuotas» en /reservar/ (Alejandro, 21-dic-2026)');
  assert.ok(!js.includes('Si cancelas antes de terminar, pagas la diferencia'), 'las condiciones no se repiten en la forma de pago');
  assert.ok(!js.includes("$('#f-pac-correo')"), 'no se lee una caja que ya no existe');
});

test('qué incluye cada plan: empieza por las sesiones del mes, sin «atención prioritaria» (Alejandro, 22-dic-2026)', () => {
  const porId = Object.fromEntries(monthlyPlans.map((p) => [p.id, p]));
  assert.equal(porId.acompanamiento.incluyeMes.total, '1 sesión cada mes');
  assert.equal(porId.constancia.incluyeMes.total, '2 sesiones cada mes');
  assert.equal(porId.transformacion.incluyeMes.total, '4 sesiones cada mes');
  for (const p of monthlyPlans) {
    const n = Number(p.name.match(/^\d+/)[0]);
    assert.ok(p.incluyeMes.total.startsWith(`${n} sesi`), `${p.name}: el total coincide con el nombre`);
    if (n > 1) assert.match(p.incluyeMes.desglose, /donde ajustamos tu plan/, `${p.name}: los controles ajustan el plan`);
  }
  assert.ok(!/prioritaria/i.test(JSON.stringify(monthlyPlans)));
});

test('desplegables: los tres usan el mismo comportamiento, definido una vez', () => {
  const glob = leer('src/styles/global.css');
  const tok = leer('src/styles/tokens.css');
  const il = leer('src/components/IncluyenLista.astro');
  const desp = leer('src/scripts/despliegue.js');
  assert.match(tok, /--desp-abrir: \.28s;/);
  assert.match(tok, /--desp-cerrar: \.2s;/, 'cerrar es más corto que abrir');
  assert.match(glob, /\.desp \{ display: grid; grid-template-rows: 0fr; visibility: hidden;/);
  assert.match(glob, /prefers-reduced-motion: reduce\) \{ \.desp, \.desp\.is-on \{ transition: none; \} \}/);
  assert.ok(il.includes('class="desp il-d"') && lista.includes('class="desp lp-famdet"') && lista.includes('data-lp-det-panel'));
  assert.ok(!/<details/.test(lista), '«Qué incluye» ya no es un <details> que salta');
  // Lo tocado no se mueve: al abrir Parejas, «Qué incluye» se recoge arriba y la página compensa.
  assert.match(listaJs, /fam\?\.addEventListener\('click', \(\) => \{ sostener\(fam\); abrirParejas/);
  assert.match(listaJs, /det\.classList\.toggle\('is-on', individual\)/);
  assert.ok(il.includes('sostener(b)'));
  assert.match(desp, /export function sostener/);
});
