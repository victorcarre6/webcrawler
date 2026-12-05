# Tests : tests/tdd/ (make test) et non-régression tests/tnr/ (make tnr). Voir lab/docs/TDD-TNR.md.

# seul chemin vers le serveur MCP
MCP_DIR ?= mcp

export MCP_DIR
export UV_PROJECT_ENVIRONMENT := $(CURDIR)/.venv
export PYTHONDONTWRITEBYTECODE := 1

PY := uv run --quiet --frozen --project $(MCP_DIR) python

# budget de make test : 2 × 1,99 s (médiane de 5 passes, T2 05:12)
TEST_BUDGET ?= 4

.PHONY: test tnr tnr-refs tnr-latence tnr-latence-ref

test:  ## tests/tdd/ sous budget : Node puis MCP, amont simulé ; synchro uv hors chrono
	uv sync --quiet --frozen --project $(MCP_DIR)
	timeout $(TEST_BUDGET) sh -c 'node --test tests/tdd/server.test.mjs && $(PY) -m unittest discover -s tests/tdd' \
		|| { rc=$$?; [ $$rc -eq 124 ] && echo "make test : budget de $(TEST_BUDGET) s dépassé" >&2; exit $$rc; }

tnr:  ## tests/tnr/ : échantillon data/tnr/ contre les références gelées
	$(PY) -m unittest discover -s tests/tnr

tnr-latence:  ## contrôle alterné lab/tnr-baseline/ contre l'arbre courant, N = 10 (décide en cas de désaccord)
	$(PY) tests/tnr/latency.py

tnr-latence-ref:  ## écrit la référence machine data/tnr/latence.local.json (ignorée par git)
	$(PY) tests/tnr/latency.py --ref

tnr-refs:  ## régénère data/tnr/full.json et refs.json — jamais automatique
	$(PY) tests/tnr/freeze_refs.py
