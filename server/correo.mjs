// Envío de correos por Resend, compartido por todas las funciones. Nunca lanza:
// un correo que falla no debe tumbar un reclamo guardado ni un pago confirmado.
const RESEND_URL = 'https://api.resend.com/emails';

// Límite de Resend: 10 pedidos por segundo por equipo, en ventanas de 1 s y sin ráfaga (docs, 26-dic-2026).
// Un 429 por ritmo no envió nada: se espera lo que dice retry-after (máx. 2 s) y se reintenta hasta 2 veces con la
// misma clave de idempotencia. Un 429 por cupo diario o mensual no se reintenta: no se libera en segundos.
export const REINTENTOS_429 = 2;
const ESPERA_MAX_MS = 2000;
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

export function crearSendEmail(env, fetchImpl = fetch, esperar = dormir) {
  // headers: cabeceras del correo (p. ej. List-Unsubscribe). idempotencyKey: Resend descarta un
  // segundo envío con la misma clave durante 24 h (correos de los recursos gratis, 25-dic-2026).
  // replyTo: dirección para las respuestas (Resend: reply_to).
  // detalle: true → devuelve { ok, status, tipo } en vez de true/false (la serie diaria lo usa para frenar).
  return async function sendEmail({ from, to, subject, html, headers, idempotencyKey, replyTo, detalle = false }) {
    const fin = (ok, status = 0, tipo = '') => (detalle ? { ok, status, tipo } : ok);
    for (let intento = 0; ; intento++) {
      try {
        const r = await fetchImpl(RESEND_URL, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json',
            ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
          },
          body: JSON.stringify({ from, to, subject, html, ...(headers ? { headers } : {}), ...(replyTo ? { reply_to: replyTo } : {}) }),
        });
        if (r.ok) return fin(true, r.status);
        const texto = await r.text().catch(() => '');
        const tipo = /quota_exceeded/.test(texto) ? 'cupo' : r.status === 429 ? 'ritmo' : '';
        if (tipo === 'ritmo' && intento < REINTENTOS_429) {
          const s = Number(r.headers?.get?.('retry-after'));
          await esperar(Math.min(ESPERA_MAX_MS, Number.isFinite(s) && s > 0 ? s * 1000 : 1000));
          continue;
        }
        console.error('Resend error', r.status, texto);
        return fin(false, r.status, tipo);
      } catch (e) {
        console.error('Resend sin respuesta', e);
        return fin(false, 0, 'red');
      }
    }
  };
}
