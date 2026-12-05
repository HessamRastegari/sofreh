# Decisions

Each decision records the context, the choice, the alternatives considered and why the choice won. Section C lists decisions I would reconsider, or that may have been mistakes.

Legend: **[Required]** = the assessment requires it · **[Product]** = my own product decision · **[Owner]** = decided by the product owner (the person commissioning this build) during the project · **[Optional]** = enhancement beyond the minimum.

---

## A. Product decisions

### P1. Build the order handoff, not a POS, payments or a dashboard [Product]
**Context.** The brief lists six fragmented tools and asks for one valuable, finished workflow.
**Decision.** QR ordering at the table → floor → kitchen → table → payment recorded, plus the reporting that falls out of it.
**Alternatives.** POS replacement; online payments; reporting only; AI menu digitisation; messaging-app bot; inventory forecasting (SCOPE.md §4).
**Why.** The paper handoff is where time and accuracy are lost every service. It is also what turns orders into data, which reporting, forecasting and AI all need. It can be built end to end without contracts the assessment can't provide (bank gateway, fiscal terminal).

### P2. Guests do not sign up [Product]
**Decision.** A guest is authorised by the table's QR token, plus a random secret generated on their device.
**Alternatives.** Phone number + OTP (an SMS provider costs money and adds 30–60 s of friction); no device scoping at all (anyone at the table could cancel anyone's order).
**Why.** Any login step loses some guests at the table. The device secret is enough to keep each guest's orders private and cancellable only by their owner. Risk: see C3.

### P3. A human confirms every order (`placed → accepted`) [Product]
**Why.** It stops QR abuse (a prank order from a photographed code never reaches the kitchen), lets the floor catch mistakes, and marks the exact moment the kitchen commits. That moment is also the right point to take the ETA features without leakage. Trade-off: one extra tap per order for the waiter. Exception: an order a waiter enters at the table (P8) is already confirmed by a human, so it starts at `accepted`.

### P4. Record payment, don't process it [Product]
**Decision.** "Take payment" records cash or card (the restaurant's own bank POS) and closes the order.
**Why.** Iranian online payment requires a licensed PSP and a merchant contract. A fake gateway would be exactly the kind of non-working feature the brief forbids. Recording the method still gives the owner settled revenue by day.

### P8. Waiters can also take orders at the table [Product]
**Context.** QR ordering assumes every guest wants to use their phone. Older guests, large groups and regulars often prefer to tell the waiter, and the waiter then needs somewhere other than paper to put the order (SCOPE.md hypothesis H3).
**Decision.** On the Floor screen, a waiter picks a table and the dishes and sends the order. It is priced by the server, idempotent per staff member, starts at `accepted` and is marked "Taken by waiter" (`orders.source = 'staff'`, `created_by`).
**Alternatives.** QR only (simpler, but leaves those guests on paper and splits the data); a separate waiter app (more to maintain for the same screen).
**Why.** One flow for every order means the kitchen queue, the bill and the reports are complete. Both paths share the same insert code, so pricing, sold-out checks and order numbering cannot drift apart.

### P9. Orders can be changed until the kitchen starts, and kept dishes keep their price [Product]
**Decision.** Floor staff can add, remove and change quantities while an order is `placed` or `accepted`. Once it is `preparing`, it is locked (`422 order_locked`): changing food already being cooked is a conversation, not an edit, and a lead can still cancel it. The change uses the same version rule as status changes (T4): two waiters editing at once, one wins and the other gets `409` with the latest order, so a salad added by one is never silently lost by the other's change. Kept lines keep the price they were ordered at; new lines take today's price. The ETA is re-estimated, and for an accepted order the training features are replaced, because the work changed. Each change is in the audit trail ("edited: +1 Caesar Salad, −1 Cola").
**Why the price snapshot.** `order_items` copies the name and price at order time instead of joining to `menu_items`. That is deliberate denormalisation: an order is a financial record. If a steak was ordered at 500,000 toman and the manager raises the price to 600,000 tomorrow, the bill, the day's revenue and last month's report must still say 500,000. A normalised join would rewrite history.
**Alternatives.** Cancel and re-order (loses the order number, the history and the kitchen's place in the queue); allow edits during cooking (the kitchen would cook something that changed under it).

### P10. A cashier role that can only settle [Product]
**Decision.** A `cashier` sees a Checkout screen: tables waiting to pay with their totals, the bill for each order, print, and record cash or card. The only move a cashier can make is `served → paid`.
**Why.** In many restaurants the person at the till is not a waiter. Giving them a waiter account would let them accept, cancel and serve orders. Least privilege is enforced on the server (the shared state machine), not by hiding buttons.
**Bill.** Built only from the order's own lines (P9), so a bill printed today and the same bill printed next month agree. Tax and service charge are not calculated in this version (no fiscal terminal integration, SCOPE.md §9) and the bill says so.

### P5. Persian first, English second [Owner]
Persian (RTL) is the default; English (LTR) is one tap away. Prices are in toman, using Persian digits in Persian and Latin digits in English. Foreign guests are common in Tehran and Shiraz cafes, and staff screens must work for both languages.

### P6. Visual direction from the provided reference [Owner]
The product owner supplied a reference video: an editorial luxury landing page with huge type, full-screen sections, gold flakes and a round gold action button. They asked for the whole product to follow it, then later asked for a different colour scheme and the IRANSans typeface. Result: a cream/pistachio-green/saffron palette with IRANSansX. Staff screens reuse the same system but stay dense and task-focused: big tap targets, status chips, column boards.

Later the owner asked for a much stronger first impression. The landing page became a scroll-driven 3D film (three.js, Lenis smooth scroll): a steak on a stone slab, a burger that comes apart layer by layer while the four steps of the order flow are explained, a knife that slices the steak while the ETA model's accuracy counts up, a sideways menu gallery, and the two demo restaurants. All models and textures are procedural (drawn in code, nothing downloaded). three.js is a separate lazy chunk that only the landing page loads; guests at a table and staff never download it. Without WebGL the page shows photographs; with reduced motion it keeps the 3D but stops all idle movement.

### P7. Two fictional restaurants with different profiles [Product]
A Tehran steakhouse (12 tables, slow complex dishes, 5 staff) and a Shiraz cafe (8 tables, fast items, 3 staff). Two tenants are the minimum to demonstrate isolation. Different kitchens show that each one gets its own model.

---

## B. Architecture and technology decisions

### T1. TypeScript end to end, one repository, one deployable [Product]
**Alternatives.** Separate frontend and backend repositories; Python (FastAPI) backend; Next.js.
**Why.** The order state machine (`src/shared/orderStateMachine.ts`) is shared, so the UI offers exactly the moves the server will accept. One container is simpler to deploy on a small VPS. Next.js server rendering isn't needed: the guest page is a client app that listens to live events.

### T2. Fastify + Zod [Product]
Every request body, parameter and query is parsed by a Zod schema, and the error envelope is uniform (`{error:{code,message,details}}`). Fastify gives security headers (helmet), cookies and rate limiting as first-party plugins, plus fast `inject()` for integration tests without opening ports.

### T3. PostgreSQL with Row-Level Security for tenant isolation [Required → implementation is Product]
**Decision.** Every tenant-owned table has `tenant_id` and a **forced** RLS policy `tenant_id = current_setting('app.tenant_id')`. The app connects as `sofreh_app`, which is neither the owner nor a superuser (`NOBYPASSRLS`). Each request runs in a transaction that sets the tenant with `set_config(..., true)` (transaction-local, so it can't leak through the connection pool). Three narrow `SECURITY DEFINER` functions do the only cross-tenant lookups that are needed: find a user by email, resolve a session, resolve a QR token.
**Alternatives.** (a) `WHERE tenant_id = $1` in every query; one forgotten filter is a data breach. (b) A schema per tenant or a database per tenant: strong, but migrations and connection pools multiply with each restaurant, which is too much for a 2 GB VPS and hundreds of small cafes.
**Why.** Isolation becomes a property of the database, not of every developer's discipline. Composite foreign keys `(tenant_id, id)` also stop cross-tenant references at the schema level. Integration tests check isolation both through the API and directly against the database role.

### T4. Concurrency: optimistic locking + database constraints, not app-level locks [Required → implementation is Product]
- **Order transitions:** `UPDATE … WHERE id = $1 AND version = $2 AND status = $from`. If no row matches, return 409 with the current order. Nothing is overwritten silently. The UI says "updated by a colleague" and refreshes.
- **Order numbers:** a per-tenant, per-day counter row, incremented with `INSERT … ON CONFLICT DO UPDATE … RETURNING`. The row lock serialises concurrent orders, so there are no duplicates and no gaps.
- **Double submit:** a unique `(tenant_id, idempotency_key)`. A concurrent duplicate loses on the constraint and returns the winner's order.
- **Sold out while ordering:** menu rows are read `FOR SHARE` inside the order transaction.
- **Call waiter spam:** a partial unique index allows one open request per table and kind.
**Why.** These hold with any number of app instances, because the database is the single arbiter. Pessimistic locks held across user think-time would block other staff.

### T5. Real time with Server-Sent Events + `pg_notify` [Product]
**Alternatives.** WebSockets (two-way, but nothing here needs client→server pushes); polling (simple, but slow or wasteful).
**Why.** Events are published *inside* the writing transaction, so a rolled-back change never notifies anyone. Payloads carry only ids, and clients re-fetch through the normal authorised endpoints, so the stream can't leak data. A 25 s heartbeat keeps Cloudflare from closing idle streams. LISTEN/NOTIFY reaches every app instance, so scaling out needs no extra broker.

### T6. Sessions in the database, not JWTs [Product]
A random 256-bit token is stored in an HttpOnly, Secure, SameSite=Lax cookie, and the database keeps only its SHA-256 hash. Logout and deactivating a user take effect immediately, which matters when staff leave. The cost is one indexed lookup per request.

### T7. AI = a per-tenant ridge regression trained in-process [Owner + Product]
**Context.** The product owner ruled out depending on any external AI model or API at runtime. That also fits Iran, where several AI APIs are blocked or sanctioned.
**Alternatives.** An LLM to "estimate" wait times (no ground truth, latency, cost, unavailable in Iran); gradient boosting via a Python sidecar (more accurate on large data, but a second runtime in 1.9 GB RAM); a global model shared by all tenants (leaks one restaurant's patterns into another's and ignores that every kitchen differs); a fixed rule "slowest dish + 2 min per ticket" (a deterministic option, and our baseline).
**Why.** The label (minutes from accepted to ready) is collected automatically. Six interpretable features explain most of the variance. Ridge regression trains in milliseconds and can show staff *why* it predicted what it did. Most importantly, it is **gated**: it must beat the deterministic baseline by at least 10% on the most recent held-out orders before it goes live, and the baseline is always the labelled fallback. AI_USAGE.md has the full analysis.

### T8. Deployment: Docker Compose + Cloudflare Tunnel on the existing VPS [Required → implementation is Product]
**Context.** The VPS (Ubuntu 22.04, 2 vCPU, 1.9 GB RAM) already hosts other apps that are exposed through cloudflared, and nothing listens on 80/443.
**Decision.** A separate compose project `sofreh` with Postgres 16, the app and its own cloudflared. No host ports are published, and memory limits are set (256 / 400 / 96 MB).
**Why.** There is nothing to collide with on the host and no certificate management. The server's IP isn't exposed, and the stack can be removed without touching the other projects. Behind the tunnel the app trusts exactly one proxy hop (cloudflared) when reading the client IP, and it redirects plain HTTP to HTTPS.

### T9. Self-hosted fonts and images [Product]
Google Fonts and other foreign CDNs are slow or blocked in Iran, so everything is served from the app. The CSP is `default-src 'self'`.

### T10. Dish images generated with AI [Owner]
The fictional restaurants needed believable photography. The images were generated once, at development time, in the Gemini web app under the product owner's account (AI_USAGE.md). They are static files: no runtime dependency, no API key.

### T11. A relational database (PostgreSQL), not a document store such as MongoDB [Product]
**Context.** Document databases are often suggested for being faster to start with and more flexible.
**Why relational here.** The data is a set of tightly linked records: an order belongs to a table, has lines that point to menu items, events that point to staff, and a payment. Most of the important guarantees in this product are things a relational database does in one place:
- **ACID transactions across rows.** Placing an order writes the order, its lines, its event, the next order number and a notification in one transaction; if anything fails, nothing is written. Editing an order deletes, updates and inserts lines and changes the total together.
- **Constraints the database enforces:** composite foreign keys that keep every reference inside one restaurant, unique order numbers per day, one idempotency key per order, "a paid order has a payment method".
- **Row-Level Security** for tenant isolation (T3), which document stores do not offer in the same form.
- **Reporting** (revenue by day, orders by hour, top dishes, model accuracy) is plain SQL over the same data.
**Trade-off accepted.** Schema changes need migrations (this change needed two), and the schema is less flexible than a document. For financial records that is a feature: the shape of an order cannot drift. The flexible parts that exist (ETA features, model parameters) are stored as `jsonb` inside PostgreSQL.
**What would change the decision.** Very high write volume of loosely structured events (e.g. raw sensor or click data) would go to a separate store, not replace this one.

---

## C. Decisions to reconsider, or that may have been mistakes

### M1. Training and evaluating the model on simulated history
The seed generates 45 days of orders whose kitchen times come from a formula with the same factors the model learns (ticket size, open tickets, rush hour, weekend), plus noise. The model therefore looks excellent: about 1.7–2.0 min error against 8.4–10.7 min for the menu-card baseline. That is partly circular. A real kitchen has causes the model can't see (one cook calling in sick, a broken grill, a 12-top arriving), so the real improvement will be smaller and is currently **unknown**. I kept it because without history there is nothing to demonstrate. I also added a "real accuracy, last 7 days" panel that measures the promises actually made, and the activation gate refuses a model that doesn't beat the baseline. Still, the headline number should not be read as a measured business result. **What I'd do instead with a real customer:** run in shadow mode for 2–3 weeks (predict, but quote the baseline), then activate on measured live error.

### M2. Guest authorisation by a static QR token
The QR token is a long-lived bearer credential. Anyone who photographs the code can order from home until a manager presses "replace code". The *accept* step and rate limits contain the damage, but a waiter could still accept a prank order during a rush. **Better:** a short-lived table session that a waiter opens when seating guests, or rotating QR codes on an e-ink table stand. I didn't build it because it adds a staff step to every seating, which works against the main goal of the product.

### M3. One VPS, no automated backups yet
Everything, including the database volume, runs on a single 1.9 GB VPS shared with other apps, and **no scheduled backup is configured yet**. For a demo that is acceptable. For a restaurant that relies on it during service, it is not. A disk failure would lose all orders, and an outage stops ordering (staff would fall back to paper). **Should be:** nightly `pg_dump` to off-site storage with a restore test, an uptime check, and later a managed Postgres instance.

### M4. Rolling my own ML code instead of using a library
`src/server/ml/eta.ts` implements standardisation, a ridge solve (Gaussian elimination) and quantile bands by hand, about 200 lines. It is unit-tested (it learns load, beats the baseline, refuses small data, refuses a worse model, clamps predictions), but it's still numerical code I own and must maintain. A small, well-tested library would carry less long-term risk. I chose not to add a Python sidecar to a 2 GB server, and the JS ML libraries I'd trust add a lot of weight for one linear solve.

### M5. Trusting `X-Forwarded-For` blindly (found and fixed during final testing)
The first deployment used Fastify's `trustProxy: true`, which takes the *left-most* `X-Forwarded-For` address, and the client controls that one. The black-box test suite against the live site showed that sending a fake header reset the login rate limit, which re-opened password guessing. It is fixed: the app now trusts exactly `TRUST_PROXY_HOPS` hops (1 = cloudflared), with regression tests in `tests/integration/proxy.test.ts` and in the live suite. I list it because the default looked harmless and was wrong. Proxy trust should be explicit from day one.

### M6. A commercial font that isn't in the repository
The live site uses IRANSansX (licensed), which can't be committed to a public repository. A reviewer who clones and builds gets the Vazirmatn fallback, so the build is not byte-for-byte reproducible from Git alone. The font's Farsi-numerals cut also drew Latin digits and `%` in Persian form in English mode. That was caught in the screen tour and fixed with a `unicode-range` face. The first deployment also served the original desktop TTF files publicly, so anyone could download the licensed font. That is now changed: only subset WOFF2 files are deployed, behind a route that refuses direct downloads and hotlinking, with `private` caching (README → Fonts). The protection is a deterrent, not a guarantee: a browser must receive a font to draw it, and headers can be forged by someone determined. An open-source Persian font would avoid all of this. The product owner preferred IRANSans, and that is a fair call for brand quality, but it has a cost.

### M8. A 3D landing film [Owner]
**Decision.** Build a scroll-driven 3D landing page on top of the working product.
**Why.** The owner judged the first impression too plain for a product that sells to restaurants on looks as much as on function.
**Alternative considered.** Keep the static editorial landing page and spend the time on the next item in HANDOVER (offline queue for the floor tablet).
**Trade-off accepted.** Time went into a page no restaurant uses during a shift. That is exactly the kind of work the brief asks to leave out, so it is listed here. Risk was kept away from the workflow: the 3D code is isolated in `src/web/landing3d/`, loads only on `/`, and has its own tests (unit tests for the motion maths, e2e tests for the 3D, no-WebGL and Persian-phone paths).

### M7. Hot-fix deployments as thin image layers
The connection to the server repeatedly dropped uploads around 46 MB, so the last two fixes were deployed as a small layer on top of the running image (`FROM sofreh-app:latest`, replacing the compiled code) instead of a full image upload. It is traceable (the previous image is kept as `sofreh-app:prev`), but the running image is not exactly the output of `docker build` on the repository. **Should be:** a CI pipeline that builds the image and pushes it to a registry close to the server, with the VPS pulling by digest.
