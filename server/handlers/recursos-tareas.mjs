// ─── Tareas de los recursos gratis · /api/recursos/tareas (25-dic-2026) ────────
// Las dispara el Worker workers/resumen-cron con el token compartido (RESUMEN_TOKEN):
//   POST { tarea: 'correos' }  cada 15 min: envía los correos que ya tocan (apagado si CORREOS_RECURSOS no lo permite).
//   POST { tarea: 'videollamadas' } cada 15 min: recordatorios de videollamada (apagado si CORREOS_VIDEOLLAMADA no lo permite).
//   POST { tarea: 'borrado' }  una vez al día: borra lo vencido (ensayo, solo cuenta, si BORRADO_RECURSOS está apagado).
// Responde las cuentas, nunca datos de personas.
import { json, readJson } from '../http.mjs';
import { mismoToken } from './reservas.mjs';
import { procesarCorreos, sitioDeCorreo } from '../recursos/correos.mjs';
import { borrarRecursos } from '../recursos/borrado.mjs';
import { procesarRecordatorios } from '../recursos/videollamada.mjs';

const bad = (status, error) => json(status, { ok: false, error });

export async function handleRecursosTareas(request, env, deps) {
  if (request.method !== 'POST') return bad(405, 'Método no permitido');
  if (!env.RESUMEN_TOKEN) return bad(503, 'Tareas sin configurar');
  if (!(await mismoToken(request.headers.get('Authorization') || '', `Bearer ${env.RESUMEN_TOKEN}`))) return bad(401, 'No autorizado');
  const d = await readJson(request);
  deps = { ...deps, sitio: deps.sitio || sitioDeCorreo(request) }; // deps.sitio: solo el demo local (server/demo/)   // en la vista previa, la tarea se llama en su propio dominio
  if (d.tarea === 'correos') return json(200, { ok: true, ...(await procesarCorreos(deps.db, env, deps)) });
  if (d.tarea === 'videollamadas') return json(200, { ok: true, ...(await procesarRecordatorios(deps.db, env, deps)) });
  if (d.tarea === 'borrado') return json(200, { ok: true, ...(await borrarRecursos(deps.db, env, deps.ahora())) });
  return bad(400, 'Tarea no reconocida');
}
