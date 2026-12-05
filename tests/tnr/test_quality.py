"""Non-régression qualité : l'échantillon de data/tnr/ rejoué contre les références gelées.

Les références (full.json, refs.json) ne se régénèrent que par `make tnr-refs`. Une
différence ici se corrige dans le code, pas dans les références. Lancé par `make tnr`.
"""
import hashlib
import json
import sys
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))

import harness  # noqa: E402
from validate_sample import metrics  # noqa: E402

DATA = harness.ROOT / "data" / "tnr"


def load(name):
    return json.loads((DATA / name).read_text(encoding="utf-8"))


def sha256(name):
    return hashlib.sha256((DATA / name).read_bytes()).hexdigest()


class QualityTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.refs = load("refs.json")
        cls.reference = {unit["id"]: unit for unit in load("full.json")}
        cls.cases = harness.load_cases(load("sample.json"))

    def changed(self, results):
        """Cas dont l'empreinte diffère de la référence gelée."""

        return [
            "{0} ({1}, {2})".format(r["id"], r["surface"], r["situation"])
            for r in results
            if r["fingerprint"] != self.reference[r["id"]]["fingerprint"]
        ]

    def test_references_prises_sur_ces_donnees(self):
        self.assertEqual(sha256("cases.json"), self.refs["cases_sha256"])
        self.assertEqual(sha256("sample.json"), self.refs["sample_sha256"])

    def test_echantillon_identique_aux_references(self):
        results = harness.run_cases(self.cases)
        fingerprints = {unit["id"]: unit["fingerprint"] for unit in self.reference.values()}

        # empreintes cas par cas, puis métriques contre celles gelées
        self.assertEqual(self.changed(results), [])
        self.assertEqual(metrics(results, fingerprints), self.refs["sample"])

    def test_regressions_plantees_detectees(self):
        for mutation in harness.MUTATIONS:
            with self.subTest(mutation=mutation):
                self.assertNotEqual(self.changed(harness.run_cases(self.cases, mutation)), [])


if __name__ == "__main__":
    unittest.main()
