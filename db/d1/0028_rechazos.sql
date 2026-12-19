-- Panel del equipo (2026-12-13): pagos rechazados. Los rechazos se leen de Mercado Pago al abrir el panel;
-- aquí solo se guarda lo que marca el equipo en cada caso (una persona o una suscripción).
CREATE TABLE rechazos_marcas (
  clave          TEXT PRIMARY KEY,   -- 'c:<correo>', 's:<suscripción>', 'r:<reserva>', 'x:<preapproval>' o 'p:<pago>'
  contactado_en  TEXT,
  contactado_por TEXT,
  resuelto_en    TEXT,
  resuelto_por   TEXT,
  actualizado_en TEXT NOT NULL
);
