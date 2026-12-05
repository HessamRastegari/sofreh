# Test report

Last full run: **2026-12-05**, after adding waiter orders, order changes and the cashier. All results below come from actual runs. None are estimated.

| Suite | Where it runs | Tests | Passed | Failed |
|---|---|---|---|---|
| Unit (`tests/unit`) | Node, no I/O | 49 | 49 | 0 |
| Integration (`tests/integration`) | real app (Fastify inject) + real PostgreSQL (19 locally; production runs 16), fresh migrated + seeded DB | 48 | 48 | 0 |
| End-to-end (`tests/e2e/workflow.spec.ts`, `staffOrders.spec.ts`) | real Chrome, several browser contexts at once, own DB and port; `staffOrders` also run against the live site | 4 | 4 | 0 |
| Landing film (`tests/e2e/landing.spec.ts`) | real Chrome: five chapters render with no console errors, WebGL scene draws geometry, falls back to photos when WebGL is missing, Persian RTL on a phone | 4 | 4 | 0 |
| Walkthrough videos (`tests/e2e/walkthrough.spec.ts`) | real Chrome, also run against the live site: the landing page shows the video links on the first screen, in the top bar and in the last chapter; both videos load, are served with byte ranges (206), and chapter buttons seek the right video; Persian page is RTL | 3 | 3 | 0 |
| Screen tour (`tests/e2e/screens.spec.ts`) | real Chrome, FA/EN, desktop 1440×900 + phone 390×844, 15 screenshots; asserts the licensed font loads in the browser and a direct download is refused | 1 | 1 | 0 |
| Live black-box (`tests/smoke/live.smoke.ts`) | HTTP only against **https://abrnoc.rastegari.site** | 50 | 50 | 0 |
| Typecheck (`tsc`, web + server) | — | — | clean | — |

Commands are in README.md → Tests.

## What each suite proves

### Unit
- `orderStateMachine.test.ts` (9): happy path; stages can't be skipped; terminal states are final; kitchen/floor role separation; a guest cancels only before acceptance; only leads cancel food already cooking; a cashier can only take payment; an order can be changed only before cooking and only by floor staff; only floor staff can enter an order.
- `orderDraft.test.ts` (4): the waiter's working copy keeps line ids and ordered prices; new dishes take today's price; quantity 0 removes a line, capped at 20; the edit payload sends ids only for existing lines.
- `etaProgress.test.ts` (4): the cooking-time bar on a ticket never shows negative minutes when the device clock is behind the server; it reports late only past the top of the predicted range.
- `landingMotion.test.ts` (18), `scrollSpy.test.ts` (3), `theme.test.ts` (4): landing animation maths, the guest menu's category highlighting, light/dark theme choice.
- `eta.test.ts` (7): feature derivation; baseline = slowest dish; the model learns kitchen load and beats the baseline on held-out orders; chronological split; refuses fewer than 40 samples; refuses to activate a model worse than the baseline; uncertainty band and clamping.

### Integration
- `workflow.test.ts` (3): full lifecycle with audit trail and ML ETA; manager retrain with evaluation vs. baseline; labelled baseline when no model is active.
- `concurrency.test.ts` (6): two waiters accept at once → one 200, one 409 with current state; cancel vs. start-cooking race; burst of simultaneous orders → unique, gap-free numbers; concurrent double submit → one order; sold-out item can't be ordered from a stale menu; idempotent "call waiter".
- `security.test.ts` (19): same error for wrong password and unknown email; HttpOnly/SameSite cookie; anonymous requests rejected; logout revokes server-side; CSRF origin check; no plaintext passwords or tokens stored; kitchen/waiter RBAC; only owner/manager see insights and tables; kitchen may toggle availability but not price; cross-tenant read/write of orders, menu and QR codes refused; a guest can't order another restaurant's dish; **the database itself enforces isolation for the app role (RLS)**; the tenant binding doesn't leak across pooled connections; unknown/rotated QR doesn't resolve; a device sees and cancels only its own orders; totals ignore client prices; validation and oversized bodies; the demo endpoint is only available in demo mode.
- `proxy.test.ts` (4, added in final testing): a forged `X-Forwarded-For` doesn't reset the login rate limit; another real client isn't affected; HTTP → 308 to the configured HTTPS origin (not the Host header); HTTPS is served with HSTS.

- `staffOrders.test.ts` (10): floor staff list tables with open orders (kitchen refused); a waiter's order is priced by the server, goes straight to `accepted`, has an audit trail and ETA features, and appears in the kitchen; idempotent per staff member, another user's key gets 409; kitchen and cashier can't enter orders, another restaurant's table is 404 and its dish 422, sold-out is 409; an edit adds and removes lines, recomputes the total and **keeps the original price of kept lines after a menu price change**; **two waiters editing at once: one 200, one 409 with the latest order, and the retry keeps both changes**; edits refused once cooking starts (`order_locked`), by the kitchen, when empty, with a sold-out dish or with another order's line; ETA features re-estimated after an accepted order changes; the cashier can't cook or list tables, sees a bill whose lines add up to the total and takes payment; another restaurant's bill is 404.
- `staticLimit.test.ts` (1): loading many images doesn't trip the API rate limit.

- `fonts.test.ts` (5): the licensed font is served to our own pages with `private` caching; direct download refused; other sites refused (Sec-Fetch and Referer); older browsers allowed only from our origin; only `.woff2` from the font folder, no traversal, old TTF path not served.

