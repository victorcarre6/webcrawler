"""Tire l'échantillon TNR selon le plan figé (TDD-TNR.md) et l'écrit dans sample.json.

Plan : take-all des cellules rares, 2 cas par strate commune, complément aléatoire simple
jusqu'à 48 cas. `draw(cases, rng)` sert aussi aux B tirages de l'intervalle à 95 %.
Vérifie avant écriture que chaque cas tiré est fictif (domaines RFC 2606, aucun terme hôte).
"""
import json
import random
import re
from pathlib import Path

from generate import RARE_CELLS, strata

SEED = 412
SIZE = 48
MINIMUM = 2
HERE = Path(__file__).parent

ALLOWED_HOSTS = re.compile(r"^([a-z0-9-]+\.)*example\.(com|org|net)$")
# motifs génériques versionnés ; les noms propres à l'hôte restent dans un fichier local ignoré
GENERIC_DENYLIST = ("192.168.", "10.0.", "/home/", "/mnt/", "~/", "ssh ")
LOCAL_DENYLIST = HERE / "denylist.local.txt"


def denylist():
    """Motifs génériques, plus une ligne par terme de `denylist.local.txt` s'il existe."""

    local = LOCAL_DENYLIST.read_text(encoding="utf-8").split() if LOCAL_DENYLIST.exists() else []

    return GENERIC_DENYLIST + tuple(term.lower() for term in local)


def draw(cases, rng):
    """Identifiants tirés, dans l'ordre du plan : rares, puis 2 par strate commune, puis complément."""

    # unités par strate, dans l'ordre de generate.py
    by_cell = {cell: [] for cell in strata()}
    for case in cases:
        by_cell[(case["surface"], case["situation"])].append(case["id"])

    # take-all des cellules rares
    chosen = []
    for cell, ids in by_cell.items():
        if cell in RARE_CELLS:
            chosen.extend(ids)

    # minimum par strate commune
    for cell, ids in by_cell.items():
        if cell not in RARE_CELLS:
            chosen.extend(rng.sample(ids, MINIMUM))

    # complément aléatoire simple parmi les unités communes restantes
    taken = set(chosen)
    remaining = [case["id"] for case in cases if case["id"] not in taken]
    chosen.extend(rng.sample(remaining, SIZE - len(chosen)))

    return chosen


def check_fictive(cases):
    """Lève si un cas cite un domaine hors RFC 2606 ou un terme de la liste d'anonymisation."""

    for case in cases:
        text = json.dumps(case, ensure_ascii=False)
        hosts = re.findall(r"https?://([^/\s\"]+)", text)
        foreign = [host for host in hosts if not ALLOWED_HOSTS.match(host)]
        if foreign:
            raise ValueError(f"{case['id']} : domaine non fictif {foreign[0]}")
        lowered = text.lower()
        hits = [term for term in denylist() if term in lowered]
        if hits:
            raise ValueError(f"{case['id']} : terme hôte {hits[0]}")


if __name__ == "__main__":
    cases = json.loads((HERE / "cases.json").read_text(encoding="utf-8"))
    ids = draw(cases, random.Random(SEED))

    # contrôle fictif sur les cas tirés avant écriture
    wanted = set(ids)
    check_fictive([case for case in cases if case["id"] in wanted])
    (HERE / "sample.json").write_text(json.dumps(ids, indent=1) + "\n", encoding="utf-8")

    # logging
    log_content = f"{len(ids)} cas tirés (graine {SEED}) → sample.json"
    print(log_content)
