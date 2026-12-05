-- Waiter-entered orders, order editing and the cashier role.
ALTER TYPE staff_role ADD VALUE IF NOT EXISTS 'cashier';

-- Who entered the order: a guest by QR code, or a staff member at the table.
ALTER TABLE orders ADD COLUMN source text NOT NULL DEFAULT 'qr' CHECK (source IN ('qr', 'staff'));
ALTER TABLE orders ADD COLUMN created_by uuid REFERENCES users(id);
-- Staff orders have no guest device, so no device secret.
ALTER TABLE orders ALTER COLUMN guest_token_hash DROP NOT NULL;
ALTER TABLE orders ADD CONSTRAINT orders_source_owner CHECK (
  (source = 'qr' AND guest_token_hash IS NOT NULL) OR (source = 'staff' AND created_by IS NOT NULL)
);
