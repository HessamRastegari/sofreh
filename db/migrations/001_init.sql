-- Sofreh initial schema.
-- Tenant isolation is enforced by PostgreSQL Row-Level Security (RLS):
-- every tenant-owned table carries tenant_id, RLS is FORCED, and the
-- application connects as a non-owner role whose visibility is limited to
-- the tenant bound to the current transaction via set_config('app.tenant_id').

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE staff_role AS ENUM ('owner', 'manager', 'waiter', 'kitchen');
CREATE TYPE order_status AS ENUM ('placed', 'accepted', 'preparing', 'ready', 'served', 'paid', 'cancelled');
CREATE TYPE payment_method AS ENUM ('cash', 'card');
CREATE TYPE service_kind AS ENUM ('waiter', 'bill');

CREATE TABLE tenants (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug        text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]{3,40}$'),
  name_fa     text NOT NULL,
  name_en     text NOT NULL,
  tagline_fa  text NOT NULL DEFAULT '',
  tagline_en  text NOT NULL DEFAULT '',
  city_fa     text NOT NULL DEFAULT '',
  city_en     text NOT NULL DEFAULT '',
  timezone    text NOT NULL DEFAULT 'Asia/Tehran',
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email          text NOT NULL CHECK (email = lower(email) AND position('@' IN email) > 1),
  password_hash  text NOT NULL,
  full_name      text NOT NULL,
  role           staff_role NOT NULL,
  active         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_uq ON users (email);
CREATE INDEX users_tenant_idx ON users (tenant_id);

CREATE TABLE sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash  text NOT NULL UNIQUE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions (user_id);

CREATE TABLE dining_tables (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  label      text NOT NULL,
  seats      int  NOT NULL DEFAULT 4 CHECK (seats BETWEEN 1 AND 40),
  qr_token   text NOT NULL UNIQUE CHECK (length(qr_token) >= 16),
  active     boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, label),
  UNIQUE (tenant_id, id)
);

CREATE TABLE menu_categories (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name_fa    text NOT NULL,
  name_en    text NOT NULL,
  sort       int  NOT NULL DEFAULT 0,
  UNIQUE (tenant_id, id)
);

CREATE TABLE menu_items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  category_id   uuid NOT NULL,
  name_fa       text NOT NULL,
  name_en       text NOT NULL,
  desc_fa       text NOT NULL DEFAULT '',
  desc_en       text NOT NULL DEFAULT '',
  price         bigint NOT NULL CHECK (price > 0),          -- toman
  prep_minutes  int    NOT NULL CHECK (prep_minutes BETWEEN 1 AND 180),
  image         text,
  available     boolean NOT NULL DEFAULT true,
  featured      boolean NOT NULL DEFAULT false,
  sort          int  NOT NULL DEFAULT 0,
  version       int  NOT NULL DEFAULT 1,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  -- composite FK: an item can only belong to a category of the SAME tenant
  FOREIGN KEY (tenant_id, category_id) REFERENCES menu_categories (tenant_id, id) ON DELETE RESTRICT,
  UNIQUE (tenant_id, id)
);
CREATE INDEX menu_items_tenant_cat_idx ON menu_items (tenant_id, category_id, sort);

-- Per-tenant daily order number counter (row-locked increment; no gaps under concurrency).
CREATE TABLE order_counters (
  tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  day        date NOT NULL,
  last_no    int  NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, day)
);

CREATE TABLE orders (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  table_id         uuid NOT NULL,
  order_no         int  NOT NULL,
  business_day     date NOT NULL,
  status           order_status NOT NULL DEFAULT 'placed',
  version          int  NOT NULL DEFAULT 1,
  guest_note       text NOT NULL DEFAULT '' CHECK (length(guest_note) <= 300),
  total            bigint NOT NULL CHECK (total >= 0),
  idempotency_key  text NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 80),
  guest_token_hash text NOT NULL,   -- sha256 of a device secret; lets only the ordering device track/cancel
  payment_method   payment_method,
  cancel_reason    text CHECK (cancel_reason IS NULL OR length(cancel_reason) <= 200),
  eta_minutes      numeric(6,1),
  eta_low          numeric(6,1),
  eta_high         numeric(6,1),
  eta_source       text CHECK (eta_source IN ('model', 'baseline')),
  eta_features     jsonb,
  placed_at        timestamptz NOT NULL DEFAULT now(),
  accepted_at      timestamptz,
  preparing_at     timestamptz,
  ready_at         timestamptz,
  served_at        timestamptz,
  paid_at          timestamptz,
  cancelled_at     timestamptz,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, table_id) REFERENCES dining_tables (tenant_id, id),
  UNIQUE (tenant_id, business_day, order_no),
  UNIQUE (tenant_id, idempotency_key),
  UNIQUE (tenant_id, id),
  CHECK (status <> 'paid' OR payment_method IS NOT NULL),
  CHECK (status <> 'cancelled' OR cancel_reason IS NOT NULL)
);
CREATE INDEX orders_tenant_status_idx ON orders (tenant_id, status, placed_at DESC);
CREATE INDEX orders_tenant_table_idx  ON orders (tenant_id, table_id, placed_at DESC);
CREATE INDEX orders_training_idx      ON orders (tenant_id, ready_at) WHERE ready_at IS NOT NULL;

