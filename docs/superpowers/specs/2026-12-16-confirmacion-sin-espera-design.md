# Confirmación sin espera en el pago mensual y pantalla de un solo botón

Aprobado por Alejandro el 16-dic-2026, con el texto del botón «Termina tu registro aquí».

## Por qué

Quien paga mensual vuelve de Mercado Pago a `/reservar/listo/` y la página espera el primer cobro
de la suscripción, preguntando cada 3 s durante 2 min. Si el cobro no llega en ese tiempo, ve
«Recibimos tu autorización…» y nunca llega a la pantalla de confirmación: no ve su hora, ni su Meet,
ni el botón de WhatsApp. Alejandro lo vio pasar en las suscripciones.

En el pago completo esto no pasa: la primera consulta (`payment_id`) le pregunta a Mercado Pago y
confirma en segundos.

Datos medidos en D1 de producción, pagos desde el 01-oct-2026:
- Mensual: 24 de 24 primeros cobros aprobados.
- Completo: 15 aprobados de 21; 4 rechazados y 2 cancelados.

## Qué cambia

1. **Mensual: la reserva se confirma cuando la suscripción (preapproval) queda `authorized`**, sin
   esperar el primer cobro. Eso incluye pasar a `confirmada`, crear el evento en Google Calendar con
   su Meet y mandar los correos: todo lo que hoy ocurre con el primer cobro. Si la hora se ocupó
   mientras pagaba, aplica el `pagada_sin_hora` de siempre.
   - Vale venga de donde venga: del regreso a `/reservar/listo/` con `preapproval_id` o `sync=1`, o
     del webhook `subscription_preapproval`.
   - Tiene que ser idempotente: cuando después llega el primer cobro, se registra el pago y nada más.
     No se crea un segundo evento ni sale otro correo.
2. **Si el primer cobro de una reserva confirmada así sale rechazado o no llega, se avisa al equipo**,
   por el canal de avisos al equipo que ya use la web. La reserva no se cancela sola: la decide el
   equipo por WhatsApp.
   - Cuánto esperar antes de dar el cobro por «no llegó» lo propone quien construya, con su porqué.
3. **La pantalla de confirmación**, la misma para el pago completo, el mensual y Parejas:
   - Se queda lo que ya tiene: fecha y hora, modalidad y nutricionista, link de Meet o dirección,
     requisitos de la modalidad, plan y monto, y la nota de recibos del mensual.
   - Un solo botón: el de WhatsApp, con el texto **«Termina tu registro aquí»** y el mensaje ya
     escrito.
   - Se quitan «Agregar a Google Calendar» y «Otro calendario (Apple, Outlook)». La invitación igual
     llega por correo. El endpoint `/api/reservas/ics` se queda, porque lo pueden usar otros sitios.
   - Las notas de debajo del botón se reescriben para que no prometan lo que ya no hay. «Te enviamos
     la invitación y la confirmación a tu correo» sigue siendo cierto.
4. **La espera de 2 min se queda solo como respaldo**: cuando Mercado Pago todavía no marca
   `authorized` al volver, o en un pago completo `pending` o `in_process`.

## Qué no cambia

- El flujo del pago completo: confirmar, la pantalla de rechazo y la de «No completaste el pago».
- Precios, planes, retención de la hora y penalidades.

## Alternativas descartadas

- **Solo cambiar la página** (mandar a «listo» sin confirmar la reserva): no habría Meet ni evento
  hasta el primer cobro, y Alejandro pidió el link de Meet en esa pantalla.
- **Confirmar también el pago completo sin esperar**: ya es instantáneo y mostraría «listo» a los
  rechazados (6 de 21 no aprobados).

## Riesgo aceptado

Puede quedar una cita confirmada cuyo primer cobro falle (0 de 24 hasta hoy). Lo cubre el aviso al
equipo del punto 2.

## Lo deja a criterio de quien construye

Dónde va la confirmación en el código, el texto exacto del mensaje de WhatsApp y de las notas, el
plazo del punto 2 y las pruebas. Cada decisión, anotada en el PR.
