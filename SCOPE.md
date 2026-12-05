# Scope

## 1. The problem

The brief describes Iranian cafes and restaurants whose work is split across printed menus, POS terminals, paper order slips, messaging apps, separate payment steps and manual reports. In a busy service that split costs money at one point in particular: **the order handoff**.

- The guest waits to catch a waiter, then waits again to order. At peak times this is the longest wait of the visit.
- The waiter writes the order on paper and walks it to the kitchen. Handwriting, abbreviations and "no onions" get lost or misread.
- The kitchen has no reliable queue. Tickets pile up on a rail, and nobody knows how long each one will take.
- When a dish runs out, the floor learns about it only after a guest has ordered it.
- Guests keep asking "how long?" and the honest answer is a guess.
- At the end of the day the owner has a till total, but no record of what was ordered, when, or how long it took. That makes "manual reporting" both manual and unreliable.

Each of these comes from the same gap: **the order never becomes data**. Once it does, menus, kitchen flow, payment status and reporting all become possible.

**These are hypotheses, not findings.** They come from the brief and from how restaurants generally work. No waiters, cooks, cashiers or owners were interviewed for this assessment, and no real order data was available. Stated as hypotheses to test:

| # | Hypothesis | How we would test it |
|---|---|---|
| H1 | At peak times, orders are lost or misread between the floor, the kitchen and the till | Shadow two services; count orders re-made, sent back or missing from the bill |
| H2 | Guests in Iranian cafes will order from their own phone if it is faster than waiting | Share of orders placed by QR vs. by a waiter in the first month |
| H3 | Some guests will still prefer to order through a waiter (older guests, large groups, regulars) | Same metric; interviews with waiters. This is why waiters can also enter orders |
| H4 | "How long?" is a frequent question, and a better estimate reduces complaints | Live ETA accuracy (already measured on the Insights page) and count of "where is my food" calls |
| H5 | Owners would pay for a reliable record of what was ordered and how long it took | Pricing interviews with 10 owners before building more reporting |

The product is built so that each hypothesis can be checked from its own data once it runs in a real restaurant.

## 2. Product vision

> Every order in the restaurant is captured digitally at the table, flows through the kitchen as a live ticket, and is settled and recorded, giving guests a reliable wait time and owners a true picture of their service.

**Value proposition**
- *Guest:* order when ready, in Persian or English, without waiting for a waiter, and see an honest ETA.
- *Waiter:* no transcription. One board shows what is new, cooking, ready and still unpaid.
- *Kitchen:* a clean queue with readable tickets, timing for each ticket, and a one-tap sold-out switch.
- *Owner/manager:* menu, prices and tables in one place, plus real numbers on revenue, orders, top dishes and how accurate the kitchen's promises are.

## 3. Target users and roles

| User | Account | Responsibilities in the product |
|---|---|---|
| Guest | none (table QR + device secret) | browse, order, track, cancel before confirmation, call waiter, ask for bill |
| Waiter | `waiter` | take an order at the table for guests who don't use the QR code, change an order before the kitchen starts, accept/cancel new orders, serve, take payment (cash/card), resolve service calls |
| Cashier | `cashier` | see every table waiting to pay, show or print the bill, record payment (cash/card). Nothing else |
| Kitchen | `kitchen` | start cooking, mark ready, mark dishes sold out / back |
| Manager | `manager` | everything a waiter, cashier and kitchen can do, plus menu prices/prep times, tables and QR codes, insights, retraining the model, cancelling food already cooking |
| Owner | `owner` | same as manager (kept separate so the two can diverge later, e.g. billing and staff management) |

## 4. Product directions considered

| Direction | Value | Why not chosen (for this assessment) |
|---|---|---|
| **QR ordering + order lifecycle (chosen)** | Removes the paper handoff. Creates the order data that everything else needs | — |
| Full POS replacement | High, but sold against entrenched local POS vendors | Too large to finish properly. Fiscal, tax-terminal and bank-POS integrations can't be built or tested here |
| Online payments | Removes the "bring the bill" wait | Needs a licensed Iranian payment gateway (Shaparak PSP) and merchant contracts. Recording cash/card-POS payment covers the workflow without pretending |
| Reporting dashboard alone | Owners ask for it | Without digital orders there is nothing trustworthy to report. Reporting is included here as a by-product of the workflow |
| AI menu digitisation (photo → menu) | Fast onboarding | One-off value, and it needs an external LLM/vision API. The product owner ruled out external AI at runtime |
| Messaging-app ordering bot | Uses an app guests already have | Depends on third-party platforms that are filtered or unstable in Iran. No control over UX or data |
| Inventory / demand forecasting | Reduces waste | Needs inventory and recipe data that doesn't exist yet. A natural *next* step after order capture |

