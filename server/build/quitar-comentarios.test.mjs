import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { quitarComentarios, quitarComentariosDe } from './quitar-comentarios.mjs';

test('quita los comentarios y deja el texto visible igual', () => {
  const html = '<p>Hola<!-- nota de ejemplo «x» -->, Ana</p><!-- otra\nen dos líneas --><b>fin</b>';
  assert.equal(quitarComentarios(html), '<p>Hola, Ana</p><b>fin</b>');
});

test('no toca scripts, estilos, textarea ni atributos', () => {
  const html = [
    '<script>const a = "<!-- no es comentario -->"; if (x<y) {}</script>',
    '<script type="application/ld+json">{"t":"<!-- -->"}</script>',
    '<style>.a::after{content:"<!-- -->"}</style>',
    '<textarea><!-- lo que escribió --></textarea>',
    '<a title="a --> b <!-- c" href="/x">enlace</a>',
    '<img alt=\'<!-- \' src="/f.png" />',
  ].join('');
  assert.equal(quitarComentarios(html), html);
});

test('deja los comentarios condicionales y un < suelto', () => {
  const html = '<!--[if mso]><table><![endif]--><p>2 < 3</p>';
  assert.equal(quitarComentarios(html), html);
});

test('un comentario sin cerrar se quita hasta el final; sin comentarios no cambia nada', () => {
  assert.equal(quitarComentarios('<p>a</p><!-- sin cerrar'), '<p>a</p>');
  const limpio = '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><p>x</p></body></html>';
  assert.equal(quitarComentarios(limpio), limpio);
});

test('recorre dist: reescribe los .html con comentarios y no toca lo demás', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dist-'));
  await mkdir(join(dir, 'pagina'));
  await writeFile(join(dir, 'index.html'), '<p>a<!-- x --></p>');
  await writeFile(join(dir, 'pagina', 'index.html'), '<p>b</p>');
  await writeFile(join(dir, 'app.js'), '// <!-- no se toca -->');
  assert.deepEqual(await quitarComentariosDe(dir), { archivos: 1 });
  assert.equal(await readFile(join(dir, 'index.html'), 'utf8'), '<p>a</p>');
  assert.equal(await readFile(join(dir, 'app.js'), 'utf8'), '// <!-- no se toca -->');
});
