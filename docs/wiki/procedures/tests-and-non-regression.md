---
type: procedure
title: Tests and non-regression
description: "make test and make tnr run the real server.js and MCP tools against a simulated upstream, without host, network or model."
tags: [tests, tdd, tnr, latency]
sources:
  - id: s1
    resource: Makefile
  - id: s2
    resource: tests/tnr/harness.py
  - id: s3
    resource: tests/tnr/latency.py
  - id: s4
    resource: tests/tdd/server.test.mjs
  - id: s5
    resource: tests/tdd/test_mcp.py
  - id: s6
    resource: data/tnr/sample.py
generated:
  by: webcrawler maintainers
  at: 2026-12-05T12:10:00+01:00
status: draft
---

# Commands
| Command | What it does |
|---|---|
| `make test` | `tests/tdd/`: `node --test` on `server.js`, `unittest` on the MCP tools; killed past a measured budget (`TEST_BUDGET`, 4 s) |
| `make tnr` | `tests/tnr/`: the fictitious sample of `data/tnr/` replayed against frozen fingerprints and metrics; also checks that planted regressions are caught |
| `TNR_LATENCE=1 make tnr` | adds a latency check against a machine reference (`data/tnr/latence.local.json`, git-ignored, written by `make tnr-latence-ref`) |
| `make tnr-latence` | alternating latency control: frozen baseline tree against the current tree; it decides when the two checks disagree |
| `make tnr-refs` | regenerates the frozen references: explicit only, never to make a change pass |

Prerequisites: `node` and `uv`; `make test` syncs the MCP environment before the timed part[^s1].

# How it works
- One standard-library HTTP server simulates SearXNG, Firecrawl and Ollama; the real `server.js` runs as a child process on it; the MCP tools are called directly with `WEBCRAWLER_URL` pointing at that `server.js`. A service *down* is a closed port[^s2].
- Each case sets every environment variable the code reads; the code defaults have their own TDD tests[^s4][^s5].
- Planted regressions are patches applied to temporary copies of the code, never to the sources[^s2].
- The sample in `data/tnr/` is fictitious and drawn with a fixed seed from a generated full set[^s6].
- Latency: warm-up, then N = 10 alternating rounds, medians compared with a 10 % tolerance; a breach counts only if a second series confirms it[^s3].

# After a clone
`make tnr-latence` reads its baseline from `lab/tnr-baseline/` (git-ignored): copy `web/server/server.js` and `mcp/server.py` from the commit to compare against into that folder, then run `make tnr-latence-ref` once for the machine reference[^s3].

# Pitfalls
- `python -m unittest discover -s tests/tdd -t .` fails: `tests/` is not a package; do not pass `-t`.
- The mock server needs `shutdown()` and `server_close()`, or every stack leaves a `ResourceWarning`.
- `server.js` does not report its port with `PORT=0`: the harness picks a free port first.

[^s1]: `Makefile`.
[^s2]: `tests/tnr/harness.py`: `Upstream`, `Stack`, `MUTATIONS`.
[^s3]: `tests/tnr/latency.py`: `ROUNDS`, `TOLERANCE`, `BASELINE`.
[^s4]: `tests/tdd/server.test.mjs`.
[^s5]: `tests/tdd/test_mcp.py`.
[^s6]: `data/tnr/sample.py`.