CREATE TABLE order_items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  order_id      uuid NOT NULL,
  menu_item_id  uuid NOT NULL,
  name_fa       text NOT NULL,     -- snapshot at order time
  name_en       text NOT NULL,
  unit_price    bigint NOT NULL CHECK (unit_price > 0),
  prep_minutes  int    NOT NULL,
  quantity      int    NOT NULL CHECK (quantity BETWEEN 1 AND 50),
  note          text   NOT NULL DEFAULT '' CHECK (length(note) <= 140),
  FOREIGN KEY (tenant_id, order_id) REFERENCES orders (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, menu_item_id) REFERENCES menu_items (tenant_id, id)
);
CREATE INDEX order_items_order_idx ON order_items (tenant_id, order_id);

CREATE TABLE order_events (
  id            bigserial PRIMARY KEY,
  tenant_id     uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  order_id      uuid NOT NULL,
  from_status   order_status,
  to_status     order_status NOT NULL,
  actor_user_id uuid REFERENCES users(id),
  actor_kind    text NOT NULL CHECK (actor_kind IN ('staff', 'guest', 'system')),
  detail        text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, order_id) REFERENCES orders (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX order_events_order_idx ON order_events (tenant_id, order_id, id);

CREATE TABLE service_requests (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  table_id     uuid NOT NULL,
  kind         service_kind NOT NULL,
  resolved_at  timestamptz,
  resolved_by  uuid REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, table_id) REFERENCES dining_tables (tenant_id, id)
);
-- at most one open request of each kind per table (idempotent "call waiter")
CREATE UNIQUE INDEX service_requests_open_uq ON service_requests (tenant_id, table_id, kind) WHERE resolved_at IS NULL;

-- Trained prep-time models (one active per tenant).
CREATE TABLE eta_models (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  trained_at     timestamptz NOT NULL DEFAULT now(),
  n_train        int NOT NULL,
  n_test         int NOT NULL,
  mae_model      numeric(8,3) NOT NULL,
  mae_baseline   numeric(8,3) NOT NULL,
  params         jsonb NOT NULL,
  active         boolean NOT NULL DEFAULT false,
  trigger        text NOT NULL CHECK (trigger IN ('manual', 'auto', 'seed'))
);
CREATE UNIQUE INDEX eta_models_active_uq ON eta_models (tenant_id) WHERE active;
CREATE INDEX eta_models_tenant_idx ON eta_models (tenant_id, trained_at DESC);

-- ---------------------------------------------------------------------------
-- Row-Level Security
-- ---------------------------------------------------------------------------
CREATE FUNCTION current_tenant() RETURNS uuid
  LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['users','sessions','dining_tables','menu_categories','menu_items',
                           'order_counters','orders','order_items','order_events',
                           'service_requests','eta_models']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = current_tenant()) WITH CHECK (tenant_id = current_tenant())', t);
  END LOOP;
END $$;

ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_self ON tenants USING (id = current_tenant());

-- ---------------------------------------------------------------------------
-- Narrow SECURITY DEFINER entry points: the only cross-tenant lookups the
-- application may perform, each returning exactly what is needed to then
-- bind a tenant. They are owned by the migration role (a superuser in the
-- provided deployment, hence not subject to RLS). row_security = off makes
-- them fail loudly, rather than return nothing, if ever owned by a role that
-- IS subject to RLS.
-- ---------------------------------------------------------------------------
CREATE FUNCTION auth_find_user(p_email text)
RETURNS TABLE (user_id uuid, tenant_id uuid, password_hash text, role staff_role, active boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET row_security = off AS
$$ SELECT id, tenant_id, password_hash, role, active FROM users WHERE email = lower(p_email) $$;

CREATE FUNCTION auth_resolve_session(p_token_hash text)
RETURNS TABLE (session_id uuid, user_id uuid, tenant_id uuid, role staff_role, full_name text, email text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET row_security = off AS
$$ SELECT s.id, u.id, u.tenant_id, u.role, u.full_name, u.email
     FROM sessions s JOIN users u ON u.id = s.user_id AND u.tenant_id = s.tenant_id
    WHERE s.token_hash = p_token_hash AND s.expires_at > now() AND u.active $$;

CREATE FUNCTION guest_resolve_table(p_qr_token text)
RETURNS TABLE (tenant_id uuid, table_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public SET row_security = off AS
$$ SELECT tenant_id, id FROM dining_tables WHERE qr_token = p_qr_token AND active $$;
