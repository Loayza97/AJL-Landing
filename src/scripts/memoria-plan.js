// ─── /plan-2-dias/ · memoria del propio celular (28-dic-2026) ──────────────
// Lo que la persona escribió aquí se recuerda 30 días desde la última vez, en este navegador. El servidor no devuelve
// nada de esto. «No soy yo» lo borra. Las casillas de aceptación no se recuerdan: se marcan cada vez.
export const MEMORIA = 'ajl_plan2_memoria';
export const DIAS_MEMORIA = 30;

export function leerMemoria(almacen, ahora = Date.now()) {
  try {
    const m = JSON.parse(almacen.getItem(MEMORIA) || 'null');
    if (!m) return null;
    if (!(m.hasta > ahora)) { almacen.removeItem(MEMORIA); return null; }
    return m;
  } catch { return null; }
}

export function recordar(almacen, datos, ahora = Date.now()) {
  try {
    almacen.setItem(MEMORIA, JSON.stringify({ ...leerMemoria(almacen, ahora), ...datos, hasta: ahora + DIAS_MEMORIA * 86400000 }));
  } catch { /* sin almacenamiento: no se recuerda */ }
}

// Con el enlace personal del correo (?datos=…), la pestaña muestra datos que no se escribieron aquí, y este navegador puede
// ser de otra persona. Mientras la pestaña siga con ese pedido (`porEnlace`), no se lee ni se escribe la memoria: ni sus
// medidas quedan guardadas aquí, ni se mezclan con las del dueño del celular.
export const memoriaDeLaPestana = (almacen, { porEnlace = false } = {}, ahora = Date.now()) => ({
  leer: () => (porEnlace ? null : leerMemoria(almacen, ahora)),
  recordar: (datos) => { if (!porEnlace) recordar(almacen, datos, ahora); },
  olvidar: () => { if (!porEnlace) olvidar(almacen); },
});

export function olvidar(almacen) {
  try { almacen.removeItem(MEMORIA); almacen.removeItem('ajl-pidio-2dias'); } catch { /* nada que borrar */ }
}
