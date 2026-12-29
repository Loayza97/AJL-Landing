// ─── Horarios de ejemplo para /reservar/ en el demo local (28-dic-2026) ───
// En el demo la agenda de la clínica (Google Calendar) no está conectada y /api/reservas/horas respondía «No pudimos cargar
// los horarios». Para poder revisar F21–F23 y F84,
// en el demo (y SOLO en el demo: esDemo) la agenda se reemplaza por una de ejemplo y los nombres llevan «(ejemplo)». El cálculo
// de horas libres es el real (handleHoras), con la base local del demo. Producción y vista previa no pasan por aquí.
import { nutricionistas } from '../../src/data/nutricionistas.js';
import { normalizarEvento } from '../reservas/google.mjs';

// Algunos bloques ya tomados cada día, para que no salga todo libre: 10:00–11:00 y 16:00–17:00 de Lima (15:00 y 21:00 UTC).
function eventosDeEjemplo(desdeUtc, hastaUtc) {
  const ev = [];
  for (let t = Date.parse(desdeUtc); t < Date.parse(hastaUtc); t += 86400000) {
    const dia = new Date(t).toISOString().slice(0, 10);
    for (const [h, fin] of [['15:00', '16:00'], ['21:00', '22:00']]) {
      ev.push({ id: `demo-${dia}-${h}`, start: { dateTime: `${dia}T${h}:00Z` }, end: { dateTime: `${dia}T${fin}:00Z` }, summary: 'Ocupado (ejemplo)' });
    }
  }
  return ev;
}

export function depsHorasDemo(deps) {
  return {
    ...deps,
    google: { ...deps.google, listarEventos: async (desde, hasta) => eventosDeEjemplo(desde, hasta).map(normalizarEvento) },
    nutricionistas: nutricionistas.map((n) => ({ ...n, nombre: `${n.nombre} (ejemplo)` })),
  };
}
