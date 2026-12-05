# AI usage

This document has two parts:
1. **The AI capability inside the product**: the kitchen prep-time model.
2. **The AI tools used to build the product**, and what was reviewed by a human.

---

## Part 1: AI in the product: kitchen prep-time (ETA) model

### Why AI is needed here
"How long will my food take?" is the question guests ask most, and the kitchen's honest answer changes all evening. The menu card says the filet takes 20 minutes. On a Thursday at 21:00, with eight tickets on the rail and a table of six, it takes 35. The relationship between those factors and the real time differs per kitchen, and it drifts. A fixed rule can't capture that, but each restaurant's own history can: every order that goes *accepted → ready* is a labelled example produced at no cost.

### Was a deterministic solution considered?
Yes, and it is built in. The **baseline** is the deterministic rule a restaurant would use today: *the slowest dish's menu prep time*. The model must beat this baseline by at least 10% on held-out recent orders, or it is not activated and the baseline is used and labelled as such. On simulated data the baseline's error is 8–11 minutes because it ignores load. A hand-tuned rule ("+2 min per open ticket") could close part of that gap for one kitchen, but its constants would be wrong for the next kitchen and would go stale. Learning those constants per restaurant from its own data is the point of using ML here.

### What it receives (input features, captured at *acceptance*)
| Feature | Meaning |
|---|---|
| `maxPrep` | menu prep time of the slowest dish on the ticket |
| `extraPrep` | prep-minutes of the remaining work (Σ prep × qty − maxPrep) |
| `quantity` | number of plates |
| `openTickets` | orders already accepted/cooking in this restaurant at that moment |
| `peak` | 1 during lunch (12:30–15:00) or dinner (19:30–23:00) rush, restaurant local time |
| `weekend` | 1 on Thursday/Friday (the Iranian weekend) |

Features are frozen at the moment the waiter accepts, which is also the moment the kitchen commits. Using information from later would leak the answer into training.

### What it produces
- A point estimate in minutes (rounded to 0.5, clamped to 1–180).
- An uncertainty band from the 10th/90th percentile of held-out residuals ("24–29 min").
- Its source (`model` or `baseline`), which is shown to the guest and to staff ("ML" badge).
- For staff: a per-feature explanation, in minutes, for each order (`GET /api/orders/:id`).

### Where it shows up in the workflow
- **Guest basket:** a live quote before ordering ("Ready in about 24–29 min · estimated from this kitchen's real recent orders").
- **Guest tracker:** minutes to go after confirmation.
- **Kitchen and floor tickets:** a progress bar against the promised time, so a late ticket is visible.
- **Insights:** the model card with held-out error vs. baseline, live accuracy over the last 7 days, % of orders ready within the promised band, training history, and a "retrain now" button.

### Model and training
- Ridge regression (λ = 1) on standardised features, solved in closed form. It trains in a few milliseconds on the app server (`src/server/ml/eta.ts`).
- **Per tenant:** each restaurant trains only on its own orders (RLS ensures it can't read anyone else's).
- Minimum 40 completed orders. With less data it refuses to train and the baseline stays.
- **Chronological evaluation:** train on the older 80%, test on the most recent 20% (at least 10). A random split would leak future patterns into the past.
- **Activation gate:** a model goes live only if `MAE_model ≤ 0.9 × MAE_baseline` on that held-out set. Every attempt is stored (`eta_models`) with its metrics, active or not.
- **Retraining:** automatic after every 25 newly completed orders (in the background, after a ticket is marked ready), or on demand by a manager.

### How the output is validated
- **Offline:** held-out chronological MAE vs. baseline at every training run (shown in Insights).
- **Online:** "real accuracy, last 7 days" compares the promise made at acceptance with the actual ready time for every order quoted by the model, as MAE and as the % inside the band. This is the number that matters with real data.
- **Unit tests:** it learns kitchen load, beats the baseline, uses a chronological split, refuses too little data, refuses a model worse than the baseline, and clamps and bands predictions (`tests/unit/eta.test.ts`).
- **Integration tests:** ETA on the real order flow, manager retraining, fallback when no model is active (`tests/integration/workflow.test.ts`).

### Failures, unavailability, latency and cost
| Situation | Behaviour |
|---|---|
| New restaurant, < 40 orders | baseline, labelled "menu estimate" |
| Model trained but not better than baseline | stored for audit, not activated; baseline continues |
| Stored model parameters invalid or corrupt | rejected by a shape check, baseline is used |
| Prediction out of range | clamped to 1–180 min |
| Auto-retrain throws | logged, ordering is unaffected (it runs after the response) |
| "AI service unavailable" | there is no external service. Inference is a dot product in the same process: about microseconds, cost 0 |

### Limitations
- The demo history is simulated (DECISIONS.md M1), so the headline improvement is a best case.
- A linear model can't capture interactions such as "large tickets only slow down at rush hour". Gradient boosting would be the next step once there are months of real data.
- It predicts kitchen time from acceptance to ready, not the guest's total wait (placed → served). Both are shown in the tracker, but only the kitchen part is learned.

