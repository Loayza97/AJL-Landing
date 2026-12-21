-- Embudo de /reservar/ por día (hora de Lima): cuántos llegan a cada paso.
--   paso1   = llegó a «elegir acompañamiento»          (una vez por pestaña)
--   paso3   = llegó al calendario                      (una vez por pestaña)
--   hora    = tocó una hora del calendario             (una vez por pestaña)
--   paso4   = llegó al formulario de datos y pago      (una vez por hora apartada)
--   enviado = el servidor aceptó los datos: sale a Mercado Pago (una vez por hora apartada)
-- paso1, paso3 y hora existen desde el 20-dic-2026; antes de esa fecha salen en 0.
-- Quien entra con un link que ya trae el plan (?plan=…&meses=…) no pasa por el paso 1.
-- Solo lee. Para correrla en producción:
--   npx wrangler d1 execute ajl-reservas --remote --file scripts/embudo-reserva.sql
SELECT date(creado_en, '-5 hours') AS dia,
  SUM(experimento = 'reservar_p1') AS paso1,
  SUM(experimento = 'reservar_p3') AS paso3,
  SUM(experimento = 'reservar_hora') AS hora,
  SUM(experimento = 'reservar_p4' AND evento = 'vista') AS paso4,
  SUM(experimento = 'reservar_p4_enviado') AS enviado
FROM ab_eventos
WHERE experimento IN ('reservar_p1', 'reservar_p3', 'reservar_hora', 'reservar_p4', 'reservar_p4_enviado')
GROUP BY dia
ORDER BY dia DESC;
