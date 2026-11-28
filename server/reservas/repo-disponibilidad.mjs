// Acceso a D1 de la disponibilidad (migración 0023). Nada se borra: las filas
// anuladas no cuentan.

const leerJson = (texto) => (texto == null ? null : JSON.parse(texto));

const filaSemana = (f) => ({ ...f, tramos: leerJson(f.tramos) });
const filaAjuste = (f) => ({ ...f, valor: leerJson(f.valor) });
const filaDia = (f) => ({
  ...f,
  tramos: leerJson(f.tramos),
  consultorio: leerJson(f.consultorio),
  cerrado: Boolean(f.cerrado),
  almuerzo_abierto: Boolean(f.almuerzo_abierto),
  sin_tope: Boolean(f.sin_tope),
  google_pendiente: Boolean(f.google_pendiente),
});

// Las filas activas que resolverDia necesita para las fechas de `desde` a
// `hasta` (AAAA-MM-DD, las dos incluidas): la semana tipo y los ajustes enteros
// y los cambios de un día del rango.
export async function cargarConfig(db, { desde, hasta }) {
  const [semana, ajustes, dias] = await Promise.all([
    db.prepare('SELECT * FROM disp_semana WHERE anulado_en IS NULL').all(),
    db.prepare('SELECT * FROM disp_ajustes WHERE anulado_en IS NULL').all(),
    db.prepare('SELECT * FROM disp_dia WHERE anulado_en IS NULL AND fecha BETWEEN ?1 AND ?2')
      .bind(desde, hasta).all(),
  ]);
  // Sin ajustes la siembra no está: mejor fallar que vender con una base vacía.
  if (!ajustes.results.length) throw new Error('configuración de disponibilidad vacía');
  return {
    semana: semana.results.map(filaSemana),
    ajustes: ajustes.results.map(filaAjuste),
    dias: dias.results.map(filaDia),
  };
}
