# AGENTS.md — Webcrawler MCP server

This folder is the MCP server of the stack (Compose service `mcp`, HTTP transport; `MCP_TRANSPORT=stdio` for a local client). It wraps the API of `web/server/server.js` (`WEBCRAWLER_URL` + `/api`). The repository rules apply: see [the root instructions](../AGENTS.md), and `../AGENTS.local.md` first if it exists.

- Tests live at the repository root: `make test` (`tests/tdd/test_mcp.py`) and `make tnr`.
- Activate a change with `docker compose up -d --no-deps --build mcp`; that is the maintainer's call.
