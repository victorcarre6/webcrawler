"""Régénère les références TNR gelées : full.json (unités du jeu complet) et refs.json.

refs.json porte les métriques gelées du jeu complet et de l'échantillon, et les sha256 de
cases.json et sample.json : un test TNR refuse des références prises sur d'autres données.
Lancé seulement par `make tnr-refs`, jamais par un autre test.
"""
import hashlib
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))

import harness  # noqa: E402
from validate_sample import metrics  # noqa: E402

DATA = harness.ROOT / "data" / "tnr"


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


if __name__ == "__main__":
    units = harness.run_cases(harness.load_cases())
    (DATA / "full.json").write_text(json.dumps(units, indent=1) + "\n", encoding="utf-8")

    # métriques gelées : jeu complet et échantillon
    reference = {unit["id"]: unit["fingerprint"] for unit in units}
    sample_ids = set(json.loads((DATA / "sample.json").read_text(encoding="utf-8")))
    sample_units = [unit for unit in units if unit["id"] in sample_ids]
    refs = {
        "cases_sha256": sha256(DATA / "cases.json"),
        "sample_sha256": sha256(DATA / "sample.json"),
        "full": metrics(units, reference),
        "sample": metrics(sample_units, reference),
    }
    (DATA / "refs.json").write_text(json.dumps(refs, indent=1) + "\n", encoding="utf-8")

    # logging
    log_content = f"références gelées : {len(units)} unités, échantillon {len(sample_units)} → full.json, refs.json"
    print(log_content)
