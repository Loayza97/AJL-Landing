-- ID de contacto de ManyChat que llega en el enlace de /plan-2-dias/ (25-dic-2026).
-- Solo se guarda y se muestra en el Panel de leads. Un enlace reenviado lleva el ID de otra persona:
-- nunca se usa para buscar ni mostrar datos de nadie.
ALTER TABLE personas ADD COLUMN manychat_id TEXT;
ALTER TABLE rastreo_eventos ADD COLUMN manychat_id TEXT;
