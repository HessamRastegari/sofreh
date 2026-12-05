-- Existing demo databases get a cashier account per restaurant, with the same
-- demo password as that restaurant's owner. Fresh databases get it from the seed.
INSERT INTO users (tenant_id, email, password_hash, full_name, role)
SELECT u.tenant_id, 'cashier@' || split_part(u.email, '@', 2), u.password_hash,
       CASE split_part(u.email, '@', 2) WHEN 'zarrin.example' THEN 'پریسا رحیمی' ELSE 'امید فرهادی' END,
       'cashier'
  FROM users u
 WHERE u.role = 'owner' AND u.email LIKE 'owner@%.example'
ON CONFLICT (email) DO NOTHING;
