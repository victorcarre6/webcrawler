# Webcrawler — MCP server

Exposes the research stack to an agent: web search, a page as Markdown, a site crawl and a summary by the local model. It runs as the `mcp` service of the stack, served by the gateway at `/mcp` behind the same LAN allowlist.

## Tools

| Tool | Role |
|---|---|
| `web_search` | results with title, URL, engine and snippet; categories `general`, `news`, `images`, `videos`, `science`, `it` |
| `read_page` | one page as Markdown, clipped to the requested budget (default 6 000 characters, 200–40 000) |
| `crawl_site` | 1–100 pages of a site; the asynchronous crawl is followed to its end (polled every 5 s, 900 s at most) |
| `summarize` | reads 1–10 pages, then answers with cited sources `[1]` |
| `check_services` | state of SearXNG, Firecrawl and Ollama |

The server absorbs three rough edges of the raw API: crawls are followed to completion, the streamed summary is collected into one answer, and Markdown is clipped to an explicit budget (a single page can exceed several hundred thousand characters).

## Register it with an agent

```bash
claude mcp add --transport http webcrawler http://<gateway>/mcp
```

Any MCP client that speaks the HTTP transport takes the same URL. There is no token: the stack filters on the connection address.

## Health

```bash
curl --fail http://<gateway>/mcp/health
```

The probe returns the upstream state, the model name, `"mcp": true` and the number of tools. It is open to any origin, while `/mcp` stays filtered. With Ollama down the probe reports `"ollama": false`; when the research backend itself is unreachable it answers `503` with every service at `false` and an `error` field.

## stdio variant

The same server can run next to an agent, with the same tools:

```bash
uv sync
MCP_TRANSPORT=stdio WEBCRAWLER_URL=http://<gateway>/recherche uv run server.py
claude mcp add webcrawler -- uv run --directory /path/to/webcrawler/mcp server.py
```

## Configuration

| Variable | Default | Role |
|---|---|---|
| `WEBCRAWLER_URL` | `http://localhost:3002/recherche` | research backend to call; `http://recherche:8080` inside the stack |
| `MCP_TRANSPORT` | `http` | `stdio` for the on-demand mode |
| `MCP_HOST`, `MCP_PORT`, `MCP_PATH` | `0.0.0.0`, `8000`, `/mcp` | HTTP transport |

## Limits

Reading is serialised (one NuQ worker, one Playwright page): ten pages take more than a minute. Plan timeouts on the agent side rather than parallel calls, which queue anyway. `summarize` needs the Ollama server; when it is down, `check_services` says so and the other tools keep working.

Tests live at the repository root (`make test`, `make tnr`); see [the root instructions](../AGENTS.md) and the [MCP server page](../docs/wiki/components/mcp-server.md) of the wiki.
