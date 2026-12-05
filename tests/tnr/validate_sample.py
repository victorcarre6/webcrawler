"""Validation statistique de l'échantillon TNR (item D4) contre le plan figé de TDD-TNR.md.

Trois critères : couverture (≥ 2 cas par strate), intervalle à 95 % de l'estimateur du plan
(B tirages du même plan dans le jeu complet, sur les unités de full.json), sensibilité (chaque
régression plantée qui fait bouger une métrique du jeu complet la fait bouger dans le même sens
sur l'échantillon). Rejoue le harnais : code courant et trois mutations, jeu complet et échantillon.
Sortie : rapport JSON sur stdout, code de retour 0 si les trois critères passent.
"""
import collections
import json
import random
import sys
from pathlib import Path

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "data" / "tnr"))
sys.path.insert(0, str(Path(__file__).parent))

import harness  # noqa: E402
from sample import MINIMUM, SEED, draw  # noqa: E402

B = 1000


def metrics(results, reference):
    """Les trois métriques du plan, en %, sur une liste de résultats unitaires."""

    panne = [r for r in results if r["situation"] == "panne"]
    budget = [r for r in results if r["situation"] == "budget"]
    same = [r["fingerprint"] == reference[r["id"]] for r in results]
    values = {
        "identique": 100 * sum(same) / len(results),
        "erreurs_explicites": 100 * sum(r["explicit_error"] for r in panne) / len(panne),
        "troncature": 100 * sum(r["truncation"] for r in budget) / len(budget),
    }

    return values


def percentile(values, q):
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int(q * len(ordered)))]


def sign(value):
    return (value > 0) - (value < 0)


def main():
    """Rejoue, calcule les trois critères, imprime le rapport."""

    cases = harness.load_cases()
    sample_ids = json.loads((ROOT / "data" / "tnr" / "sample.json").read_text(encoding="utf-8"))
    full_units = json.loads((ROOT / "data" / "tnr" / "full.json").read_text(encoding="utf-8"))
    reference = {r["id"]: r["fingerprint"] for r in full_units}
    by_id = {r["id"]: r for r in full_units}

    # couverture
    cells = collections.Counter((by_id[i]["surface"], by_id[i]["situation"]) for i in sample_ids)
    coverage_ok = len(cells) == 22 and min(cells.values()) >= MINIMUM

    # intervalle à 95 % : B tirages du plan, métriques sur les unités de full.json
    draws = collections.defaultdict(list)
    for b in range(B):
        ids = draw(cases, random.Random(SEED * 1000 + b))
        for name, value in metrics([by_id[i] for i in ids], reference).items():
            draws[name].append(value)
    intervals = {name: (percentile(v, 0.025), percentile(v, 0.975)) for name, v in draws.items()}

    # échantillon rejoué sur le code courant
    sample_cases = harness.load_cases(sample_ids)
    observed = metrics(harness.run_cases(sample_cases), reference)
    interval_ok = all(low <= observed[name] <= high for name, (low, high) in intervals.items())

    # sensibilité : même sens sur le jeu complet et l'échantillon
    baseline_full = metrics(full_units, reference)
    sensitivity = {}
    for mutation in harness.MUTATIONS:
        full_delta = metrics(harness.run_cases(cases, mutation), reference)
        sample_delta = metrics(harness.run_cases(sample_cases, mutation), reference)
        rows = {}
        for name in baseline_full:
            on_full = sign(full_delta[name] - baseline_full[name])
            on_sample = sign(sample_delta[name] - observed[name])
            rows[name] = {"full": round(full_delta[name], 2), "sample": round(sample_delta[name], 2),
                          "ok": on_full == on_sample}
        visible = any(sign(full_delta[n] - baseline_full[n]) for n in baseline_full)
        sensitivity[mutation] = {"visible_full": visible, "metrics": rows}
    sensitivity_ok = all(
        entry["visible_full"] and all(row["ok"] for row in entry["metrics"].values())
        for entry in sensitivity.values()
    )

    report = {
        "coverage": {"strata": len(cells), "min": min(cells.values()), "ok": coverage_ok},
        "interval": {
            "B": B,
            "observed": observed,
            "bounds": intervals,
            "ok": interval_ok,
        },
        "sensitivity": {"by_mutation": sensitivity, "ok": sensitivity_ok},
    }
    print(json.dumps(report, indent=1, ensure_ascii=False))

    return 0 if coverage_ok and interval_ok and sensitivity_ok else 1


if __name__ == "__main__":
    sys.exit(main())
