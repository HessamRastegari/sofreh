# Test report

Last full run: **2026-12-04**. All results below come from actual runs. None are estimated.

| Suite | Where it runs | Tests | Passed | Failed |
|---|---|---|---|---|
| Unit (`tests/unit`) | Node, no I/O | 31 | 31 | 0 |
| Integration (`tests/integration`) | real app (Fastify inject) + real PostgreSQL (19 locally; production runs 16), fresh migrated + seeded DB | 37 | 37 | 0 |
| End-to-end (`tests/e2e/workflow.spec.ts`) | real Chrome, several browser contexts at once, own DB and port | 3 | 3 | 0 |
| Landing film (`tests/e2e/landing.spec.ts`) | real Chrome: five chapters render with no console errors, WebGL scene draws geometry, falls back to photos when WebGL is missing, Persian RTL on a phone | 4 | 4 | 0 |
| Screen tour (`tests/e2e/screens.spec.ts`) | real Chrome, FA/EN, desktop 1440×900 + phone 390×844, 15 screenshots; asserts the licensed font loads in the browser and a direct download is refused | 1 | 1 | 0 |
| Live black-box (`tests/smoke/live.smoke.ts`) | HTTP only against **https://abrnoc.rastegari.site** | 46 | 46 | 0 |
| Typecheck (`tsc`, web + server) | — | — | clean | — |

Commands are in README.md → Tests.

## What each suite proves

### Unit
- `orderStateMachine.test.ts` (6): happy path; stages can't be skipped; terminal states are final; kitchen/floor role separation; a guest cancels only before acceptance; only leads cancel food already cooking.
- `eta.test.ts` (7): feature derivation; baseline = slowest dish; the model learns kitchen load and beats the baseline on held-out orders; chronological split; refuses fewer than 40 samples; refuses to activate a model worse than the baseline; uncertainty band and clamping.

### Integration
- `workflow.test.ts` (3): full lifecycle with audit trail and ML ETA; manager retrain with evaluation vs. baseline; labelled baseline when no model is active.
- `concurrency.test.ts` (6): two waiters accept at once → one 200, one 409 with current state; cancel vs. start-cooking race; burst of simultaneous orders → unique, gap-free numbers; concurrent double submit → one order; sold-out item can't be ordered from a stale menu; idempotent "call waiter".
- `security.test.ts` (19): same error for wrong password and unknown email; HttpOnly/SameSite cookie; anonymous requests rejected; logout revokes server-side; CSRF origin check; no plaintext passwords or tokens stored; kitchen/waiter RBAC; only owner/manager see insights and tables; kitchen may toggle availability but not price; cross-tenant read/write of orders, menu and QR codes refused; a guest can't order another restaurant's dish; **the database itself enforces isolation for the app role (RLS)**; the tenant binding doesn't leak across pooled connections; unknown/rotated QR doesn't resolve; a device sees and cancels only its own orders; totals ignore client prices; validation and oversized bodies; the demo endpoint is only available in demo mode.
- `proxy.test.ts` (4, added in final testing): a forged `X-Forwarded-For` doesn't reset the login rate limit; another real client isn't affected; HTTP → 308 to the configured HTTPS origin (not the Host header); HTTPS is served with HSTS.

- `fonts.test.ts` (5): the licensed font is served to our own pages with `private` caching; direct download refused; other sites refused (Sec-Fetch and Referer); older browsers allowed only from our origin; only `.woff2` from the font folder, no traversal, old TTF path not served.

### End-to-end (browser)
1. Guest orders in Chrome → waiter accepts → kitchen starts and finishes → waiter serves and takes card payment. **The guest's page follows every step live** without a reload.
2. Kitchen staff can't open manager pages, and the API refuses them too.
3. Two waiters race on the same order: the one whose screen is stale gets "updated by a colleague", not a silent overwrite.

### Live black-box scenarios (46)
- **Platform:** licensed font served privately to our pages, refused for direct download and hotlinking; health reaches the DB; SPA deep links; CSP / nosniff / no framing; HTTP→HTTPS redirect; JSON 404; demo entry.
- **Authentication:** identical 401s; all 8 demo accounts; HttpOnly + Secure + SameSite cookie; `/me`; anonymous rejected; forged cookie rejected; CSRF.
- **Guest:** bilingual menu from QR; unknown/malformed QR; ETA quote; client prices ignored; concurrent double submit → one order, guest cancel; device privacy; foreign device can't cancel; validation; cross-restaurant dish refused.
- **Lifecycle with SSE:** a kitchen stream receives the waiter's accept live; role separation; guest can't cancel after accept; preparing → ready; skipping refused; payment method required; audit trail with actors + ETA features; guest tracker sees paid.
- **Concurrency:** accept race 200/409; cancel vs. cook race; 10 simultaneous orders → 10 unique, gap-free numbers; stale menu edit 409; sold-out → 409 → restored; idempotent "call waiter" + RBAC on resolve.
- **RBAC:** insights and tables hidden from waiter and kitchen; kitchen price edit refused; owner QR download.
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

Earlier in development (before this final pass), a mutation check broke the optimistic-lock condition on purpose and confirmed the concurrency test fails.

## Security review summary
- **Verified:** authentication (scrypt, opaque sessions with only the hash stored, server-side revocation); RBAC on every route and transition; RLS isolation including the raw database role; CSRF origin check; CSP, HSTS, frame-ancestors none, nosniff; rate limits on login, ordering, service calls and retrain; input validation and a 64 KB body limit; no secrets or QR tokens in logs; client-sent prices ignored; no host ports exposed.
- **Remaining risks:** static QR tokens (DECISIONS.md M2); no backups or alerting (HANDOVER.md); demo mode publishes the demo password on purpose; dependencies need regular audits; no automated tests for accessibility (keyboard and screen-reader use was not tested).

## Not tested
- Real restaurant data and real kitchen timings (history is simulated).
- Load beyond small bursts (10 simultaneous orders): no sustained load test was run on the 2 vCPU VPS.
- Browsers other than Chrome/Chromium (no Safari/iOS run, although the guest page targets phones).
- Disaster recovery (there is no backup to restore yet).
