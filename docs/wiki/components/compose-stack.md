---
type: component
title: Compose stack
description: "Services of compose.yaml, the single Nginx gateway, host values read from .env and the upstream build contexts pinned to a commit."
tags: [docker, compose, nginx, firecrawl, configuration]
sources:
  - id: s1
    resource: compose.yaml
  - id: s2
    resource: nginx.conf
  - id: s3
    resource: .env.example
  - id: s4
    resource: start.sh
generated:
  by: webcrawler maintainers
  at: 2026-12-05T12:10:00+01:00
status: draft
---

# Services
| Service | Role |
|---|---|
| `gateway` | Nginx, the only published port; LAN allowlist; routes `/recherche/`, `/mcp`, the Firecrawl API at `/` |
| `recherche` | `web/`: built interface and Node orchestration backend |
| `mcp` | MCP server for agents (`mcp/`) |
| `api` | Firecrawl at a pinned release and image digest |
| `playwright-service`, `nuq-postgres` | built from the Firecrawl repository at the pinned commit (git build contexts) |
| `searxng`, `redis`, `rabbitmq` | metasearch, cache and queues; volumes under `data/` |

Ollama is not part of the stack: it is reached over the network, by `recherche` directly and by Firecrawl through its OpenAI-compatible API (`OPENAI_BASE_URL` = `OLLAMA_URL/v1`), since Firecrawl's summary and extraction calls use the `openai` provider[^s1].

# Gateway
- `nginx.conf` is mounted as a template: the official Nginx image renders it at start, and `NGINX_ENVSUBST_FILTER` limits the substitution to `LAN_CIDR`, so Nginx's own `$variables` stay intact. A change is activated by restarting the gateway; `nginx -s reload` would re-read the old rendering[^s1][^s2].
- Access is filtered on the connection address (`allow 127.0.0.1`, `allow ${LAN_CIDR}`, `deny all`). Only the health probes `/v0/health/readiness`, `/recherche/api/health` and `/mcp/health` are open to any origin[^s2].
- `/favicon.ico` returns the interface icon, for dashboards that look for an icon at the root[^s2].

# Configuration
`.env`, copied from `.env.example`, holds every host value: `GATEWAY_BIND`, `LAN_CIDR`, `OLLAMA_URL` (required: Compose refuses to start without them), `OLLAMA_MODEL`, the optional `VITE_HOME_URL` build argument, and the secrets `POSTGRES_PASSWORD` and `SEARXNG_SECRET`, which `start.sh` generates when missing[^s3][^s4].

# Invariants
- One NuQ worker and one Playwright page: reading is serialised, a few seconds per page.
- A rebuild of `playwright-service` or `nuq-postgres` clones the Firecrawl repository: it needs network access to GitHub[^s1].

[^s1]: `compose.yaml`: services, `environment` of `api` and `gateway`, `build` contexts.
[^s2]: `nginx.conf`: `allow`/`deny` blocks and `location` entries.
[^s3]: `.env.example`.
[^s4]: `start.sh`, `ensure_secret`.