### End-to-end (browser)
1. Guest orders in Chrome → waiter accepts → kitchen starts and finishes → waiter serves and takes card payment. **The guest's page follows every step live** without a reload.
2. Kitchen staff can't open manager pages, and the API refuses them too.
3. Two waiters race on the same order: the one whose screen is stale gets "updated by a colleague", not a silent overwrite.
4. A waiter takes an order for table 7 → changes it → the kitchen sees the change and cooks it → "Change" disappears once cooking starts → served → the cashier opens the Checkout screen, opens the bill and takes cash. Passed locally and against the live site.

### Live black-box scenarios (50)
- **Platform:** licensed font served privately to our pages, refused for direct download and hotlinking; health reaches the DB; SPA deep links; CSP / nosniff / no framing; HTTP→HTTPS redirect; JSON 404; demo entry.
- **Authentication:** identical 401s; all 10 demo accounts; HttpOnly + Secure + SameSite cookie; `/me`; anonymous rejected; forged cookie rejected; CSRF.
- **Guest:** bilingual menu from QR; unknown/malformed QR; ETA quote; client prices ignored; concurrent double submit → one order, guest cancel; device privacy; foreign device can't cancel; validation; cross-restaurant dish refused.
- **Lifecycle with SSE:** a kitchen stream receives the waiter's accept live; role separation; guest can't cancel after accept; preparing → ready; skipping refused; payment method required; audit trail with actors + ETA features; guest tracker sees paid.
- **Concurrency:** accept race 200/409; cancel vs. cook race; 10 simultaneous orders → 10 unique, gap-free numbers; stale menu edit 409; sold-out → 409 → restored; idempotent "call waiter" + RBAC on resolve.
- **RBAC:** insights and tables hidden from waiter and kitchen; kitchen price edit refused; owner QR download.
- **Waiter orders and checkout:** a waiter's order is priced by the server, starts accepted, replays idempotently, refused for kitchen and cashier; two waiters change the same order at once → 200/409 with the latest order; locked once cooking starts, kitchen can't change orders; the cashier's bill adds up, another restaurant's bill is 404, cashier can't see insights, cashier takes payment.
- **Tenant isolation:** Naranj can't read or move a Zarrin order, edit its menu or fetch its QR; menus and models don't overlap.
- **AI:** an active model with held-out MAE below the baseline; on-demand retrain reports the gate honestly; waiter can't retrain.
- **Session:** logout revokes; login is rate limited **and a forged `X-Forwarded-For` doesn't bypass it**.

## Issues found during final testing

| # | Found by | Severity | Issue | Status |
|---|---|---|---|---|
| 1 | live suite | **High (security)** | Login rate limit could be bypassed by sending a forged `X-Forwarded-For` (`trustProxy: true` trusted the client-controlled left-most entry). That allowed unlimited password guessing | **Fixed** and deployed; regression tests in `proxy.test.ts` and the live suite |
| 2 | live suite | Medium | Plain `http://` served the app instead of redirecting (HSTS only protects after a first HTTPS visit) | **Fixed** (308 to `PUBLIC_ORIGIN`) and deployed |
| 3 | screen tour | Low (UX) | English mode drew digits and `%` as Persian glyphs (the font's Farsi-numerals cut) | **Fixed** (`unicode-range` face) and deployed |
| 4 | owner request | Medium (licence) | The licensed font's original TTF files were publicly downloadable from `/fonts/licensed/` | **Fixed** and deployed: subset WOFF2 only, guarded route, private caching; regression tests in `fonts.test.ts`, the screen tour and the live suite. A copy cached earlier at Cloudflare expires within 4 h (HANDOVER.md) |
| 5 | live suite | — (test) | The suite itself hit the login rate limit (10/min) when signing in as 10 accounts | Test now waits out `retry-after`. The limit stays as designed |
| 6 | manual use | Medium | The global rate limit counted static files, so a page loading many images got HTTP 429 | **Fixed** (limit applies to `/api` only), `staticLimit.test.ts`; deployed 2026-12-05 |
| 7 | screenshot review | Low (UX) | Persian bill: the `·` separator looks like the Persian zero `۰` | **Fixed** before release (spacing instead of separators) |
| 8 | screenshot review | Low (UX) | Order composer: the total and send button overlapped the note field | **Fixed** before release |
| 9 | live suite | — (network) | One run had a dropped connection while signing in the 12 accounts, so 4 scenarios had no session | Re-run after the rate-limit window: 50/50 |
| 10 | video recording | Low (UX) | A fresh ticket could show "−1 of 40 min" when the device clock was a little behind the server | **Fixed** (elapsed time clamped at 0, `etaProgress.test.ts`); deployed 2026-12-05 |

Mutation checks: the optimistic-lock condition on status changes (earlier) and on order edits (2026-12-05) were each removed on purpose, and the race tests failed both times.

## Security review summary
- **Verified:** authentication (scrypt, opaque sessions with only the hash stored, server-side revocation); RBAC on every route and transition; RLS isolation including the raw database role; CSRF origin check; CSP, HSTS, frame-ancestors none, nosniff; rate limits on login, ordering, service calls and retrain; input validation and a 64 KB body limit; no secrets or QR tokens in logs; client-sent prices ignored; no host ports exposed.
- **Remaining risks:** static QR tokens (DECISIONS.md M2); no backups or alerting (HANDOVER.md); demo mode publishes the demo password on purpose; dependencies need regular audits; no automated tests for accessibility (keyboard and screen-reader use was not tested).

## Not tested
- Real restaurant data and real kitchen timings (history is simulated).
- Load beyond small bursts (10 simultaneous orders): no sustained load test was run on the 2 vCPU VPS.
- Browsers other than Chrome/Chromium (no Safari/iOS run, although the guest page targets phones).
- Disaster recovery (there is no backup to restore yet).