---

## Part 2: AI tools used to build the product

| Tool | Status | Role in this project |
|---|---|---|
| **Claude Code** (Anthropic, Claude Opus model) | used | Main engineering environment: product analysis, architecture, all application code, tests, debugging, deployment over SSH, documentation |
| **Gemini web app** (gemini.google.com, the product owner's signed-in browser session) | used | Generated the 30 food and landing images in `public/media/` |
| **Google AI Studio** | tried, blocked | Image generation required account verification that only the account holder can complete, so the work moved to the Gemini web app |
| **Local LLM** (Ollama, `gemma3:4b`, on an Apple M5 with 24 GB) | inspected, not used | Available. Not used: no task here suited a 4B model better than the main tool, and the product must not depend on any model at runtime |
| **OpenAI API** | not used | Authorised up to US $2. No key was created and nothing was spent ($0) |

Details: RESOURCE_CAPABILITIES.md. Image prompt examples: `PROJECT_AI_PROMPTS.md` (in the submission package).

### What was AI-generated
- **Source code, tests, SQL, Dockerfile and compose files, documentation:** written with Claude Code from the product owner's requirements, then iterated by running them.
- **Images:** generated by Gemini from prompts written for each dish (examples in PROJECT_AI_PROMPTS.md). A few were regenerated when the first result didn't match the dish (e.g. the burger and the smoothie).
- **Demo content:** restaurant names, staff names, dish names and descriptions in Persian and English, and prices. These are fictional, and prices are approximate.
- **Not AI-generated:** the reference design video, the IRANSansX font (licensed), and the product owner's decisions (FA/EN, no runtime AI dependency, visual direction, the domain).

### Human review and validation
Nothing was accepted because it "looked right". Generated work was checked against something executable:
- **Code:** typecheck, 97 unit and integration tests against a real PostgreSQL, 11 browser e2e tests plus a screen tour in Chrome, and a 50-scenario black-box suite run against the deployed site. Mutation check: the optimistic-lock conditions were deliberately broken to confirm the concurrency tests fail.
- **Security:** RBAC, tenant isolation (through the API and directly against the database role), CSRF, user enumeration, rate limits, and secrets in logs are all exercised by tests. Final testing against the live site found a real rate-limit bypass (forged `X-Forwarded-For`). It was fixed with regression tests (DECISIONS.md M5).
- **UI:** screenshots of every screen in both languages and on a phone viewport were reviewed (`tests/e2e/screens.spec.ts`). This caught English mode rendering Persian digits, which was fixed.
- **Images:** reviewed one by one for matching the dish, no text or logos, no people.
- **Product decisions** (scope, guest model, payment handling) were explained to the product owner, and the ones that were theirs to make were asked about rather than assumed.

### What review changed: concrete corrections
Being transparent means saying who did what. All code was written through Claude Code; the product owner's part was the requirements, reviewing what was built, rejecting what was wrong, and accepting what was right. No part is claimed as hand-written. These are real cases where generated work was wrong or not good enough and was changed after review or testing:

| What was generated | What was wrong | How it was caught | What changed |
|---|---|---|---|
| Proxy setting `trustProxy: true` | A forged `X-Forwarded-For` header reset the login rate limit | Black-box test suite against the live site | Trust exactly one hop; regression tests (DECISIONS.md M5) |
| Global rate limit | It counted static files, so a page that loaded many images got HTTP 429 | Using the page in the browser | Rate limit applies to `/api` only; integration test |
| English-mode font | Digits and `%` were drawn in Persian form | Screen tour screenshots | Separate Latin face with a `unicode-range` |
| Font delivery | The licensed font files could be downloaded directly | Product owner's review | Subset WOFF2 behind a route that refuses direct download |
| Gold-flake background | Drawn as a small 300×150 box in a corner | Product owner's visual review | Canvas sized to its container |
| Landing page visuals | Three versions (procedural 3D food, photo layers, video scrub) | Product owner rejected each as not good enough | Fourth version accepted, with realistic textures |
| Bill screen (Persian) | The `·` separator looks like the Persian zero `۰`, so "Table 7 · #1" read as a number | Screenshot review | Separators replaced with spacing |
| Order composer | The total and send button overlapped the note field | Screenshot review | Layout fixed before release |
| Scope after the first submission | Waiters could not enter orders, orders could not be changed, no cashier role, problems stated as facts | Product owner re-reviewed the product against the assessment's evaluation points | Added P8–P10 and T11 (DECISIONS.md) and the hypotheses in SCOPE.md §1 |

The concurrency rules were also checked by mutation: the version condition on status changes and on order edits was deliberately removed, and the race tests failed both times.

### Considerations
- No credentials were put in source, history or logs. The Cloudflare token was used only for the tunnel and DNS of this one subdomain, and is stored outside the repository.
- The product sends no data to any AI provider at runtime. Guest orders never leave the restaurant's own database.
