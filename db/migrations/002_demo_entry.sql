-- Public demo entry points: the first table of each restaurant, so reviewers
-- can open the guest experience without scanning a physical QR code.
-- Only exposed over HTTP when the server runs with DEMO_MODE=true.
CREATE FUNCTION demo_tables()
RETURNS TABLE (slug text, name_fa text, name_en text, table_label text, qr_token text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET row_security = off AS
$$ SELECT DISTINCT ON (t.id) t.slug, t.name_fa, t.name_en, d.label, d.qr_token
     FROM tenants t JOIN dining_tables d ON d.tenant_id = t.id AND d.active
    ORDER BY t.id, d.label = '1' DESC, d.label $$;
