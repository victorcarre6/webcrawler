"""Génère le jeu complet TNR : 240 cas fictifs, graine 412, écrits dans cases.json.

Un cas = une requête sur une surface (API Node ou outil MCP), ses réponses amont simulées
(SearXNG, Firecrawl, Ollama) et son environnement. Domaines RFC 2606, textes synthétiques :
aucune donnée réelle. Relancer le script redonne le même fichier, octet pour octet.
"""
import json
import random
from pathlib import Path

SEED = 412
TOTAL = 240
RARE_PER_CELL = 2  # chemins rares : petits pour tenir en take-all dans l'échantillon

SURFACES = [
    "api/search", "api/read", "api/crawl", "api/summarize",
    "web_search", "read_page", "crawl_site", "summarize", "check_services",
]
BUDGET_SURFACES = {"api/summarize", "read_page", "crawl_site", "summarize"}
RARE_CELLS = {
    ("api/summarize", "panne"), ("summarize", "panne"), ("check_services", "panne"),
    ("api/summarize", "budget"), ("read_page", "budget"),
    ("crawl_site", "budget"), ("summarize", "budget"),
}

# amont coupé par surface en situation « panne »
DOWN = {
    "api/search": "searxng", "web_search": "searxng",
    "api/read": "firecrawl", "read_page": "firecrawl",
    "api/crawl": "firecrawl", "crawl_site": "firecrawl",
    "api/summarize": "ollama", "summarize": "ollama", "check_services": "ollama",
}

WORDS = (
    "alpha bravo charlie delta echo foxtrot golf hotel india juliett kilo lima mike "
    "november oscar papa quebec romeo sierra tango uniform victor whiskey xray yankee zulu"
).split()
HOSTS = ["docs.example.org", "blog.example.com", "wiki.example.net", "news.example.org", "example.com"]
CATEGORIES = ["general", "news", "images", "videos", "science", "it"]
TIME_RANGES = ["", "day", "week", "month", "year"]


def strata():
    """Liste ordonnée des strates applicables (surface, situation)."""

    cells = []
    for surface in SURFACES:
        cells.append((surface, "nominal"))
        cells.append((surface, "panne"))
        if surface in BUDGET_SURFACES:
            cells.append((surface, "budget"))

    return cells


def allocation():
    """Nombre de cas par strate : cellules rares fixes, le reste réparti à parts égales."""

    cells = strata()
    common = [cell for cell in cells if cell not in RARE_CELLS]
    remaining = TOTAL - RARE_PER_CELL * len(RARE_CELLS)
    base, extra = divmod(remaining, len(common))

    # les premières strates communes reçoivent le reliquat
    sizes = {}
    for index, cell in enumerate(common):
        sizes[cell] = base + (1 if index < extra else 0)
    for cell in RARE_CELLS:
        sizes[cell] = RARE_PER_CELL

    return [(cell, sizes[cell]) for cell in cells]


def sentence(rng, size):
    return " ".join(rng.choice(WORDS) for _ in range(size)).capitalize() + "."


def page(rng, url, chars):
    """Page Markdown fictive d'environ `chars` caractères."""

    title = sentence(rng, 3)[:-1]
    paragraphs = [f"# {title}"]
    while sum(len(part) + 2 for part in paragraphs) < chars:
        paragraphs.append(sentence(rng, rng.randint(8, 20)))
    markdown = "\n\n".join(paragraphs)[:chars]

    return {"url": url, "title": title, "markdown": markdown}


def url(rng, host=None):
    host = host or rng.choice(HOSTS)
    return f"https://{host}/{rng.choice(WORDS)}-{rng.randint(1, 999)}"


def searxng_payload(rng, count):
    results = []
    for _ in range(count):
        result = {
            "url": url(rng),
            "title": sentence(rng, 4)[:-1],
            "content": sentence(rng, 12),
            "engine": rng.choice(["duckduckgo", "brave", "wikipedia"]),
        }
        if rng.random() < 0.3:
            result["publishedDate"] = f"2026-0{rng.randint(1, 9)}-1{rng.randint(0, 9)}"
        results.append(result)
    payload = {
        "results": results,
        "answers": [],
        "suggestions": [sentence(rng, 2)[:-1] for _ in range(rng.randint(0, 8))],
        "number_of_results": count * rng.randint(1, 40),
    }

    return payload


