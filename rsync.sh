#!/bin/sh
set -eu

repo_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)

# cible propre à la machine, hors dépôt : rsync.local.env (modèle : rsync.local.env.example)
config="$repo_dir/rsync.local.env"
if [ ! -f "$config" ]; then
  printf 'cible absente : copier rsync.local.env.example en rsync.local.env et renseigner RSYNC_TARGET\n' >&2
  exit 1
fi
. "$config"
: "${RSYNC_TARGET:?RSYNC_TARGET vide dans rsync.local.env}"

# --delete : un fichier supprimé ici doit disparaître du serveur, sinon il reste
# dans les contextes de construction. Les chemins exclus ne sont pas supprimés.
# Arguments passés à rsync tels quels : `./rsync.sh -n --itemize-changes` pour un dry-run.
rsync -az --inplace --delete "$@" \
  --exclude '.git/' \
  --exclude '.claude/' \
  --exclude '.env' \
  --exclude '*.local.*' \
  --exclude 'data/' \
  --exclude 'node_modules/' \
  --exclude '.venv/' \
  --exclude 'dist/' \
  --exclude '__pycache__/' \
  "$repo_dir/" \
  "$RSYNC_TARGET"
