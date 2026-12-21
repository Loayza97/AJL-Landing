// Fecha de nacimiento en una sola caja «DD / MM / AAAA» (21-dic-2026): reemplaza las tres listas de día,
// mes y año en el paso 4 de /reservar/ y en /agenda/. Aquí solo la lógica, sin DOM; la caja y su teclado
// de números viven en src/components/reserva/FechaNacimiento.astro y src/scripts/fecha-nacimiento.js.
// Pruebas: server/reservas/fecha-nacimiento.test.mjs.

// Cifras de cada parte: día, mes, año.
export const LARGOS = [2, 2, 4];

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const limpia = (s) => String(s ?? '').trim();

// AAAA-MM-DD, el mismo formato que mandaban las tres listas; vacío si falta una parte. Un día o un mes de
// una cifra se completa con 0. No revisa que la fecha exista: eso lo decide el validador (validar-datos.js),
// que rechaza un 31 de febrero igual que antes.
export function armarFecha(dia, mes, anio) {
  const [d, m, a] = [dia, mes, anio].map(limpia);
  if (!/^\d{1,2}$/.test(d) || !/^\d{1,2}$/.test(m) || !/^\d{4}$/.test(a)) return '';
  return `${a}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

export function fechaExiste(dia, mes, anio) {
  const iso = armarFecha(dia, mes, anio);
  if (!iso) return false;
  const [a, m, d] = iso.split('-').map(Number);
  const f = new Date(Date.UTC(a, m - 1, d));
  return f.getUTCFullYear() === a && f.getUTCMonth() === m - 1 && f.getUTCDate() === d;
}

// Lo que pinta la caja: 'vacia', 'incompleta', 'invalida' (completa pero no existe) o 'valida'.
export function estadoFecha(dia, mes, anio) {
  const partes = [dia, mes, anio].map(limpia);
  if (partes.every((p) => !p)) return 'vacia';
  if (!armarFecha(...partes)) return 'incompleta';
  return fechaExiste(...partes) ? 'valida' : 'invalida';
}

// «27 de marzo de 1990», para confirmar junto a la caja lo que se escribió.
export function fechaLegible(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ''));
  if (!m) return '';
  return `${Number(m[3])} de ${MESES[Number(m[2]) - 1]} de ${m[1]}`;
}

// Una tecla del teclado de números: una cifra ('0'–'9') o 'borrar'. `partes` son los tres textos y `actual`
// la parte donde se escribe (0 día, 1 mes, 2 año). Devuelve las partes nuevas y dónde queda el cursor:
// - una cifra llena la parte y, al completarla, salta a la siguiente; si ya estaba llena, va a la siguiente;
// - 'borrar' quita la última cifra y, con la parte vacía, vuelve a la anterior y borra ahí.
export function teclear(partes, actual, tecla) {
  const p = [...partes];
  let i = actual;
  if (tecla === 'borrar') {
    if (!p[i] && i > 0) i -= 1;
    p[i] = p[i].slice(0, -1);
    return { partes: p, actual: i };
  }
  if (!/^\d$/.test(tecla)) return { partes: p, actual: i };
  if (p[i].length >= LARGOS[i]) {
    if (i === LARGOS.length - 1) return { partes: p, actual: i };
    i += 1;
  }
  p[i] += tecla;
  if (p[i].length === LARGOS[i] && i < LARGOS.length - 1) i += 1;
  return { partes: p, actual: i };
}
