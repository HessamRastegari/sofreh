# Sofreh · سفره

**QR table ordering and order lifecycle for cafes and restaurants in Iran.**

A guest scans the QR code on their table and gets the restaurant's bilingual menu (Persian by default, English on request). They order, then follow the order live on their phone. The waiter confirms it, the kitchen cooks it, the waiter serves it, and the waiter or cashier records the payment from the bill. Guests who'd rather not use their phone tell the waiter, who enters the order on the Floor screen. An order can be changed until the kitchen starts cooking. Every screen updates in real time.

On top of that workflow there is one AI capability: a **prep-time model trained on each restaurant's own order history**. It tells the guest how long the food will take, shows the kitchen how far along each ticket is, and shows the manager how accurate its promises have been.

- **Live demo:** https://abrnoc.rastegari.site (demo accounts are listed on the login page)
- **Walkthrough videos (Persian):** https://abrnoc.rastegari.site/walkthrough
- **Scope and acceptance criteria:** [SCOPE.md](SCOPE.md)
- **Decisions, including the ones that may be wrong:** [DECISIONS.md](DECISIONS.md)
- **AI capability and AI tools used:** [AI_USAGE.md](AI_USAGE.md)
- **Operating the system:** [HANDOVER.md](HANDOVER.md)
- **Test report:** [TESTING.md](TESTING.md)

---

## The workflow

```
 Guest (phone, no account)          Waiter (floor)            Kitchen (line)            Manager / Owner
 ─────────────────────────          ──────────────            ──────────────            ───────────────
 scan table QR → menu (FA/EN)       + New order (at table) ─┐
 add dishes → live ETA quote                                │
 place order ──────────────────────▶ NEW  ─ Accept ─────────┴▶ WAITING ─ Start cooking
   tracker updates live              Change (until cooking)
                     ◀──────────────────────────────────────── COOKING ─ Mark ready
                                     READY ◀──────────────────────┘
                                     Served ──▶ Cashier: bill → payment (cash / card POS)
 "call waiter" / "bill" ───────────▶ banner on the floor                              menu, prices, sold-out
 cancel (only before accepted)       cancel with reason                               tables + QR codes
                                                                                       insights + model retrain
```

Order states: `placed → accepted → preparing → ready → served → paid`, and `cancelled` from the first three. A waiter's own order starts at `accepted`. Lines can be changed in `placed` and `accepted` only; kept lines keep the price they were ordered at. The server checks **who** may make each move (`src/shared/orderStateMachine.ts`). It also checks **whether the order is still in the state the user saw** (optimistic locking).

## Architecture

```
 Browser (React SPA, FA/EN, RTL/LTR) ──HTTPS──▶ Cloudflare edge ──tunnel──▶ cloudflared ──▶ Fastify app (Node 24)
        ▲  Server-Sent Events                                                                 │
        └──────────────────────────────── per-tenant event stream ◀── LISTEN/NOTIFY ── PostgreSQL 16
                                                                                             (Row-Level Security)
```

| Layer | Choice | Why (short; details in DECISIONS.md) |
|---|---|---|
| Frontend | React 19 + Vite, plain CSS, self-hosted fonts | One SPA serves guests and staff. Fonts are hosted locally, not loaded from Google, because Google's CDNs are unreliable in Iran |
| API | Fastify 5 + Zod validation | Schema validation on every input, a typed error envelope, and built-in rate limiting, security headers and cookies |
| Database | PostgreSQL 16 | Transactions, row locks and constraints are what keep simultaneous orders correct. RLS makes tenant isolation a database guarantee |
| Real time | Server-Sent Events fed by `pg_notify` | One-way pushes are all that's needed. Events fire only if the transaction commits, and NOTIFY reaches every app instance |
| AI | In-process ridge regression per tenant (`src/server/ml/eta.ts`) | No external model or API at runtime, by product decision. It trains in milliseconds, is explainable, and can be tested |
| Deploy | Docker Compose: postgres + app + cloudflared on one VPS | No public ports open. HTTPS is terminated at Cloudflare |

### Security model in one paragraph
Staff sign in with email and password; passwords are stored as scrypt hashes. A session is an opaque random token in an HttpOnly, SameSite=Lax, Secure cookie, and the database stores only its SHA-256 hash. Every write is also checked against the request's `Origin` (CSRF protection). Request handlers run as a **non-owner database role**. Each request runs inside a transaction bound to its tenant with `set_config('app.tenant_id', …, true)`, and **forced RLS policies** on every tenant-owned table hide all other tenants' rows. A query that forgets its `WHERE tenant_id = …` still cannot see another restaurant's data. Composite foreign keys `(tenant_id, id)` stop rows from pointing across tenants. Roles (owner, manager, waiter, kitchen) are checked on the server for every route and every order move. Guests have no account. The table's QR token lets them order at that table, and a random per-device secret limits which orders they can see or cancel.

## Repository layout

