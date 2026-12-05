# Handover

## Status (2026-12-05)
| Area | State |
|---|---|
| Primary workflow (QR order → floor → kitchen → served → paid) | complete, tested, live |
| Waiter-entered orders, changing an order before cooking, cashier + bill | complete, tested, live (2026-12-05) |
| Multi-tenancy (RLS), RBAC, concurrency control | complete, tested locally and against the live site |
| AI prep-time model (train, gate, predict, explain, retrain, monitor) | complete, tested |
| Bilingual UI FA/EN, desktop and phone | complete, screen-reviewed |
| Deployment | live at **https://abrnoc.rastegari.site** (walkthrough videos at `/walkthrough`) |
| Tests | 97 unit + integration, 11 e2e + screen tour, 50 live scenarios: all passing (TESTING.md) |
| GitHub repository | https://github.com/HessamRastegari/sofreh (public) |
| Recorded walkthrough | English and Persian videos, plus a short video of the waiter, change and cashier features |

## Local setup
See README.md → "Local setup". In short: `npm ci && cp .env.example .env && docker compose up -d && npm run db:reset && npm run dev`.

## Production deployment

### Topology
```
Internet ──HTTPS──▶ Cloudflare (zone rastegari.site) ──Tunnel──▶ VPS <vps-host>
                                                                 └ compose project "sofreh" (network: internal, no host ports)
                                                                    ├ tunnel  cloudflare/cloudflared  → http://app:8080
                                                                    ├ app     sofreh-app:latest (Node 24, runs as user node)
                                                                    └ db      postgres:16-alpine, volume sofreh_pgdata
```
- Server directory: `/opt/sofreh/` (`docker-compose.yml` = `deploy/docker-compose.prod.yml`, plus `.env`, mode 600).
- Cloudflare: tunnel ingress `abrnoc.rastegari.site → http://app:8080`, a proxied CNAME to `<tunnel-id>.cfargotunnel.com`. The tunnel id and token are kept outside the repository.
- On boot the app runs pending migrations (`MIGRATE_ON_BOOT=true`) and seeds only if the database is empty (`SEED_IF_EMPTY=true`).

### Secrets (`/opt/sofreh/.env`, see `deploy/.env.example`)
`POSTGRES_PASSWORD`, `APP_DB_PASSWORD`, `SEED_DEMO_PASSWORD`, `PUBLIC_ORIGIN=https://abrnoc.rastegari.site`, `TUNNEL_TOKEN`. They were generated randomly at deploy time and never committed or printed. Rotating `APP_DB_PASSWORD` takes effect on the next app restart (the migrator re-applies the role password).

### Deploying a new version
```bash
# build (amd64) on a workstation
docker build --platform linux/amd64 -t sofreh-app:latest .
docker save sofreh-app:latest | gzip -1 > image.tar.gz
# the link to the VPS drops large uploads: send in chunks and verify
split -b 8m image.tar.gz part_ && rsync -z --partial part_* root@<vps-host>:/opt/sofreh/parts/
ssh root@<vps-host> 'cd /opt/sofreh && cat parts/part_* > image.tar.gz && sha256sum image.tar.gz'   # compare with local
ssh root@<vps-host> 'cd /opt/sofreh && docker tag sofreh-app:latest sofreh-app:prev; gunzip -c image.tar.gz | docker load && docker compose up -d && rm -rf parts image.tar.gz'
```
**Rollback:** `docker tag sofreh-app:prev sofreh-app:latest && docker compose up -d app`. Migrations are forward-only; write them to be backward compatible with the previous app version (004/005 only add a role value, two columns and two accounts, so the previous image still runs on the new schema).

**Before a deploy that migrates:** take a dump (`docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' | gzip > backups/<name>.sql.gz`). The 2026-12-05 deploy has one in `/opt/sofreh/backups/`.

**Run long steps on the server with `nohup`** (the SSH link drops). Don't use `pkill -f 'docker load'` over SSH: the pattern matches the SSH command itself and ends the session.

**Verify after every deploy:** `BASE_URL=https://abrnoc.rastegari.site npx tsx tests/smoke/live.smoke.ts`. It uses the demo accounts, cancels or settles every order it creates, and restores any menu change.

## Operational requirements
- **Memory:** about 190 MB total in normal use, with limits of 752 MB. The VPS has ~0.9 GB free.
- **Logs:** `docker compose logs -f app` (JSON via pino). Cookies, authorisation headers, guest secrets, passwords and QR tokens are redacted.
- **Health:** `GET /api/health` (also checks the database); the container has a Docker healthcheck.
- **Restarts:** every service has `restart: unless-stopped`.

## Known issues and risks
1. **No automated backups.** Add a nightly job, for example:
   `docker compose exec -T db pg_dump -U sofreh -Fc sofreh > /backup/sofreh-$(date +%F).dump`, then copy it off the server and test a restore monthly.
2. **Single instance.** A VPS or Docker outage stops ordering. Staff fall back to paper. There is no uptime alerting yet.
3. **Demo mode is on in production** (`DEMO_MODE=true`): `/api/demo` and the login page publish the demo password, by design for reviewers. Turn it off and reset passwords before any real restaurant uses the system.
4. **Static QR tokens** can be abused from a photo until replaced (DECISIONS.md M2).
5. **Expired sessions accumulate** in the `sessions` table. Add a periodic `DELETE FROM sessions WHERE expires_at < now()`.
6. **The current production image** is the full build of 2026-12-05 plus thin web-only layers (the walkthrough page and clock fix, and the login page's cashier tiles; DECISIONS.md M7).
7. **Old font URL in Cloudflare's cache.** Before the font was protected, `/fonts/licensed/IRANSansXFaNum-*.ttf` was cached at Cloudflare's edge (4 h TTL). The server no longer has the files, so the cached copy expires on its own. To remove it at once: Cloudflare dashboard → rastegari.site → Caching → Configuration → Custom Purge → both URLs. (The deploy token can't purge the cache.)
8. **Simulated history:** reseeding (`--reset`) regenerates fictional history and wipes real data. Never run it against a real restaurant's database.
9. **Walkthrough videos are not in git.** `public/media/walkthrough/*.mp4` (46 MB, web-encoded from the videos in `FINAL_SUBMISSION/05_RECORDED_WALKTHROUGH`) are gitignored to keep the repository small. A build from a fresh clone shows empty players on `/walkthrough` until the two files are put back (re-encode with `ffmpeg -crf 25 -movflags +faststart`).

## Maintenance guidance
- **Adding a tenant-owned table:** include `tenant_id`, add it to the RLS loop in a new migration (`ENABLE` + `FORCE` + policy), use composite foreign keys `(tenant_id, …)`, and access it only through `withTenant()`. Add an isolation test.
- **Adding an order state or a role:** change `src/shared/orderStateMachine.ts` (the single source of truth) and its unit test. Server and UI follow automatically.
- **Changing ETA features:** add them in `buildFeatures`, keep them computable at acceptance time (no leakage), and expect the first retrain to be gated against the baseline again.
- **Behind a different proxy setup:** set `TRUST_PROXY_HOPS` to the exact number of proxies in front of the app, never more.
- **Font files:** the image must contain `private-assets/fonts/*.woff2` (subset, see README → Fonts). Never put the original TTFs under `public/`, because everything there is served openly.
- **Dependencies:** `npm audit` and `npm outdated` monthly. Fastify, postgres.js and React carry the security weight.
