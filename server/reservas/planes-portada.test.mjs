// Planes de la portada remasterizada (encargo del 20-dic-2026, parte 3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { incluyenTodos, monthlyPlans, formasDePagoTexto } from '../../src/data/plans.js';

const leer = (ruta) => readFileSync(new URL(`../../${ruta}`, import.meta.url), 'utf8');
const planes = leer('src/components/Plans.astro');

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
  const marcado = planes.slice(planes.indexOf('<section'), planes.indexOf('<script>'));
  assert.ok(!/S\/\s?\d/.test(marcado) && !/>\s*\d{3,4}\s*</.test(marcado), 'hay un precio escrito a mano en Plans.astro');
  assert.ok(planes.includes('preciosAlMes(p.id)'), 'las tarjetas leen el precio de preciosAlMes');
  assert.ok(!leer('src/data/plans.js').includes('perMes:'), 'el precio al mes se calcula; no se guarda dos veces');
  assert.ok(!planes.includes('Sesiones uno a uno'), 'las ideas de la franja salen de plans.js');
});

test('planes: las tarjetas ya no llevan la línea de sesiones y controles', () => {
  assert.ok(!planes.includes('consultasMes') && !planes.includes('p.checkoutSummary'));
  // «Una sola sesión» salió del catálogo (Alejandro, 21-dic-2026), y con ella su globo «i».
  assert.ok(!planes.includes('singlePlan'));
});

test('planes: los botones conservan lo que usa la medición', () => {
  assert.match(planes, /href=\{`\/reservar\/\?plan=\$\{p\.id\}`\}/);
  assert.match(planes, /data-href=\{`\/reservar\/\?plan=\$\{p\.id\}`\}/);
  assert.match(planes, /btn\.dataset\.pkg = r\.dataset\.pkg/);
  assert.match(planes, /class="pbtn pbtn--star ap-seguir"/);
  assert.match(planes, /data-section="paquetes"/);
  assert.match(planes, /data-pkg=\{p\.name\}/);
  assert.match(planes, /aria-label=\{`Quiero \$\{p\.name\}`\}/);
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

test('planes: los precios de cada tarjeta van en el mismo orden que los botones del selector', () => {
  // Los dos salen de la misma lista MESES; el script los empareja por posición.
  assert.ok(planes.includes('{MESES.map((m) => (\n        <button type="button" data-meses={m}'));
  assert.ok(planes.includes("data-precios={MESES.map((m) => precios[m]).join(',')}"));
  assert.ok(planes.includes('{precios[MESES_INICIAL]}'), 'el precio que se ve al cargar es el de la duración marcada');
});
