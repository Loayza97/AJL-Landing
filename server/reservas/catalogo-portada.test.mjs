// Catálogo único de la portada (aprobado por Alejandro el 21-dic-2026, opción B):
// arriba los planes individuales; debajo, la fila «Planes familiares · Nuevo», que se
// despliega con el Plan Parejas en las mismas tarjetas y la misma franja. Sin «Una sola sesión».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { destinoLink, linkParejas } from '../../src/data/links-reserva.js';
import { plans, planParejas, planesFamiliares, incluyenTodos } from '../../src/data/plans.js';

const leer = (ruta) => readFileSync(new URL(`../../${ruta}`, import.meta.url), 'utf8');
// Lo que se ve: sin comentarios (// …, /* … */, <!-- … -->), que pueden nombrar lo que se quitó.
const sinComentarios = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/^\s*\/\/.*$/gm, '');
const planes = leer('src/components/Plans.astro');
const franja = leer('src/components/IncluyenFranja.astro');
const parejas = leer('src/components/PlanParejas.astro');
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
  assert.ok(!/singlePlan|ap-sola|Una sola sesión|ap-i\b/.test(sinComentarios(planes)), 'sigue la sesión suelta en Plans.astro');
  assert.ok(!portada.includes('<PlanParejas'), 'la portada aún pinta el bloque grande de Parejas');
  assert.ok(!planes.includes('href="#section-parejas"'), 'la pastilla «NUEVO Plan Parejas · Ver ↓» sigue arriba');
  assert.ok(planes.includes('planesFamiliares.opciones'), 'las opciones familiares salen de los datos');
});

test('portada: la fila familiar es un botón que despliega su panel, corto y sin movimiento si se pide', () => {
  assert.match(planes, /class="ap-fam"[^>]*aria-expanded="false"[^>]*aria-controls="ap-familiares"/s);
  assert.ok(planes.includes('id="ap-familiares"'));
  assert.match(planes, /grid-template-rows \.2s/);
  assert.match(planes, /prefers-reduced-motion: reduce[\s\S]*\.ap-famdet/);
});

test('lo que incluyen: una sola lista con el detalle de cada beneficio, en portada, paso 2 y Parejas', () => {
  const lista = leer('src/components/IncluyenLista.astro');
  assert.ok(lista.includes('Todos los planes incluyen'));
  assert.equal((planes.match(/<IncluyenLista/g) || []).length, 1, 'en la portada sale una sola vez');
  assert.ok(planes.indexOf('<IncluyenLista') < planes.indexOf('class="ap-seg"'), 'bajo el título, antes del selector de meses');
  // Los planes familiares no repiten la lista: solo el enlace a su detalle.
  assert.equal((planes.match(/<IncluyenFranja soloBoton/g) || []).length, 1);
  assert.ok(parejas.includes('<IncluyenLista'), 'el paso de parejas de /reservar/ usa la misma lista');
  assert.ok(reservar.includes('<IncluyenLista'), 'el paso 2 de /reservar/ usa la misma lista');
  // La flecha va pegada a la última palabra y cada línea abre su detalle.
  assert.match(lista, /class="il-nw">\{ultima\}<i class="il-fl"/);
  assert.match(lista, /aria-expanded="false" aria-controls=\{`\$\{id\}-\$\{i\}`\}/);
  assert.ok(franja.includes('Ver qué incluye'), 'la franja queda para el enlace suelto');
});

test('portada: el «Continuar» de Parejas lleva a la reserva con su opción; WhatsApp queda para dudas', () => {
  const tarjeta = planes.slice(planes.indexOf('{o.tarjetas.map'), planes.lastIndexOf('¿Dudas? Escríbenos'));
  const boton = tarjeta.slice(tarjeta.indexOf('<a href={linkParejas(t.id)}'), tarjeta.indexOf('>Continuar</a>'));
  assert.ok(boton.includes('href={linkParejas(t.id)}'));
  assert.ok(tarjeta.includes('data-href={linkParejas(t.id)}'), 'cada fila lleva a su opción');
  assert.ok(!boton.includes('data-wa-'), 'el botón ya no cuenta como contacto por WhatsApp');
  for (const t of planesFamiliares.opciones[0].tarjetas) {
    const q = new URLSearchParams(linkParejas(t.id).split('?')[1]);
    assert.deepEqual(destinoLink(q.get('plan'), null, null, q.get('opcion')), { paso: 'pp', opcion: t.id });
  }
  assert.ok(parejas.includes('OPCIONES_PAREJA.map') && parejas.includes('data-pp-op={o.id}'));
  assert.equal((planes.match(/data-wa-section="parejas"/g) || []).length, 1, 'un solo enlace a WhatsApp');
  assert.match(planes, /data-wa-pkg=\{planParejas\.name\}/);
  assert.match(planes, /data-wa-msg=\{planParejas\.waMensaje\}/);
});