```
src/shared/orderStateMachine.ts   lifecycle rules (used by server and UI)
src/server/                       Fastify app
  app.ts                          security headers, CSRF, proxy trust, error envelope, static SPA
  routes/{auth,guest,staff,management}.ts
  services/orders.ts              place order (idempotent, row-locked numbering), transitions (optimistic lock)
  services/eta.ts, ml/eta.ts      ETA features, training, activation gate, prediction, explanation
  db/                             postgres client (withTenant), migrations runner, reproducible seed
src/web/                          React SPA: landing, guest table page, login, staff app (floor, kitchen, menu, tables, insights)
src/web/landing3d/                landing page 3D film: procedural three.js models, scroll choreography (lazy-loaded on / only)
db/migrations/                    SQL schema, RLS policies, SECURITY DEFINER entry points
tests/unit | integration | e2e | smoke
deploy/                           production compose file + env template
```

## Local setup

Requirements: Node 22 or newer (developed on Node 26), Docker (for Postgres), and Chrome (for the e2e tests).

```bash
npm ci
cp .env.example .env              # dev values; never commit .env
docker compose up -d              # Postgres on 127.0.0.1:5434
npm run db:reset                  # migrate + seed (2 restaurants, 45 days of simulated history, trained models)
npm run dev                       # API on :8080, web on http://localhost:5173
```

Demo staff accounts: `owner`, `manager`, `waiter`, `waiter2`, `kitchen` and `cashier` at `@zarrin.example`, plus `owner`, `waiter`, `kitchen` and `cashier` at `@naranj.example`. The password is `SEED_DEMO_PASSWORD` from `.env` (`demo1234` in dev). The landing page and the login page link to one demo table for each restaurant.

### Environment

| Variable | Purpose |
|---|---|
| `DATABASE_ADMIN_URL` | Owner role. Used only by migrations and the seed |
| `DATABASE_URL` | Runtime role `sofreh_app`. Not the table owner, so RLS applies to it |
| `APP_DB_PASSWORD` | Password the migrator sets for `sofreh_app` |
| `PUBLIC_ORIGIN` | Canonical URL. Used for QR links, the CSRF origin check and the HTTPS redirect target |
| `SEED_DEMO_PASSWORD` | Password for all demo staff |
| `DEMO_MODE` | `true` exposes `/api/demo` (one table per restaurant, demo password) |
| `ETA_AUTO_RETRAIN_EVERY` | Retrain after this many newly completed orders (default 25) |
| `TRUST_PROXY_HOPS` | Reverse-proxy hops in front of the app (default 1 = cloudflared) |
| `RATE_LIMIT_FACTOR`, `SESSION_TTL_HOURS`, `LOG_LEVEL` | Tuning |

The app refuses to start if the configuration is invalid, and it prints variable names only, never their values.

### Database, migrations, seed

```bash
npm run db:migrate                # applies db/migrations/*.sql in order, tracked in schema_migrations
npm run db:seed                   # seeds only if the database has no tenants
npm run db:reset                  # wipes tenant data and reseeds (deterministic: seeded RNG)
```

## Tests

```bash
npm test                          # 97 unit + integration tests (needs the dev Postgres running)
npm run test:e2e                  # 11 browser tests in Chrome, own database and port
BASE_URL=https://abrnoc.rastegari.site npx tsx tests/smoke/live.smoke.ts   # 50 black-box scenarios against a deployment
SCREENS_DIR=/abs/dir npx playwright test tests/e2e/screens.spec.ts          # screenshot tour of every screen
npm run typecheck
```

[TESTING.md](TESTING.md) lists what each suite proves and the latest results.

## Build and run in production

```bash
docker build --platform linux/amd64 -t sofreh-app:latest .
# on the server, next to deploy/docker-compose.prod.yml and a filled-in .env:
docker compose up -d
```

[HANDOVER.md](HANDOVER.md) covers the full deployment, secrets, updates, backups and known issues.

## Fonts

The Persian UI uses **IRANSansX**, a commercial font licensed from fontiran.com. Only a **subset WOFF2** is deployed (`private-assets/fonts/`, git-ignored; the original TTFs stay in `private-assets/fonts-src/` and never enter the image). The files are served by a guarded route (`src/server/routes/fonts.ts`). It answers only a browser loading the font for our own pages (`Sec-Fetch-Dest: font` from the same origin, or a same-origin `Referer` for older browsers). Direct downloads and other sites get 403, and responses are `private`, so Cloudflare never caches a public copy. No website can make a font impossible to copy, because the browser has to receive it, but this stops casual downloading and hotlinking.

Rebuilding the subsets after a font update:
```bash
U="U+0020-007E,U+00A0-00FF,U+0600-06FF,U+FB50-FDFF,U+FE70-FEFF,U+200C-200F,U+2010-2027,U+2030-203A,U+2212,U+00D7"
for w in Regular Bold; do pyftsubset private-assets/fonts-src/IRANSansXFaNum-$w.ttf --unicodes="$U" --layout-features='*' \
  --flavor=woff2 --no-hinting --desubroutinize --drop-tables+=DSIG --output-file=private-assets/fonts/IRANSansX-$w.woff2; done
```
Without these files the app falls back to **Vazirmatn** (open source, bundled), so a fresh clone builds and runs, but looks slightly different from the live site.