def base_env(situation):
    """Variables Node fixées pour chaque cas, hors URL (posées par le harnais)."""

    budget = situation == "budget"
    env = {
        "OLLAMA_MODEL": "fictif:1b",
        "OLLAMA_NUM_CTX": "4096",
        "SUMMARY_MAX_SOURCES": "2" if budget else "20",
        "SUMMARY_MAX_CHARS": "2000" if budget else "40000",
    }

    return env


def make_case(rng, case_id, surface, situation):
    """Un cas complet : requête, amont simulé, environnement, amont coupé."""

    case = {
        "id": case_id,
        "surface": surface,
        "situation": situation,
        "env": base_env(situation),
        "down": [DOWN[surface]] if situation == "panne" else [],
        "upstream": {"pages": {}, "search": None, "ollama": []},
        "request": {},
    }
    upstream = case["upstream"]
    request = case["request"]
    budget = situation == "budget"

    # recherche
    if surface in ("api/search", "web_search"):
        upstream["search"] = searxng_payload(rng, rng.randint(0, 25))
        request["q"] = sentence(rng, rng.randint(1, 4))[:-1]
        request["category"] = rng.choice(CATEGORIES)
        request["time_range"] = rng.choice(TIME_RANGES)
        request["limit"] = rng.randint(1, 30)
        if surface == "api/search":
            hosts = rng.sample(HOSTS, 2)
            request["include"] = hosts[:1] if rng.random() < 0.25 else []
            request["exclude"] = hosts[1:] if rng.random() < 0.25 else []

    # lecture d'une page
    if surface in ("api/read", "read_page"):
        target = url(rng)
        max_chars = rng.randint(400, 6000)
        chars = rng.randint(max_chars + 200, max_chars * 3) if budget else rng.randint(150, max_chars)
        upstream["pages"][target] = page(rng, target, chars)
        request["url"] = target
        if surface == "read_page":
            request["max_chars"] = max_chars

    # crawl d'un site
    if surface in ("api/crawl", "crawl_site"):
        host = rng.choice(HOSTS)
        request["url"] = f"https://{host}/"
        max_chars = rng.randint(300, 3000)
        documents = []
        for _ in range(rng.randint(1, 6)):
            chars = rng.randint(max_chars + 100, max_chars * 3) if budget else rng.randint(150, max_chars)
            documents.append(page(rng, url(rng, host), chars))
        upstream["crawl"] = documents
        request["pages"] = rng.randint(len(documents), 30)
        if surface == "crawl_site":
            request["max_chars_per_page"] = max_chars

    # synthèse
    if surface in ("api/summarize", "summarize"):
        count = rng.randint(3, 6) if budget else rng.randint(1, 2)
        sources = [page(rng, url(rng), rng.randint(300, 3000)) for _ in range(count)]
        request["question"] = sentence(rng, rng.randint(4, 9))[:-1] + " ?"
        if surface == "api/summarize":
            request["sources"] = sources
        else:
            request["urls"] = [source["url"] for source in sources]
            for source in sources:
                upstream["pages"][source["url"]] = source
        upstream["ollama"] = [word + " " for word in sentence(rng, rng.randint(5, 15)).split()]

    return case


def generate():
    """Construit les 240 cas dans l'ordre des strates."""

    rng = random.Random(SEED)
    cases = []
    for (surface, situation), size in allocation():
        for _ in range(size):
            case_id = f"c{len(cases) + 1:03d}"
            cases.append(make_case(rng, case_id, surface, situation))

    return cases


if __name__ == "__main__":
    cases = generate()
    target = Path(__file__).with_name("cases.json")
    target.write_text(json.dumps(cases, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8")

    # logging
    log_content = f"{len(cases)} cas écrits dans {target.name} ({len(strata())} strates)"
    print(log_content)