The brief says to prefer *one workflow finished and defensible* over several half-built. Order capture → kitchen → table → payment is the workflow with the most business value, and every other direction above depends on it.

## 5. AI capability: why prep-time prediction

Guests and staff both need an answer to "how long?", and the answer depends on things the menu card can't know: how busy the kitchen is right now, how big the ticket is, rush hour and the weekend. Every completed order yields a labelled example for free (minutes from *accepted* to *ready*). So the restaurant's own history can teach a model without any external service. AI_USAGE.md covers the model, its validation and its fallback.

## 6. Included features

**Guest (no login)**
- Table QR → restaurant-branded landing and menu, Persian (RTL, default) and English (LTR), prices in toman
- Category navigation, dish photos, descriptions, prep time, sold-out state
- Basket with quantities, an order note, a live ETA quote (model or labelled baseline) and the total
- Idempotent "place order": a double-tap or retry never creates two orders
- Live order tracker (placed → confirmed → cooking → ready → served → paid) pushed by the server
- Cancel own order while still *placed*. "Call waiter" and "ask for the bill" (one open request per table and kind)

**Staff**
- Sign in / sign out, role-aware navigation
- **Floor** (waiter, manager, owner): columns New / In the kitchen / Ready to serve / At the table; accept, cancel with reason, served, take payment (cash or card POS) from the bill; service-call banner with "done"
- **New order at the table** (waiter, manager, owner): pick a table (with how many orders are open at each), pick dishes by category, add a note, send. The order goes straight to the kitchen, because the waiter is the human who confirms it. Marked "Taken by waiter"
- **Change an order** (waiter, manager, owner) while it is *placed* or *accepted*: add, remove or change quantities. Kept dishes keep the price they were ordered at; added dishes take today's price. Locked once the kitchen starts cooking. Two waiters changing the same order at once: one wins, the other is told and sees the latest version
- **Checkout** (cashier, manager, owner): tables waiting to pay with their totals, the bill for each order (from the order's own prices), print, record cash or card
- **Kitchen** (kitchen, manager, owner): Waiting to start / On the pass; start cooking, mark ready; per-ticket progress against the ML ETA
- **Menu** (all staff read; kitchen may toggle availability only; manager and owner may change price and prep time)
- **Tables** (manager, owner): QR code for each table (SVG), open the table page, replace a leaked code (the old link stops working immediately)
- **Insights** (manager, owner): today's revenue, orders, in progress and average prep time; 14-day revenue; orders by hour; top dishes; prep-time model card (held-out MAE vs. baseline, live accuracy over the last 7 days, % within the promised range, training history, retrain now)
- Everything updates live across screens (Server-Sent Events)

**Platform**
- Multi-tenant: two demo restaurants with separate staff, menus, tables, orders and models
- Server-side RBAC on every route and every order transition
- Tenant isolation enforced by PostgreSQL Row-Level Security, plus composite foreign keys
- Concurrency control: optimistic locking on orders and menu items, row-locked daily order numbers, idempotency keys, `FOR SHARE` on menu rows while ordering, a partial unique index for open service calls
- Full audit trail of order events (who, from, to, when, reason)
- Licensed font delivered as a subset WOFF2 to our own pages only (direct download and hotlinking refused)
- Rate limits, CSRF origin check, security headers (CSP, HSTS, frame-ancestors none), HTTPS redirect, secrets kept out of logs
- Reproducible seed: 2 restaurants, 27 dishes, 20 tables, 10 staff, 45 days of simulated history, trained models

## 7. Primary workflow (the one that must never break)

1. Guest scans the table QR, opens the menu, adds dishes and sees an ETA.
2. Guest places the order. It appears on the floor at once, and the guest sees "placed".
3. Waiter accepts. The ETA is re-estimated at this moment, the kitchen sees the ticket, and the guest sees "confirmed" with minutes to go.
4. Kitchen starts cooking, then marks ready. The guest sees each step, and the waiter sees it in "Ready to serve".
5. Waiter marks it served, then takes payment by cash or card. The order leaves the board and the guest sees "paid".
6. The completed order becomes a training example. After 25 new ones the model retrains automatically, and it is activated only if it beats the baseline.

**Second path: the waiter takes the order.** For guests who don't scan the code, the waiter picks the table and the dishes on the Floor screen and sends it. It starts at step 3 (confirmed), and the rest is the same. A cashier can settle step 5 from the Checkout screen.

## 8. Acceptance criteria

Each criterion has an automated check. TESTING.md maps the checks to tests.

| # | Criterion |
|---|---|
| A1 | A guest can complete steps 1–5 with no account, and every party sees each change without reloading |
| A2 | Prices and totals come only from the database. A client-sent price is ignored |
| A3 | The same order submitted twice (double tap, retry, two simultaneous requests) creates exactly one order |
| A4 | Two staff acting on the same order at once: exactly one succeeds. The other gets HTTP 409 with the current state, and the UI says so |
| A5 | 10 simultaneous orders receive 10 unique, gap-free order numbers |
| A6 | A dish marked sold out cannot be ordered, even from a stale menu |
| A7 | Each role can do only its own moves (e.g. kitchen cannot accept or serve; waiter cannot cook; only leads cancel food in preparation; a guest cancels only before acceptance) |
| A8 | Waiter and kitchen cannot read insights, tables or QR codes, or change prices |
| A9 | Staff of restaurant A can't read or change anything of restaurant B, and the database itself enforces this for the app's role |
| A10 | A guest device sees and cancels only its own orders |
| A11 | Every quoted ETA is either from an active model that beat the baseline on held-out recent orders, or is labelled as the baseline |
| A12 | Wrong password and unknown email look identical. Login is rate limited, and spoofing `X-Forwarded-For` doesn't bypass it |
| A13 | The deployed site is HTTPS-only, with HTTP redirected |
| A14 | The whole UI works in Persian (RTL) and English (LTR), on desktop and phone |
| A15 | A waiter can enter an order for a table; it is priced by the server, goes straight to the kitchen, is idempotent, and only floor staff can do it |
| A16 | An order can be changed only before cooking starts and only by floor staff; two simultaneous changes never overwrite each other silently (one gets 409 with the latest order); kept lines keep their original price |
| A17 | A cashier can only see bills and take payment; a bill is built from the order's own prices, and another restaurant's bill is not visible |

## 9. Explicitly out of scope

- Online card payment, a bank gateway, fiscal/tax terminal integration (payment is *recorded*, not processed)
- Self-service restaurant signup, billing, and staff management screens (tenants and staff come from the seed or SQL)
- Creating or deleting dishes, categories and tables in the UI (only price, prep time and availability are editable)
- Inventory, recipes, purchasing, loyalty, reservations, delivery
- Splitting a bill, merging tables, moving an order to another table
- Push notifications, native apps, printers / kitchen display hardware
- Password reset, 2FA, staff invitations

## 10. Known limitations

- **Order history is simulated.** The two restaurants are fictional. Their 45 days of history were generated by a process that uses the same factors the model uses (ticket size, kitchen load, rush hour, weekend). So the model's 1.7–2.0-minute error against a 8.4–10.7-minute baseline is the *best case*. Real kitchens are noisier, and the real gain is unknown until the model runs on real data. The live-accuracy panel exists to measure exactly that.
- Guest identity is "has the table QR plus a device secret". A photographed QR code allows ordering from outside the restaurant until a manager replaces the code. Rate limits and the waiter's *accept* step are the mitigation.
- Single VPS, single app instance, and no automated database backups yet (see HANDOVER.md).
- Expired session rows are never deleted. Harmless at demo scale, but they need a periodic cleanup.
- Only the main UI strings are translated. Dish data is bilingual because the seed provides both languages; a restaurant entering only Persian names would show Persian in English mode.
