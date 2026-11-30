-- «Por agendar»: documento y correo de quien paga una suscripción hecha a mano, para reconocer de quién es.
-- Solo agrega. Vienen en el pago de Mercado Pago (`/v1/payments/{id}`), no en la suscripción.
ALTER TABLE sus_externa_cobros ADD COLUMN pagador_documento TEXT;
ALTER TABLE sus_externa_cobros ADD COLUMN pagador_correo TEXT;
ALTER TABLE sus_externa_cobros ADD COLUMN titular_nombre TEXT;     -- a nombre de quién está la tarjeta
ALTER TABLE sus_externa_cobros ADD COLUMN titular_documento TEXT;
-- Cuándo se leyeron del pago. Vacío en los cobros anteriores: la revisión de cada 15 min los completa.
ALTER TABLE sus_externa_cobros ADD COLUMN pagador_en TEXT;
