-- Cobro mensual con Culqi (spec 2026-12-29-culqi-design, entrega 2). Solo agrega: las suscripciones de antes son de Mercado Pago.
-- Hay que correrla ANTES de publicar la web que la usa. Los ids de Culqi (pln_, sxn_, chr_) van en las columnas mp_*.
ALTER TABLE suscripciones ADD COLUMN pasarela TEXT NOT NULL DEFAULT 'mercadopago'; -- 'mercadopago' o 'culqi'; se fija al crearla
