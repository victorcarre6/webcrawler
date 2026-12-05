# AGENTS.md — Webcrawler

Instructions for coding agents (Codex, Claude Code, …) that adapt or extend this repository. `CLAUDE.md` imports this file.

**If `AGENTS.local.md` exists at the repository root, read it first and follow it**: it describes one actual installation (deploy target, host commands, local notes) and wins over this file. It is git-ignored (`*.local.*`), like `.env`; never commit it or copy its content into a versioned file.

## Project

Self-hosted web research stack behind a single Nginx gateway: Firecrawl (scrape, crawl) at a pinned release, SearXNG (metasearch), an Ollama server reached over the network (summaries), the `web/` interface (React + Node orchestration backend) and an HTTP MCP server (`mcp/`) for agents. `playwright-service` and `nuq-postgres` are built from the Firecrawl repository at the pinned commit (git build contexts in `compose.yaml`).

## Layout

- `compose.yaml`, `nginx.conf`, `searxng/settings.yml`, `rabbitmq.conf`: the stack. `nginx.conf` is a template: the gateway renders `LAN_CIDR` into it at start.
- `web/`: interface; `web/server/server.js` orchestrates SearXNG, Firecrawl and Ollama behind `/recherche/api`.
- `mcp/`: MCP server wrapping that API (tools `web_search`, `read_page`, `crawl_site`, `summarize`, `check_services`).
- `tests/tdd/`: fast tests on mocked upstreams; `tests/tnr/`: non-regression on the fictitious sample in `data/tnr/`.
- `scripts/capture.py`, `fixtures/demo-search.json`: replayable screenshots in `docs/screenshots/`, on the TNR mock upstream with fictitious data.
- `docs/wiki/`: the canonical project wiki (OKF, English, generic). Read the relevant pages before a change; record durable knowledge there after it.
- `lab/` (optional, git-ignored): local notes and tooling of one setup; never required to build or test.

## Configuration

- `.env`, copied from `.env.example`, holds every host value: gateway bind address, LAN subnet, Ollama URL and model, optional home link, secrets. `start.sh` generates the missing secrets; Compose refuses to start when a required value is missing.
- `rsync.local.env`, copied from `rsync.local.env.example`, holds the deploy target of `rsync.sh`.

## Commands

```bash
cp .env.example .env                  # then fill in the host values
./start.sh                            # secrets, build, start
make test                             # tests/tdd/, killed past a measured time budget (needs node and uv)
make tnr                              # tests/tnr/: sample fingerprints vs frozen references
make tnr-refs                         # regenerate the references: explicit only, never to make a change pass
TNR_LATENCE=1 make tnr                # also check latency against the machine reference
cd web && npm ci && npm run lint && npm run build
node web/contrast.mjs web/src/theme.css   # WCAG contrast of the theme tokens
$PLAYWRIGHT_VENV/bin/python scripts/capture.py   # screenshots, Playwright + Chromium in a dedicated venv
./rsync.sh -n --itemize-changes       # deploy dry run, then ./rsync.sh
```

Activating a change on the host: `nginx.conf` → `docker compose restart gateway` (a reload does not re-render the template); `web/` → `docker compose up -d --build recherche`; `mcp/` → `docker compose up -d --no-deps --build mcp`. Rebuilding or restarting services on a host is the maintainer's call: give the command, do not run it unasked.

## Data rules

- Test and demo data are fictitious or public only: `data/tnr/generate.py` (fixed seed) generates the cases, `data/tnr/` holds the versioned sample, `fixtures/` the screenshot data. Never put real data there.
- Never write a host name, IP address, private path or credential into a versioned file: use `.env` or a `*.local.*` file. Code defaults are Compose service names (`http://searxng:8080`, `http://api:3002`, `http://ollama:11434`).

## Working rules

- Read the existing code and the relevant wiki pages before changing anything; state the assumptions that change the solution; ask when an ambiguity blocks.
- Define an observable result; for several steps, a short plan with one check per step.
- Minimal change: no speculative feature, no single-use abstraction, no adjacent refactor. Every changed line traces back to the request.
- A behaviour change starts with a test in `tests/tdd/`; run `make test` and `make tnr` (plus lint and build for `web/`) before calling it done.
- Report the checks actually run and their limits; never invent a measurement.

## Code style

- Follow the existing style. One intent per line, named intermediate values, no repeated sub-expression.
- A helper only when it has at least two callers; no boolean parameter that switches between two behaviours.
- Logical blocks separated by a blank line and a short lower-case comment; no comment on a trivial body. Open questions as explicit `TODO:`.
- Logs: build the message in a variable, then pass it to the call.
