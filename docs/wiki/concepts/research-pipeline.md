---
type: concept
title: Research pipeline
description: "Search, harvest and summary: the three steps behind /recherche/api, their bounds and their failure modes."
tags: [pipeline, searxng, firecrawl, ollama, api]
sources:
  - id: s1
    resource: web/server/server.js
  - id: s2
    resource: web/src/hooks/usePipeline.ts
  - id: s3
    resource: web/src/lib/api.ts
generated:
  by: webcrawler maintainers
  at: 2026-12-05T12:10:00+01:00
status: draft
---

# Steps
1. **Search**: `GET /api/search` asks SearXNG for JSON results. The category falls back to `general` when unknown, `limit` is clamped to 1–50, `include`/`exclude` filter by host, results without a URL are dropped and suggestions are cut to six[^s1].
2. **Harvest**: the interface reads each result in turn: one page with `POST /api/read` (Firecrawl `/v2/scrape`, main content only, Markdown), or a whole site with `POST /api/crawl` then `GET /api/crawl/:id` when *Deep crawl* is ticked (pages 1–200, discovery depth 1–5). A failing page or site does not stop the harvest[^s1][^s2].
3. **Summary**: `POST /api/summarize` streams an answer from Ollama (`/api/chat`, `think: false`, `num_ctx` from `OLLAMA_NUM_CTX`). The prompt asks for numbered citations `[1]`, `[2]` and for an explicit "cannot answer" instead of a guess. The interface runs it at the end of each harvest when Ollama is reachable, and again on demand (*Refaire*) after the user changes the kept sources; with Ollama down, the harvest ends without a summary[^s1][^s2].

# Bounds
- `SUMMARY_MAX_SOURCES` (default 20) sources at most; `SUMMARY_MAX_CHARS` (default 40 000) characters of context, split evenly between them. When sources are dropped, the stream starts with a notice saying how many[^s1].
- Timeouts: 20 s for SearXNG, 120 s for a page, 600 s for a summary[^s1].

# Health
`GET /api/health` probes SearXNG (`/healthz`), Firecrawl (`/v0/health/readiness`) and Ollama (`/api/tags`) with a 4 s timeout and reports the model name. Ollama down only disables the summary: search and harvest keep working[^s1].

# Client contract
`web/src/lib/api.ts` calls these routes with relative URLs (`api/search`, …), so the interface works under any base path the gateway gives it[^s3].

[^s1]: `web/server/server.js`: constants at the top, `search`, `scrape`, `startCrawl`, `summarize`, `probe`.
[^s2]: `web/src/hooks/usePipeline.ts`: `run`, `harvestSite`, `harvestPage`, `resummarize`.
[^s3]: `web/src/lib/api.ts`.
