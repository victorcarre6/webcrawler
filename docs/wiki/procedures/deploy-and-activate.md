---
type: procedure
title: Deploy and activate a change
description: "Push the working tree with rsync.sh, then rebuild or restart only the service the change touches."
tags: [deployment, rsync, docker, compose]
sources:
  - id: s1
    resource: rsync.sh
  - id: s2
    resource: rsync.local.env.example
  - id: s3
    resource: compose.yaml
  - id: s4
    resource: nginx.conf
generated:
  by: webcrawler maintainers
  at: 2026-12-05T12:10:00+01:00
status: draft
---

# Push
1. Copy `rsync.local.env.example` to `rsync.local.env` and set `RSYNC_TARGET` (`user@host:path/`); the file is git-ignored[^s2].
2. Dry run, then the copy:
```bash
./rsync.sh -n --itemize-changes
./rsync.sh
```
`rsync.sh` mirrors the repository with `--inplace --delete`. It excludes `.git/`, `.claude/`, `.env`, `*.local.*`, `data/`, `node_modules/`, `.venv/`, `dist/` and `__pycache__/`; excluded paths are never deleted on the host[^s1].

# Activate (on the host)
| Change | Command |
|---|---|
| `web/` | `docker compose up -d --build recherche` |
| `mcp/` | `docker compose up -d --no-deps --build mcp` |
| `nginx.conf` | `docker compose restart gateway && docker compose exec -T gateway nginx -t` |
| `searxng/settings.yml` | `docker compose restart searxng` |
| `compose.yaml` or `.env` | `docker compose config --quiet`, then `docker compose up -d` for the touched services |

`nginx.conf` is a template rendered at gateway start: a plain `nginx -s reload` keeps the previous rendering[^s3][^s4].

# Pitfalls
- `--inplace` keeps the inode of bind-mounted files; without it a container may keep reading the old file.
- `--delete` cannot remove a folder that still holds an excluded path (`dist/`, `node_modules/`): rsync reports `cannot delete non-empty directory`; remove it by hand on the host.
- Never pipe `docker compose build` into `tail`: the exit code would be `tail`'s and a failed build would look successful.

[^s1]: `rsync.sh`.
[^s2]: `rsync.local.env.example`.
[^s3]: `compose.yaml`, service `gateway` (`NGINX_ENVSUBST_FILTER`, template mount).
[^s4]: `nginx.conf`.
