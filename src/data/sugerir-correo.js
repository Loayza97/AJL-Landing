// ─── «¿Quisiste decir gmail.com?» (25-dic-2026) ─────────────────────────────
// Sugiere el dominio correcto ante errores comunes. Nunca bloquea: es una ayuda que se toca o se ignora.
export const DOMINIOS = [
  'gmail.com', 'hotmail.com', 'outlook.com', 'yahoo.com', 'icloud.com', 'live.com',
  'hotmail.es', 'outlook.es', 'yahoo.es', 'msn.com', 'me.com', 'pucp.edu.pe', 'upc.edu.pe',
];
// Terminaciones mal escritas que se corrigen aunque el resto del dominio sea raro.
const FINALES = [[/\.con$/, '.com'], [/\.cmo$/, '.com'], [/\.cm$/, '.com'], [/\.om$/, '.com'], [/\.comm$/, '.com'], [/\.coom$/, '.com']];

function distancia(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      // Dos letras cambiadas de lugar cuentan como un solo error (gmial → gmail).
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

// Devuelve el correo corregido, o null si se ve bien o no hay una sugerencia clara.
export function sugerirCorreo(texto) {
  const email = String(texto || '').trim().toLowerCase();
  const at = email.lastIndexOf('@');
  if (at < 1 || at === email.length - 1) return null;
  const usuario = email.slice(0, at);
  let dominio = email.slice(at + 1);
  if (DOMINIOS.includes(dominio)) return null;
  for (const [re, fin] of FINALES) dominio = dominio.replace(re, fin);
  if (!dominio.includes('.')) dominio = `${dominio}.com`; // «ana@gmail» → gmail.com
  if (DOMINIOS.includes(dominio)) return `${usuario}@${dominio}`;
  let mejor = null;
  let menor = Infinity;
  for (const d of DOMINIOS) {
    const n = distancia(dominio, d);
    if (n < menor) { menor = n; mejor = d; }
  }
  // Hasta 2 errores, y nunca en dominios cortos que podrían ser otros de verdad.
  if (mejor && menor > 0 && menor <= 2 && dominio.length >= 6) return `${usuario}@${mejor}`;
  if (dominio !== email.slice(at + 1)) return `${usuario}@${dominio}`; // solo se arregló la terminación
  return null;
}
