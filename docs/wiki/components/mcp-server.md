---
type: component
title: MCP server
description: "FastMCP server that exposes the research pipeline to agents: five tools over HTTP, character budgets, crawl polling."
tags: [mcp, fastmcp, agents]
sources:
  - id: s1
    resource: mcp/server.py
  - id: s2
    resource: compose.yaml
  - id: s3
    resource: nginx.conf
generated:
  by: webcrawler maintainers
  at: 2026-12-05T12:10:00+01:00
status: draft
---

# Role
`mcp/server.py` wraps the `/api` routes of `web/server/server.js` (`WEBCRAWLER_URL` + `/api`), not the Firecrawl API: only the backend routes SearXNG categories and bounds the summary context[^s1].

# Tools
| Tool | Calls | Notes |
|---|---|---|
| `web_search` | `/api/search` | numbered text list: title, URL, engine and date, snippet |
| `read_page` | `/api/read` | page clipped to `max_chars` (default 6 000, 200–40 000) |
| `crawl_site` | `/api/crawl`, then `/api/crawl/:id` | 1–100 pages, depth 3, polled every 5 s for at most 900 s |
| `summarize` | `/api/read` per URL, then `/api/summarize` | 1–10 URLs; unreadable pages are skipped |
| `check_services` | `/api/health` | state of the three upstream services |

Character budgets keep tool results within an agent's context[^s1].

# Configuration
`MCP_TRANSPORT` (`http` by default, `stdio` for a local client), `MCP_HOST`, `MCP_PORT` (8000), `MCP_PATH` (`/mcp`), `WEBCRAWLER_URL` (default `http://localhost:3002/recherche`; `http://recherche:8080` inside the stack)[^s1][^s2].

# Access
The gateway serves it at `/mcp`, filtered like the rest; `/mcp/health` is open for probes. Register it with `claude mcp add --transport http webcrawler http://<gateway>/mcp`[^s3].

[^s1]: `mcp/server.py`: constants, `_clip`, tool functions.
[^s2]: `compose.yaml`, service `mcp`.
[^s3]: `nginx.conf`, `location = /mcp` and `/mcp/health`.
