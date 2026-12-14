-- Panel del equipo (2026-12-13): «Pagos rechazados» igual que «Por agendar». Un caso sale como nuevo (resaltado)
-- hasta que alguien toca «Visto», «Marcar contactado» o «Marcar resuelto»; un rechazo posterior lo vuelve a resaltar.
ALTER TABLE rechazos_marcas ADD COLUMN visto_en TEXT;
ALTER TABLE rechazos_marcas ADD COLUMN visto_por TEXT;