test('/reservar/: el paso de parejas conserva la compra y el interruptor', () => {
  for (const x of ['data-pp-compra', 'data-pp-info', 'data-pp-elegir={o.id}', 'value="completo"', 'value="mensual"', 'id="pp-ir"', 'data-wa-section={seccion}', '¿Dudas? Escríbenos', 'formasDePagoTexto()'])
    assert.ok(parejas.includes(x), x);
  assert.ok(reservar.includes('<PlanParejas seccion="reservar_parejas" />'));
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
  for (const ruta of ['src/components/Plans.astro', 'src/components/PlanParejas.astro', 'src/components/IncluyenFranja.astro', 'src/components/IncluyenLista.astro',
    'src/components/HowItWorks.astro', 'src/components/FAQ.astro']) {
    const m = sinComentarios(leer(ruta)).match(prohibido);
    assert.ok(!m, `${ruta}: «${m?.[0]}»`);
  }
  // Las sesiones del plan en «Tu plan incluye» de la pantalla 2 de /reservar/ (el resto de la página habla de la app del banco o de Yape).
  const incluye = reservar.slice(reservar.indexOf('const sesionesDe'), reservar.indexOf('];', reservar.indexOf('const sesionesDe')));
  assert.ok(incluye.length > 0 && !prohibido.test(incluye), incluye);
});

test('evaluación: ya no tiene sección en la portada y se sigue vendiendo en /reservar/', () => {
  assert.ok(!/<Evaluation\b/.test(leer('src/pages/index.astro')), 'la portada no dibuja la sección');
  for (const f of ['Encabezado', 'Hero', 'FAQ', 'Plans', 'Testimonials', 'CtaFinal', 'Footer', 'Ubicacion', 'VideoComoTrabajamos']) {
    assert.ok(!leer(`src/components/${f}.astro`).includes('section-evaluation'), `${f} no apunta a la sección que salió`);
  }
  assert.ok(leer('src/pages/reservar/index.astro').includes('class="rs-eval-btn" data-producto="evaluacion"'));
});

test('evaluación: avisa antes de pagar que no incluye plan de alimentación', () => {
  assert.ok(plans.evaluacion.checkoutSummary.includes('No incluye plan de alimentación'));
  assert.match(reservar, /Evaluación · 30 minutos[\s\S]{0,60}No incluye plan de alimentación/);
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
  assert.match(leer('src/pages/reservar/index.astro'), /<aside class="rs-eval"[\s\S]{0,400}data-producto="evaluacion"/);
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

test('/reservar/ pasos 1 y 2 como el mockup del 20-dic-2026: filas con bolita, un solo botón y sin cuotas (21-dic-2026)', () => {
  const js = leer('src/scripts/reservar.js');
  const pagina = sinComentarios(reservar);
  assert.ok(!pagina.includes('class:list={[\'rs-plan\''), 'ya no hay tarjetas grandes con botón por plan');
  assert.match(pagina, /<input type="radio" name="p1-plan" value=\{p\.id\} checked=\{p\.highlight\} \/>/, 'el recomendado viene marcado');
  assert.ok(pagina.includes('id="p1-seguir">Continuar</button>'));
  assert.ok(js.includes("function filaDuracion(o)") && !js.includes('tarjetaDuracion'));
  assert.ok(js.includes("=== '3'"), 'el paso 2 viene con 3 meses marcado');
  assert.ok(js.includes('o.ahorro ? `Ahorras ${formatoSoles(o.ahorro)}`'), 'debajo de cada duración, solo el ahorro');
  assert.ok(js.includes('al mes, durante ${d.meses} meses · solo con tarjeta'), 'el cobro mensual dicho simple');
  assert.ok(!/12 cuotas/.test(pagina + js), 'sin «hasta 12 cuotas» en /reservar/ (Alejandro, 21-dic-2026)');
  assert.ok(js.includes("linea('Todo ahora'") && js.includes("linea('Un cobro cada mes'"));
  assert.ok(!js.includes('Si cancelas antes de terminar, pagas la diferencia'), 'las condiciones no se repiten en la forma de pago');
  assert.ok(!js.includes("$('#f-pac-correo')"), 'no se lee una caja que ya no existe');
});
