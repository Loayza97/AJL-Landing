// El WhatsApp de los formularios: número completo con su código, y al revés, el país de un número. La lista de
// países vive en paises.js. `pais` es la opción elegida (ISO: 'PE'); también vale el código solo ('51') o vacío.
import { PAISES, codigoDePais } from './paises.js';

// Número completo con +código. Un número que ya trae + (o sin código elegido) se deja como lo escribió la persona.
export function telefonoCompleto(pais, escrito) {
  const codigo = codigoDePais(pais);
  const numero = String(escrito || '').replace(/[^\d+]/g, '');
  if (!codigo || numero.startsWith('+')) return numero;
  return `+${codigo}${numero.replace(/^0+/, '')}`;
}

// ¿El WhatsApp ya está escrito entero? Solo sirve para contar (medición del paso 4 de /reservar/):
// en Perú, los 9 dígitos; con otro código, lo mismo que acepta el formulario (validar-datos.js).
export function whatsappCompleto(pais, escrito) {
  const codigo = codigoDePais(pais);
  const texto = String(escrito || '').trim();
  if (codigo === '51' && !texto.startsWith('+')) return texto.replace(/\D/g, '').replace(/^0+/, '').length >= 9;
  return /^\+?\d{9,15}$/.test(telefonoCompleto(codigo, texto));
}

export function placeholderTelefono(pais) {
  const codigo = codigoDePais(pais);
  if (codigo === '51') return '9__ ___ ___';
  return codigo ? 'Tu número' : '+código y número';
}

// País según el código del número (+51… es Perú), para la columna PAÍS de la base
// maestra. Los códigos compartidos llevan un solo nombre: +1 queda como EE.UU., igual que siempre, y +7 y
// +39 como Rusia e Italia. Sin + o con un código que no está en la lista: vacío.
const NOMBRE_COMPARTIDO = { 1: 'EE.UU.', 7: 'Rusia', 39: 'Italia' };
const POR_CODIGO = [...new Map(PAISES.map(([, nombre, codigo]) => [codigo, NOMBRE_COMPARTIDO[codigo] ?? nombre]))]
  .sort((a, b) => b[0].length - a[0].length);
export function paisDeTelefono(numero) {
  const n = String(numero || '').replace(/[^\d+]/g, '');
  if (!n.startsWith('+')) return '';
  return POR_CODIGO.find(([c]) => n.startsWith(`+${c}`))?.[1] ?? '';
}

// Número para pegar en la base maestra: los de Perú van sin el +51 (962730636),
// como el resto de la base (Romi, 2026-10-16). Los de otros países, con el código y
// un espacio («+593 991234567»): sin el espacio Sheets lo toma como número y borra el +.
// Con un código que no está en la lista se deja como vino.
export function numeroParaPegar(numero) {
  const n = String(numero || '').replace(/[^\d+]/g, '');
  const codigo = n.startsWith('+') ? POR_CODIGO.find(([c]) => n.startsWith(`+${c}`))?.[0] : null;
  if (codigo === '51') return n.slice(3);
  return codigo ? `+${codigo} ${n.slice(codigo.length + 1)}` : String(numero || '');
}
