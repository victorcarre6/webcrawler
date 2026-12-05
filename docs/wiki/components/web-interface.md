---
type: component
title: Web interface
description: "React interface and Node backend of the recherche service: one container serving the built app and the /api routes."
tags: [react, vite, node, interface]
sources:
  - id: s1
    resource: web/vite.config.ts
  - id: s2
    resource: web/server/server.js
  - id: s3
    resource: web/src/App.tsx
  - id: s4
    resource: web/Dockerfile
  - id: s5
    resource: web/src/components/Header.tsx
generated:
  by: webcrawler maintainers
  at: 2026-12-05T12:10:00+01:00
status: draft
---

# Layout
- `web/src/`: React app built by Vite with the base path `/recherche/`; the gateway strips that prefix before the backend[^s1].
- `web/server/server.js`: plain `node:http` server, no framework. It serves `web/dist/` and the `/api` routes of the [research pipeline](/concepts/research-pipeline.md)[^s2].
- One screen: search bar and options, progress line, results with a *keep in summary* checkbox per source, summary panel, Markdown reader for a harvested page; the kept pages can be exported as JSON[^s3].

# Build
`web/Dockerfile` builds the app, then runs `server.js` on port 8080. `VITE_HOME_URL` is a build argument: when set, the header shows a home button to that URL; when empty, the button is not rendered[^s4][^s5].

# Theme
Light and dark tokens in `web/src/theme.css`, the choice stored in `localStorage`. `node web/contrast.mjs web/src/theme.css` checks the WCAG contrast of the tokens.

[^s1]: `web/vite.config.ts`.
[^s2]: `web/server/server.js`: `STATIC_ROOT` and the request router.
[^s3]: `web/src/App.tsx`.
[^s4]: `web/Dockerfile`.
[^s5]: `web/src/components/Header.tsx`.
