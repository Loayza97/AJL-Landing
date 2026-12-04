-- Plan Parejas (compra web): dos personas por compra. Solo agrega.
-- Las dos reservas de una pareja guardan la mitad del monto cada una; los pagos y la suscripción apuntan a la reserva 1.
ALTER TABLE reservas ADD COLUMN pareja_id TEXT;        -- id de la reserva 1, en las dos filas
ALTER TABLE reservas ADD COLUMN pareja_orden INTEGER;  -- 1 o 2
CREATE INDEX reservas_pareja ON reservas (pareja_id) WHERE pareja_id IS NOT NULL;
ALTER TABLE suscripciones ADD COLUMN personas INTEGER NOT NULL DEFAULT 1;
ALTER TABLE suscripciones ADD COLUMN pareja_de TEXT REFERENCES suscripciones(id); -- fila hija: la persona que salió
ALTER TABLE suscripciones ADD COLUMN traspaso_estado TEXT CHECK (traspaso_estado IN ('pendiente', 'hecho', 'vencido'));
ALTER TABLE suscripciones ADD COLUMN traspaso_limite TEXT;
ALTER TABLE links_agenda ADD COLUMN pareja_grupo TEXT;
ALTER TABLE links_agenda ADD COLUMN cliente_id TEXT REFERENCES clientes(id);
