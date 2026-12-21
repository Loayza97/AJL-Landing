// ¿Lleva ✓ verde este campo? (formularios de /reservar/, /agenda/ y /suscribirse/, 20-dic-2026).
// Usa las mismas reglas con que el servidor acepta los datos (validar-datos.js y telefono.js): un ✓
// nunca promete algo que el servidor después rechaza por su formato. Solo marca aciertos; los errores
// se siguen diciendo al tocar el botón, como antes.
import { esNombre, esCorreo, revisarDocumento } from './validar-datos.js';
import { whatsappCompleto, telefonoCompleto } from './telefono.js';

/** @typedef {'nombre' | 'nombre-opcional' | 'documento' | 'whatsapp' | 'correo' | 'correo-opcional'} ReglaCampo */

/**
 * @param {ReglaCampo | string | undefined} regla
 * @param {string} valor   lo escrito en el campo
 * @param {string} [junto] la lista que acompaña al campo: tipo de documento o código de país
 * @returns {boolean}
 */
export function campoValido(regla, valor, junto) {
  const texto = String(valor ?? '');
  if (!texto.trim()) return false; // vacío nunca lleva ✓, tampoco lo opcional
  switch (regla) {
    case 'nombre':
    case 'nombre-opcional':
      return esNombre(texto);
    case 'documento':
      return revisarDocumento(junto ?? 'dni', texto).ok;
    case 'whatsapp':
      // Completo y, además, del largo que acepta el servidor ya con el código de país (9 a 15 dígitos).
      return whatsappCompleto(junto ?? '51', texto) && /^\+?\d{9,15}$/.test(telefonoCompleto(junto ?? '51', texto));
    case 'correo':
    case 'correo-opcional':
      return esCorreo(texto);
    default:
      return false;
  }
}
