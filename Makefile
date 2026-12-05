# Tests : tests/tdd/ (make test). Voir lab/docs/TDD-TNR.md.

# seul chemin vers le serveur MCP
MCP_DIR ?= mcp

export MCP_DIR
export UV_PROJECT_ENVIRONMENT := $(CURDIR)/.venv
export PYTHONDONTWRITEBYTECODE := 1

PY := uv run --quiet --frozen --project $(MCP_DIR) python

# budget de make test : 2 × 1,99 s (médiane de 5 passes, T2 05:12)
TEST_BUDGET ?= 4

.PHONY: test

test:  ## tests/tdd/ sous budget : Node puis MCP, amont simulé ; synchro uv hors chrono
	uv sync --quiet --frozen --project $(MCP_DIR)
	timeout $(TEST_BUDGET) sh -c 'node --test tests/tdd/server.test.mjs && $(PY) -m unittest discover -s tests/tdd' \
		|| { rc=$$?; [ $$rc -eq 124 ] && echo "make test : budget de $(TEST_BUDGET) s dépassé" >&2; exit $$rc; }
