// Planes de la portada remasterizada (encargo del 20-dic-2026, parte 3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { incluyenTodos, monthlyPlans, formasDePagoTexto } from '../../src/data/plans.js';

const leer = (ruta) => readFileSync(new URL(`../../${ruta}`, import.meta.url), 'utf8');
const planes = leer('src/components/Plans.astro');
// Desde el 22-dic-2026 la lista de planes (barra de meses, filas y botón) vive en un componente que comparten la
// portada y el paso 1 de /reservar/.
const lista = leer('src/components/ListaPlanes.astro');
const listaJs = leer('src/scripts/lista-planes.js');

test('planes: «Todos los planes incluyen», tres ideas letra por letra', () => {
  assert.deepEqual(incluyenTodos.map((x) => x.idea), [
    'Sesiones uno a uno con tu nutricionista',
    'Tu plan te dice qué pedir en la calle',
    'Seguimiento diario entre sesiones',
  ]);
});

test('planes: «Ver qué incluye» tiene un detalle por idea, con su título', () => {
  assert.deepEqual(incluyenTodos.map((x) => x.titulo), ['Tus sesiones', 'Tu plan', 'Tu seguimiento diario']);
  for (const x of incluyenTodos) assert.ok(x.detalle.length > 60, x.titulo);
  // Fuera de la web por ahora (Alejandro, 20-dic-2026): el recurso gratis. Las asesorías grupales volvieron el
  // 22-dic-2026, solo dentro del detalle del tercer beneficio y con sus dos horarios.
  assert.match(incluyenTodos[2].detalle, /asesorías grupales.*miércoles de 7 a 8 p\. m\..*domingos de 8 a 9 p\. m\./);
  // «No decir en la app» (Alejandro, 20-dic-2026).
  for (const x of incluyenTodos) assert.ok(!/recurso gratis|en la app/i.test(`${x.idea} ${x.detalle}`), x.titulo);
});

test('planes: una sola recomendada, con su cinta', () => {
  assert.deepEqual(monthlyPlans.filter((p) => p.highlight).map((p) => [p.id, p.badge]), [['constancia', 'Recomendado']]);
});

test('planes: los precios y los textos no se escriben dentro del componente', () => {
  // Ni «S/320» ni un número suelto de tres o cuatro cifras en el marcado (los estilos sí llevan medidas).
  for (const [nombre, texto] of [['Plans.astro', planes], ['ListaPlanes.astro', lista]]) {
    const marcado = texto.slice(texto.indexOf('\n---\n', 4), texto.indexOf('<style>'));
    assert.ok(!/S\/\s?\d/.test(marcado) && !/>\s*\d{3,4}\s*</.test(marcado), `hay un precio escrito a mano en ${nombre}`);
  }
  assert.ok(lista.includes('preciosAlMes(p.id)'), 'las filas leen el precio de preciosAlMes');
  assert.ok(!leer('src/data/plans.js').includes('perMes:'), 'el precio al mes se calcula; no se guarda dos veces');
  assert.ok(!(planes + lista).includes('Sesiones uno a uno'), 'las ideas de la lista salen de plans.js');
});

test('planes: las filas no llevan la línea de sesiones y controles (va en el detalle del primer beneficio)', () => {
  assert.ok(!planes.includes('consultasMes') && !planes.includes('p.checkoutSummary'));
  assert.ok(!/<label class="lp-op">[\s\S]{0,600}consultasMes/.test(lista.replace('data-sesiones={sesionesDe(p)}', '')));
  // «Una sola sesión» salió del catálogo (Alejandro, 21-dic-2026), y con ella su globo «i».
  assert.ok(!(planes + lista).includes('singlePlan'));
});

test('planes: el botón conserva lo que usa la medición y sigue a lo marcado', () => {
  assert.match(lista, /class="pbtn pbtn--star lp-seguir" data-lp-seguir/);
  assert.match(lista, /data-section="paquetes" data-pkg=\{recomendado\.name\} aria-label=\{`Quiero \$\{recomendado\.name\}`\}/);
  assert.match(lista, /href=\{`\/reservar\/\?plan=\$\{recomendado\.id\}&meses=\$\{MESES_INICIAL\}`\}/, 'sin JavaScript lleva al recomendado');
  assert.match(lista, /data-pkg=\{p\.name\}/);
  assert.match(listaJs, /seguir\.dataset\.pkg = r\.dataset\.pkg;/);
  assert.match(listaJs, /seguir\.setAttribute\('aria-label', `Quiero \$\{r\.dataset\.pkg\}`\);/);
  // El botón flotante de WhatsApp se aparta de este botón.
  assert.ok(leer('src/scripts/flotante-se-aparta.js').includes("'.lp-seguir'"));
});

test('planes: formas de pago en una frase', () => {
  assert.equal(formasDePagoTexto(), 'Pagas con Yape, transferencia o tarjeta.');
});

test('conteo de precios: empieza en el valor actual y termina exacto en el nuevo', async () => {
  const { valorEnConteo } = await import('../../src/data/conteo.js');
  assert.equal(valorEnConteo(325, 440, 0), 325);
  assert.equal(valorEnConteo(325, 440, 1), 440);
  assert.equal(valorEnConteo(440, 325, 1), 325);
  const medio = valorEnConteo(325, 440, 0.5);
  assert.ok(medio > 325 && medio < 440 && Number.isInteger(medio));
});

test('conteo de precios: ante un avance raro muestra el precio verdadero, nunca uno a medias', async () => {
  const { valorEnConteo } = await import('../../src/data/conteo.js');
  assert.equal(valorEnConteo(325, 440, 1.7), 440);
  assert.equal(valorEnConteo(325, 440, NaN), 440);
  assert.equal(valorEnConteo(325, 440, -3), 325);
});

test('planes: los precios de cada fila van en el mismo orden que los botones de la barra de meses', () => {
  // Los dos salen de la misma lista MESES; el script los empareja por posición.
  assert.ok(lista.includes('{MESES.map((m) => (\n      <button type="button" data-lp-meses={m}'));
  assert.ok(lista.includes("data-precios={MESES.map((m) => precios[m]).join(',')}"));
  assert.ok(lista.includes('{precios[MESES_INICIAL]}'), 'el precio que se ve al cargar es el de la duración marcada');
  assert.ok(listaJs.includes('const k = MESES.indexOf(meses);'));
});
