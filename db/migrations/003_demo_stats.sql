-- Extend the public demo entry with each restaurant's active model accuracy,
-- so the landing page can show real (not hard-coded) numbers.
DROP FUNCTION demo_tables();
CREATE FUNCTION demo_tables()
RETURNS TABLE (slug text, name_fa text, name_en text, table_label text, qr_token text, mae_model float8, mae_baseline float8)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET row_security = off AS
$$ SELECT DISTINCT ON (t.id) t.slug, t.name_fa, t.name_en, d.label, d.qr_token, m.mae_model::float8, m.mae_baseline::float8
     FROM tenants t
     JOIN dining_tables d ON d.tenant_id = t.id AND d.active
     LEFT JOIN eta_models m ON m.tenant_id = t.id AND m.active
    ORDER BY t.id, d.label = '1' DESC, d.label $$;
REVOKE EXECUTE ON FUNCTION demo_tables() FROM PUBLIC;
