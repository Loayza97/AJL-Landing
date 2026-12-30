// ─── ID de contacto de ManyChat cifrado para viajar en la dirección (29-dic-2026) ─────
// Quien abre el enlace en el navegador de Instagram y pasa a otro se lleva solo la dirección visible: ahí tiene que
// seguir el contacto. La analítica lee esa dirección, así que no va el número sino `k`: cifrado con un secreto del
// servidor (AES-GCM, distinto en cada clic) y con caducidad, para que una dirección compartida deje de atribuirlo.
import { manychatValido } from '../../src/data/origen.js';

export const HORAS_MARCA = 24;
const texto = new TextEncoder();

const llave = async (secreto) => crypto.subtle.importKey('raw',
  await crypto.subtle.digest('SHA-256', texto.encode(`manychat-enlace|${secreto}`)), 'AES-GCM', false, ['encrypt', 'decrypt']);

export async function cerrarMc(mc, secreto, ahora = Date.now()) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cifrado = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await llave(secreto), texto.encode(`${mc}.${ahora + HORAS_MARCA * 3600000}`));
  return Buffer.from([...iv, ...new Uint8Array(cifrado)]).toString('base64url');
}

// El ID, o null si la marca no es nuestra, está cortada o ya caducó.
export async function abrirMc(marca, secreto, ahora = Date.now()) {
  if (!secreto || typeof marca !== 'string' || !/^[A-Za-z0-9_-]{40,120}$/.test(marca)) return null;
  try {
    const b = Buffer.from(marca, 'base64url');
    const claro = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, await llave(secreto), b.subarray(12));
    const [mc, vence] = new TextDecoder().decode(claro).split('.');
    return Number(vence) > ahora ? manychatValido(mc) : null;
  } catch { return null; }
}
