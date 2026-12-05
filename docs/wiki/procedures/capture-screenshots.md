---
type: procedure
title: Capture the screenshots
description: "Replay scripts/capture.py on the fictitious fixture to regenerate docs/screenshots/."
tags: [screenshots, playwright, chromium, documentation]
sources:
  - id: s1
    resource: scripts/capture.py
  - id: s2
    resource: fixtures/demo-search.json
  - id: s3
    resource: tests/tnr/harness.py
  - id: s4
    resource: web/src/ThemeSwitch.tsx
generated:
  by: webcrawler maintainers
  at: 2026-12-05T12:10:00+01:00
status: draft
---

# When
After any visible change of the interface, so the README and the wiki show the current views.

# Setup (once)
```bash
python3 -m venv "$PLAYWRIGHT_VENV"            # any path outside the repository
"$PLAYWRIGHT_VENV/bin/pip" install playwright
"$PLAYWRIGHT_VENV/bin/playwright" install chromium
```

# Run
```bash
"$PLAYWRIGHT_VENV/bin/python" scripts/capture.py
```
The script builds `web/`, starts the real `server.js` on the simulated upstream of the non-regression harness fed with `fixtures/demo-search.json`, and runs one search through the real form in a fresh Chromium context per theme (`en-US`, UTC, 1280 × 800, theme stored before the first render). A route strips the `/recherche/` prefix as the gateway does, so the production build is captured[^s1][^s2][^s3][^s4]. It writes six files: `docs/screenshots/{empty,results,reader}-{dark,light}.png`.

# Check
- Look at every image: only the fictitious `example.*` content, no host name, path or real data.
- A rerun usually gives byte-identical files; now and then a few anti-aliased pixels of the glass panels differ, so compare visually or with a pixel tolerance.

# Pitfalls
- The focus ring and hover state of the last clicked control stay visible unless removed before the shot; the script blurs the active element and moves the pointer away[^s1].
- `full_page=True` keeps `position: fixed` elements at the first screen; the script grows the viewport to the document height instead[^s1].

[^s1]: `scripts/capture.py`: `strip_base`, `shoot`, `capture_theme`.
[^s2]: `fixtures/demo-search.json`.
[^s3]: `tests/tnr/harness.py`, `Upstream`.
[^s4]: `web/src/ThemeSwitch.tsx`, key `firecrawl-recherche-theme`.
