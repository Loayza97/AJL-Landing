// Datos inventados para las pruebas de las tablas del funnel: pasadas del plan de 2 días sin pasar por la página.
// Los correos son de example.com y los WhatsApp llevan un código de país que no existe.
import { randomToken, sha256Hex } from '../tokens.mjs';
import { RECURSO_ID, VERSION_FORMULA } from '../../src/data/plan-dos-dias.js';
import { VERSION_MENU } from '../../src/data/menus-dos-dias.js';
import { escribirContacto } from './leads.mjs';
import { abrirSerie, quitarSerieRepetida, pasarSerie } from './correos.mjs';

export const WA_ROSA = '+00 000 000 001';
export const WA_LUIS = '+00 000 000 002';
export const PLAN = RECURSO_ID;
const mas = (iso, min) => new Date(Date.parse(iso) + min * 60000).toISOString();

export async function crearCaptura(db, { recurso = PLAN, nombre = 'Rosa', prueba = 0, iso }) {
  const r = await db.prepare(
    `INSERT INTO capturas (recurso_id, clave, enlace_gestion, estado, paso, nombre, prueba, creado_en, actualizado_en)
     VALUES (?1, ?2, ?3, 'parcial', 'email', ?4, ?5, ?6, ?6) RETURNING id`,
  ).bind(recurso, await sha256Hex(randomToken(24)), randomToken(18), nombre, prueba, iso).first();
  return r.id;
}

// La persona termina la calculadora. Menor de edad: sin plan. Devuelve el enlace del plan.
export async function terminar(db, captura, { menor = 0, iso }) {
  await db.prepare("UPDATE capturas SET menor = ?2, estado = 'completa', actualizado_en = ?3 WHERE id = ?1").bind(captura, menor, iso).run();
  if (menor) return null;
  const enlace = randomToken(18);
  await db.prepare(
    `INSERT INTO recurso_plan_dos_dias (captura_id, enlace, sexo, peso, talla, actividad, edad, peso_ajustado, kcal, nivel, creado_en, version_formula, version_menu)
     VALUES (?1, ?2, 'mujer', 70, 160, 'camino', 34, 67, 1580, 1600, ?3, ?4, ?5)`,
  ).bind(captura, enlace, iso, VERSION_FORMULA, VERSION_MENU).run();
  await pasarSerie(db, captura);
  await abrirSerie(db, captura, iso);
  return enlace;
}

// Una pasada con los pasos de la página, sin enviar correos: correo (abre la serie), WhatsApp (un minuto después) y calculadora (otro minuto).
export async function pedido(db, { nombre, correo, whatsapp, iso, menor = 0, termina = true, prueba = 0 }) {
  const captura = await crearCaptura(db, { nombre, prueba, iso });
  let lead = null;
  if (correo) {
    lead = await escribirContacto(db, captura, 'correo', correo, iso);
    await abrirSerie(db, captura, iso);
  }
  if (whatsapp) {
    lead = await escribirContacto(db, captura, 'whatsapp', whatsapp, mas(iso, 1));
    await quitarSerieRepetida(db, captura, mas(iso, 1));
  }
  const enlace = termina ? await terminar(db, captura, { menor, iso: mas(iso, 2) }) : null;
  return { captura, lead, enlace };
}
