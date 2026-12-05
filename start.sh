#!/bin/sh
set -eu

repo_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$repo_dir"

# secrets locaux au serveur, ajoutés un par un pour ne pas écraser un .env existant
umask 077
touch .env
chmod 600 .env

ensure_secret() {
  if ! grep -q "^$1=" .env; then
    printf '%s=%s\n' "$1" "$(openssl rand -hex 32)" >> .env
  fi
}

ensure_secret POSTGRES_PASSWORD
ensure_secret SEARXNG_SECRET

# construire les deux petits services de la release
docker compose config --quiet
docker compose pull --ignore-buildable
COMPOSE_PARALLEL_LIMIT=1 docker compose build
docker compose up -d --wait --wait-timeout 300
