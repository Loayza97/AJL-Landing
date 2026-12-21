// Colores y tipografía, opción D (Alejandro, 20-dic-2026): una sola fuente (src/styles/tokens.css) y la
// letra servida desde la propia web. Si alguien cambia un color o vuelve a pedir la letra a Google, que
// sea a propósito.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const raiz = new URL('../../', import.meta.url).pathname;
const leer = (ruta) => readFileSync(join(raiz, ruta), 'utf8');
const archivos = (dir) => readdirSync(join(raiz, dir), { withFileTypes: true, recursive: true })
  .filter((e) => e.isFile() && /\.(astro|css|js)$/.test(e.name))
  .map((e) => join(e.parentPath ?? e.path, e.name).replace(raiz, ''));
// El panel del equipo tiene su propia hoja y no es parte de este cambio.
const publicos = archivos('src').filter((f) => !f.includes('panel'));

test('tema: los colores de la opción D, letra por letra', () => {
  const tokens = leer('src/styles/tokens.css');
  for (const [nombre, valor] of [['--azul', '#202a4d'], ['--dorado', '#d4a843'], ['--dorado-texto', '#8a6a1f'], ['--crema', '#f8f3e6'], ['--fondo', '#fdfbf6']]) {
    assert.match(tokens, new RegExp(`${nombre}:\\s+${valor};`), `${nombre} debe ser ${valor}`);
  }
});

test('tema: Poppins 400 a 800 servida desde la propia web', () => {
  const tokens = leer('src/styles/tokens.css');
  for (const peso of [400, 500, 600, 700, 800]) {
    assert.ok(tokens.includes(`url('/fuentes/poppins-${peso}.woff2')`), `falta el @font-face del peso ${peso}`);
    assert.ok(existsSync(join(raiz, `public/fuentes/poppins-${peso}.woff2`)), `falta el archivo del peso ${peso}`);
  }
});

test('tema: ninguna página pública pide la letra a Google ni vuelve a la paleta anterior', () => {
  for (const f of publicos) {
    const texto = leer(f);
    assert.ok(!texto.includes('fonts.googleapis.com'), `${f} pide la letra a Google`);
    assert.ok(!/"Montserrat"|'Fraunces'|'Inter'/.test(texto), `${f} nombra una letra que ya no se carga`);
    // Verde y terracota de la paleta anterior. La campaña de Navidad conserva su verde propio.
    if (!f.includes('navidad') && !f.endsWith('pages/reservar/index.astro')) {
      assert.ok(!/#2F6E52|#173C2C|#D68A5C|#BE6E42/i.test(texto), `${f} trae un color de la paleta anterior`);
    }
  }
});

test('tema: /agenda/ no usa el Layout, así que carga los colores por su cuenta', () => {
  assert.ok(leer('src/pages/agenda/index.astro').includes("import '../../styles/tokens.css'"));
});
