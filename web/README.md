# Webcrawler — interface and research backend

The `recherche` service of the stack: a React interface and a dependency-free Node backend in one container. The backend chains search (SearXNG), page reading and crawling (Firecrawl) and a streamed summary (Ollama); the interface drives that pipeline from one search box.

## Development

```bash
npm ci
npm run serve   # Node backend on :8080
npm run dev     # Vite on :5173, /api proxied to :8080
```

The backend reads `SEARXNG_URL`, `FIRECRAWL_URL`, `OLLAMA_URL`, `OLLAMA_MODEL`, and the bounds of what is sent to the model: `OLLAMA_NUM_CTX` (16 384), `SUMMARY_MAX_SOURCES` (20), `SUMMARY_MAX_CHARS` (40 000). Defaults are the Compose service names; in development, point the first three at reachable services.

## Backend

`server/server.js` uses the Node standard library only. It serves the built files and these routes:

| Route | Role |
|---|---|
| `GET /api/health` | state of SearXNG, Firecrawl and Ollama, and the model name |
| `GET /api/search` | SearXNG search: category, time range, language, kept or excluded domains |
| `POST /api/read` | one page as Markdown through Firecrawl |
| `POST /api/crawl` | starts a site crawl; `GET /api/crawl/:id` follows it |
| `POST /api/summarize` | streamed summary by Ollama, sources cited `[1]`, `[2]` |

Search goes to SearXNG directly because self-hosted Firecrawl cannot route search categories per request. The context sent to the model is bounded before sending; dropped sources are announced at the top of the stream. Details: [research pipeline](../docs/wiki/concepts/research-pipeline.md).

## Frontend

React, Vite and Tailwind, with the light and dark tokens of `src/theme.css`. `src/hooks/usePipeline.ts` holds the sequence (search, harvest one page at a time, summary), progress, cancel and the exclusion of a source by its original result. `react-markdown` with `remark-gfm` renders summaries and pages without interpreting raw HTML: that Markdown comes from third-party pages and a model.

The interface is built with the base path `/recherche/`, which the gateway strips before the backend. `VITE_HOME_URL`, a build argument, adds an optional home button to the header.

## Checks

```bash
npm run lint
npm run build
node contrast.mjs src/theme.css
```

`tsc -b` is incremental: after an unexplained failure in a container, remove `node_modules/.tmp` and `dist` before concluding that the local build passes.
