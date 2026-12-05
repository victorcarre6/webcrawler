# Webcrawler

A **self-hosted web research stack**: one search box that queries the web through **SearXNG**, reads the result pages as Markdown with **Firecrawl**, and writes a cited summary with a local **Ollama** model. An HTTP **MCP server** exposes the same pipeline to coding agents.

Everything runs on your own hosts: searches go out through your SearXNG instance, pages are fetched by your Firecrawl, summaries come from your Ollama server, and no third-party API key is needed. The repository holds no real data: tests, demo and screenshots use fictitious content.

![Results and summary](docs/screenshots/results-dark.png)

---

## Infrastructure

- **To run it**: Docker with Compose v2, on one host that publishes a single port; an **Ollama** server reachable from that host, with a chat model pulled.
- **To build and test it**: Node.js 22 and npm, Python 3.11+ with [uv](https://docs.astral.sh/uv/), GNU `make` and `timeout` (coreutils). No Docker, network or model needed for the tests.
- **To regenerate the screenshots** (optional): Python 3 and Playwright with its Chromium, in a dedicated virtualenv.

```bash
cp .env.example .env      # then set GATEWAY_BIND, LAN_CIDR, OLLAMA_URL (and OLLAMA_MODEL)
./start.sh                # generates the missing secrets, builds, starts and waits for health
```

Open `http://<GATEWAY_BIND>/recherche/`. The Firecrawl API answers at the root of the same address and the MCP server at `/mcp`. The gateway only accepts clients from `LAN_CIDR`; the health probes (`/v0/health/readiness`, `/recherche/api/health`, `/mcp/health`) are open. Compose refuses to start while a required value of `.env` is missing.

To try the interface without the stack, run `$PLAYWRIGHT_VENV/bin/python scripts/capture.py`: it serves the real backend on a simulated upstream fed with `fixtures/demo-search.json`.

### Upstream dependencies

The stack pulls or builds these projects; their code is not part of this repository and keeps its own license.

| Project | Version used | License | Role |
|---|---|---|---|
| [Firecrawl](https://github.com/firecrawl/firecrawl) | v2.11.162 (image pinned by digest; `playwright-service` and `nuq-postgres` built from the matching commit) | AGPL-3.0 | scrape and crawl, Markdown output |
| [SearXNG](https://github.com/searxng/searxng) | `searxng/searxng` image pinned by digest | AGPL-3.0 | metasearch, JSON results |
| [Ollama](https://github.com/ollama/ollama) | external server, any recent version | MIT | summaries (and Firecrawl's LLM calls through its OpenAI-compatible API) |
| [nginx](https://nginx.org), [Redis](https://redis.io), [RabbitMQ](https://www.rabbitmq.com) | 1.28, 7.4, 3.13 (images pinned by digest) | BSD-2-Clause, RSALv2/SSPLv1, MPL-2.0 | gateway, cache, queues |

---

## Logic

Three layers: the Compose stack, the research backend and interface, and the MCP server.

**Stack (`compose.yaml`, `nginx.conf`)**

- `gateway`: Nginx, the only published port. `nginx.conf` is a template: `LAN_CIDR` is rendered into it at start.
- `api`, `playwright-service`, `nuq-postgres`, `redis`, `rabbitmq`: self-hosted Firecrawl; its LLM calls go to Ollama through `OPENAI_BASE_URL`.
- `searxng`: metasearch with the settings in `searxng/settings.yml`.

**Research backend and interface (`web/`)**

- `web/server/server.js`: dependency-free Node server. It serves the built interface and the `/api` routes: `search` (SearXNG), `read` and `crawl` (Firecrawl), `summarize` (Ollama, streamed, sources cited `[1]`), `health`.
- `web/src/hooks/usePipeline.ts`: search → harvest one page at a time → summary, with progress, cancel and per-source exclusion.
- `web/src/`: React + Vite interface; the summary and the pages are rendered as Markdown, never as raw HTML.

**MCP server (`mcp/server.py`)**

- FastMCP over HTTP (or stdio): `web_search`, `read_page`, `crawl_site`, `summarize`, `check_services`. It calls the backend's `/api`, follows crawls to completion and clips pages to a character budget.

The pipeline, its bounds and its failure modes are described in [docs/wiki/concepts/research-pipeline.md](docs/wiki/concepts/research-pipeline.md).

---

## Diagrams

**Network**: one published port; Ollama lives outside the stack.

```mermaid
flowchart LR
  user([Browser]) -- "/recherche/" --> gateway["gateway<br/>nginx, LAN only"]
  agent([MCP client]) -- "/mcp" --> gateway
  client([API client]) -- "/v2/..." --> gateway
  gateway --> recherche["recherche<br/>interface + Node API :8080"]
  gateway --> mcp["mcp<br/>FastMCP :8000"]
  gateway --> api["api<br/>Firecrawl :3002"]
  mcp --> recherche
  recherche --> searxng["searxng :8080"]
  recherche --> api
  api --> playwright["playwright-service"]
  api --> queues["redis, rabbitmq,<br/>nuq-postgres"]
  api --> searxng
  recherche -- "/api/chat" --> ollama[("Ollama server<br/>OLLAMA_URL")]
  api -- "OpenAI-compatible /v1" --> ollama
  searxng --> web(("the web"))
  playwright --> web
```

**Flow**: from a question to a cited summary.

```mermaid
flowchart LR
  query["question"] --> search["GET /api/search<br/>SearXNG"]
  search --> results["results<br/>filtered by host"]
  results --> harvest{"deep crawl?"}
  harvest -- "no" --> read["POST /api/read<br/>one page per result"]
  harvest -- "yes" --> crawl["POST /api/crawl<br/>pages per site"]
  read --> pages["Markdown pages"]
  crawl --> pages
  pages --> keep["sources kept<br/>by the user"]
  keep --> summary["POST /api/summarize<br/>Ollama, streamed"]
  summary --> answer["summary with [n] citations"]
```

**Tree**: the repository.

```mermaid
flowchart TD
  root["webcrawler/"] --> stack["compose.yaml, nginx.conf,<br/>.env.example, start.sh, rsync.sh"]
  root --> searx["searxng/<br/>settings.yml"]
  root --> webdir["web/"]
  root --> mcpdir["mcp/<br/>server.py, Dockerfile"]
  root --> tests["tests/"]
  root --> data["data/tnr/<br/>fictitious sample + frozen refs"]
  root --> docs["docs/"]
  root --> scripts["scripts/<br/>capture.py"]
  root --> fixtures["fixtures/<br/>demo search"]
  webdir --> server["server/<br/>Node API"]
  webdir --> src["src/<br/>React interface"]
  tests --> tdd["tdd/<br/>fast, mocked"]
  tests --> tnr["tnr/<br/>non-regression"]
  docs --> wiki["wiki/<br/>canonical project wiki"]
  docs --> shots["screenshots/"]
```

---

## Tests

```bash
make test                                   # tests/tdd/: server.js and MCP tools on mocked upstreams, under a time budget
make tnr                                    # tests/tnr/: 48 fictitious cases vs frozen fingerprints, planted regressions caught
cd web && npm ci && npm run lint && npm run build
node web/contrast.mjs web/src/theme.css     # WCAG contrast of the theme tokens
```

- The tests run the real `server.js` and MCP tools against one simulated upstream (SearXNG, Firecrawl, Ollama): no Docker, network or model.
- All test data is fictitious: `data/tnr/generate.py` writes 240 cases with a fixed seed, `data/tnr/sample.py` draws the versioned 48-case sample.
- `make tnr-refs` regenerates the references, only after an intended and reviewed change of output.
- An optional latency check compares the current tree with a frozen baseline copied into `lab/tnr-baseline/` (`make tnr-latence`, then `make tnr-latence-ref` and `TNR_LATENCE=1 make tnr`).

Details: [docs/wiki/procedures/tests-and-non-regression.md](docs/wiki/procedures/tests-and-non-regression.md).

---

## Screenshots

Captured on `fixtures/demo-search.json` by `scripts/capture.py`, in dark and light themes ([procedure](docs/wiki/procedures/capture-screenshots.md)). The interface labels are in French.

| Results and summary | Reader |
|---|---|
| ![Results](docs/screenshots/results-dark.png) | ![Reader](docs/screenshots/reader-dark.png) |
| **Empty** | **Light theme** |
| ![Empty](docs/screenshots/empty-dark.png) | ![Results, light](docs/screenshots/results-light.png) |

Light theme: [empty](docs/screenshots/empty-light.png), [results](docs/screenshots/results-light.png), [reader](docs/screenshots/reader-light.png).

---

## Adapting it

- **Host, port and network**: `GATEWAY_BIND` and `LAN_CIDR` in `.env`; routes and access rules in `nginx.conf`.
- **LLM server or model**: `OLLAMA_URL` and `OLLAMA_MODEL` in `.env`; context bounds `OLLAMA_NUM_CTX`, `SUMMARY_MAX_SOURCES`, `SUMMARY_MAX_CHARS` are read by `web/server/server.js` (add them to the `recherche` environment in `compose.yaml`). Another OpenAI-compatible server needs a change of `summarize` in `web/server/server.js`, which speaks Ollama's `/api/chat`.
- **Search engines and categories**: `searxng/settings.yml`; the categories accepted by the API are listed in `web/server/server.js`.
- **Language**: the interface labels (`web/src/components/`) and the summary prompt (`SUMMARY_PROMPT` in `web/server/server.js`) are in French.
- **Theme**: tokens in `web/src/theme.css`; check contrast with `node web/contrast.mjs web/src/theme.css`.
- **Deployment**: `rsync.sh` mirrors the tree to the target in `rsync.local.env`; see [docs/wiki/procedures/deploy-and-activate.md](docs/wiki/procedures/deploy-and-activate.md) for the command that activates each kind of change.
- **Every change**: start with a test in `tests/tdd/`, run `make test`, `make tnr`, the lint and the build; rerun `scripts/capture.py` after a visible change.

Project knowledge for humans and coding agents: [docs/wiki/index.md](docs/wiki/index.md) and [AGENTS.md](AGENTS.md).

---

## Prompt after cloning

Run a coding agent at the repository root with:

```text
Read AGENTS.md and docs/wiki/index.md. Run make test and make tnr, then npm ci, npm run lint and npm run build in web/, and report the results. Then explain which values I must set in .env and which files I must change to run the stack on my own host, network and Ollama server, without editing anything yet.
```

---

## License

MIT — see [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
