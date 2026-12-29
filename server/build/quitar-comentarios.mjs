// ─── Quitar los comentarios HTML de lo que se publica (28-dic-2026) ─────────
// Astro copia al HTML los comentarios <!-- … --> de las plantillas. Cualquiera
// podía leerlos con «ver código fuente».
// Este paso corre al final del build (astro.config.mjs, astro:build:done) y los quita de cada .html de dist.
// No toca lo que va dentro de <script>, <style>, <textarea> ni los valores de los atributos, y deja los
// comentarios condicionales (<!--[if …]>). Las notas para el equipo van en comentarios de Astro ({/* */}),
// que no se publican, o fuera del repositorio.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CRUDO = ['script', 'style', 'textarea'];

export function quitarComentarios(html) {
  let out = '';
  let i = 0;
  const n = html.length;
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt === -1) { out += html.slice(i); break; }
    out += html.slice(i, lt);
    if (html.startsWith('<!--', lt)) {
      const fin = html.indexOf('-->', lt + 4);
      const cierre = fin === -1 ? n : fin + 3;
      const cuerpo = html.slice(lt + 4, fin === -1 ? n : fin);
      if (/^\[if\b|^<!\[endif\]$|^\[endif\]$/i.test(cuerpo.trim())) out += html.slice(lt, cierre);
      i = cierre;
      continue;
    }
    // Una etiqueta: se copia entera, respetando las comillas de sus atributos.
    const m = /^<\/?([a-zA-Z][\w:-]*)/.exec(html.slice(lt, lt + 40));
    if (!m) { out += '<'; i = lt + 1; continue; }
    let j = lt + 1;
    let comilla = null;
    while (j < n) {
      const c = html[j];
      if (comilla) { if (c === comilla) comilla = null; } else if (c === '"' || c === "'") comilla = c; else if (c === '>') break;
      j++;
    }
    out += html.slice(lt, j + 1);
    i = j + 1;
    const nombre = m[1].toLowerCase();
    if (!html.startsWith('</', lt) && CRUDO.includes(nombre) && html[j - 1] !== '/') {
      const re = new RegExp(`</${nombre}\\s*>`, 'i');
      const resto = html.slice(i);
      const k = resto.search(re);
      const hasta = k === -1 ? n : i + k;
      out += html.slice(i, hasta);
      i = hasta;
    }
  }
  return out;
}

async function htmlDe(dir) {
  const lista = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const ruta = join(dir, e.name);
    if (e.isDirectory()) lista.push(...(await htmlDe(ruta)));
    else if (e.name.endsWith('.html')) lista.push(ruta);
  }
  return lista;
}

// Recorre dist y reescribe solo los archivos que cambian. Devuelve cuántos archivos y comentarios.
export async function quitarComentariosDe(dir) {
  let archivos = 0;
  for (const ruta of await htmlDe(dir)) {
    const antes = await readFile(ruta, 'utf8');
    const despues = quitarComentarios(antes);
    if (despues !== antes) { await writeFile(ruta, despues); archivos++; }
  }
  return { archivos };
}

export const integracionSinComentarios = () => ({
  name: 'ajl-sin-comentarios',
  hooks: {
    'astro:build:done': async ({ dir, logger }) => {
      const { archivos } = await quitarComentariosDe(dir instanceof URL ? fileURLToPath(dir) : String(dir));
      logger.info(`comentarios HTML quitados en ${archivos} archivos`);
    },
  },
});
