# Resource capabilities

Everything listed here was checked in the development environment on 2026-12-04, not assumed. "Verified" means it was actually exercised.

## Development machine
| Resource | Verified | Notes |
|---|---|---|
| Apple M5, 24 GB RAM, macOS (Darwin 25.5) | yes (`sysctl`) | Enough to run Postgres, the app, Chrome-driven e2e tests and a small local model at once |
| Node 26.3, npm | yes | Project requires Node ≥ 22. The image uses Node 24 LTS |
| Docker Desktop | yes | Local Postgres (port 5434; 5433 is taken by another project) and amd64 image builds |
| Google Chrome | yes | Used by Playwright (`channel: chrome`) and for browser automation |
| ffmpeg | yes | Used to extract frames from the reference design video |
| GitHub CLI (`gh`) | installed, **auth not working** | `gh auth status` timed out on the keychain. The product owner must sign in before a repository can be created or pushed |

## AI resources
| Resource | Availability | Verified capability | Limits | Used for | Fallback |
|---|---|---|---|---|---|
| Claude Code (Anthropic) | available | code, reasoning, shell, SSH, browser automation | context window per session (project state is kept in a file between sessions) | all engineering and documentation | — |
| Local LLM: Ollama `gemma3:4b` (3.4 GB) | installed and listed | runs locally; quality not benchmarked for this project | 4B parameters: fine for short text, not for engineering | not used (nothing needed it) | — |
| Google AI Studio (browser, signed in) | reachable | **image generation blocked**: the account needs verification that only the owner can do | — | nothing | Gemini web app |
| Gemini web app (browser, signed in) | available | image generation from text prompts, verified by generating and downloading 30 images | per-account daily limits (not reached) | dish and landing photography | stock photography or none |
| OpenAI API | **not configured** (no key in the environment) | not tested | budget US $2, authorised by the product owner | not used, $0 spent | — |

No API key for any AI provider exists in the repository, the environment files or the deployed server.

## Runtime (production)
| Resource | Verified | Notes |
|---|---|---|
| VPS: Ubuntu 22.04, 2 vCPU, 1.9 GB RAM (~0.9 GB free before deploy), 11 GB free disk, Docker | yes (SSH) | Shared with other projects. Nothing listens on 80/443; other apps use their own cloudflared containers |
| Sofreh stack memory in use | yes (`docker stats`) | app ~115 MB / 400 MB limit, Postgres ~50 MB / 256 MB, cloudflared ~25 MB / 96 MB |
| Cloudflare zone `rastegari.site` | yes (API token from the owner, scoped to the needed permissions) | Tunnel created, `abrnoc.rastegari.site` CNAME → tunnel, HTTPS at the edge, static images cached at the edge |
| Network between dev machine and VPS | **unreliable** | Large uploads drop at around 46 MB. Images were sent in 8 MB chunks with checksums, and later fixes as thin layers (DECISIONS.md M7) |

## Budget and permissions
- OpenAI: US $2 cap, $0 used.
- No paid subscriptions, purchases or service activations were made. Cloudflare Tunnel is on the free plan.
- The Cloudflare token was given by the product owner for this deployment and is stored outside the repository (`~/.config/sofreh/`, mode 600). **The owner should revoke it now that the deployment is done**, as they planned.
- Nothing was submitted to the company's assessment platform. The submission is prepared for the product owner to send.
