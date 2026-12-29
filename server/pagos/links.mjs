// Links de pago del panel que se cobran con Culqi: el código (`k` en la dirección) dice la pasarela. Se pueden
// usar varias veces y no vencen, como los demás links de reserva. No se atan al plan: si la persona cambia de
// plan en la página, el precio lo pone igual el servidor.
import { randomToken, sha256Hex } from '../tokens.mjs';

export async function crearLinkPago(db, { producto, duracion, por, ahora }) {
  const codigo = randomToken(16);
  await db.prepare('INSERT INTO links_pago (hash, pasarela, producto, duracion_meses, creado_por, creado_en) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(await sha256Hex(codigo), 'culqi', producto, duracion, por, ahora.toISOString()).run();
  return codigo;
}

export async function leerLinkPago(db, codigo) {
  if (typeof codigo !== 'string' || !/^[\w-]{10,64}$/.test(codigo)) return null;
  return db.prepare('SELECT * FROM links_pago WHERE hash = ?1').bind(await sha256Hex(codigo)).first();
}
