-- Culqi como segunda pasarela (spec 2026-12-29-culqi-design). Solo agrega: todo lo anterior queda en Mercado Pago.
-- Hay que correrla ANTES de publicar la web que la usa: sin las columnas, no se puede apartar ninguna hora.
ALTER TABLE reservas ADD COLUMN pasarela TEXT NOT NULL DEFAULT 'mercadopago'; -- 'mercadopago' o 'culqi'; se fija al apartar
ALTER TABLE reservas ADD COLUMN cobro_en TEXT; -- hay un cobro de Culqi en curso o sin respuesta desde esa hora: no se cobra otra vez
ALTER TABLE reservas ADD COLUMN cobro_avisado_en TEXT; -- cuándo se le avisó al equipo que ese cobro sigue sin respuesta (un solo correo)
-- Links del panel que se pagan con Culqi (/reservar/?…&k=<código>). Solo se guarda el hash del código.
CREATE TABLE links_pago (
  hash           TEXT PRIMARY KEY,
  pasarela       TEXT NOT NULL,
  producto       TEXT NOT NULL,
  duracion_meses INTEGER NOT NULL,
  creado_por     TEXT NOT NULL,
  creado_en      TEXT NOT NULL
);
