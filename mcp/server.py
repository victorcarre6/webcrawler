#!/usr/bin/env python3
"""Serveur MCP exposant Webcrawler à un agent.

Enveloppe l'API de l'orchestrateur (`WEBCRAWLER_URL` + `/api`) : SearXNG pour trouver,
Firecrawl pour lire, Ollama pour synthétiser. Il cache trois choses que l'API brute impose
au client — le suivi d'un crawl asynchrone, le flux de la synthèse, et le volume du Markdown,
qui va de quelques centaines à plusieurs centaines de milliers de caractères par page.

Transport HTTP par défaut, servi en permanence dans la pile et joint sous `/mcp`. `MCP_TRANSPORT=stdio`
le fait tourner à la demande à côté d'un agent, sans rien changer aux outils.
"""
import os
import time
from typing import Annotated, List, Optional

import httpx
from fastmcp import FastMCP
from pydantic import Field
from starlette.requests import Request
from starlette.responses import JSONResponse

BASE_URL = os.environ.get("WEBCRAWLER_URL", "http://localhost:3002/recherche").rstrip("/")

# Bornes de restitution : une page lue peut dépasser 700 000 caractères, ce qu'aucun agent
# ne veut recevoir sans l'avoir demandé.
DEFAULT_PAGE_CHARS = 6_000
MAX_PAGE_CHARS = 40_000
CRAWL_POLL_SECONDS = 5
CRAWL_DEADLINE_SECONDS = 900

TRANSPORT = os.environ.get("MCP_TRANSPORT", "http")
HOST = os.environ.get("MCP_HOST", "0.0.0.0")
PORT = int(os.environ.get("MCP_PORT", "8000"))
PATH = os.environ.get("MCP_PATH", "/mcp")

Query = Annotated[str, Field(description="Mots-clés ou phrase à chercher.")]
PageUrl = Annotated[str, Field(description="URL absolue de la page.")]

mcp = FastMCP("webcrawler")


def _get(path: str, params: Optional[dict] = None, timeout: float = 60.0) -> dict:
    response = httpx.get(BASE_URL + path, params=params, timeout=timeout)
    response.raise_for_status()
    return response.json()


def _post(path: str, payload: dict, timeout: float = 180.0) -> dict:
    response = httpx.post(BASE_URL + path, json=payload, timeout=timeout)
    response.raise_for_status()
    return response.json()


def _clip(text: str, limit: int) -> str:
    limit = max(200, min(int(limit), MAX_PAGE_CHARS))
    if len(text) <= limit:
        return text
    return text[:limit] + "\n\n[...] tronqué à {0} caractères sur {1}".format(limit, len(text))


@mcp.tool()
def web_search(
    query: Query,
    category: Annotated[
        str,
        Field(description="general (web, défaut), news, images, videos, science ou it."),
    ] = "general",
    time_range: Annotated[
        str,
        Field(description="Fraîcheur : vide, day, week, month ou year."),
    ] = "",
    limit: Annotated[int, Field(description="Nombre de résultats, 1 à 50.", ge=1, le=50)] = 10,
) -> str:
    """Cherche sur le web et renvoie des résultats avec titre, URL, extrait et moteur — sans lire les pages.

    Passe par SearXNG, seule voie vers les catégories : l'API Firecrawl renvoie du web même
    quand on lui demande des actualités ou des images.
    """
    params = {"q": query, "category": category, "limit": limit}
    if time_range:
        params["time_range"] = time_range

    payload = _get("/api/search", params=params, timeout=45.0)
    results = payload.get("results", [])
    if not results:
        return "Aucun résultat pour {0}.".format(query)

    lines = []
    for index, result in enumerate(results, start=1):
        date = result.get("publishedDate") or ""
        head = "{0}. {1}".format(index, result.get("title") or result.get("url"))
        meta = "   {0}".format(result.get("url"))
        origin = "   {0}{1}".format(result.get("engine") or "", " · " + date if date else "")
        lines.append("\n".join([head, meta, origin.rstrip()]))
        if result.get("content"):
            lines.append("   " + result["content"])

    return "\n".join(lines)


@mcp.tool()
def read_page(
    url: PageUrl,
    max_chars: Annotated[
        int,
        Field(description="Longueur maximale rendue ; le reste est coupé.", ge=200, le=MAX_PAGE_CHARS),
    ] = DEFAULT_PAGE_CHARS,
) -> str:
    """Lit une page et la rend en Markdown. Compter environ sept secondes : le rendu est sérialisé.

    Utiliser après `web_search` pour lire un résultat précis, plutôt que de deviner son contenu
    depuis l'extrait.
    """
    payload = _post("/api/read", {"url": url}, timeout=180.0)
    markdown = payload.get("markdown") or ""
    if not markdown:
        return "Page lue mais vide : {0}".format(url)
    return "# {0}\n{1}\n\n{2}".format(payload.get("title") or url, url, _clip(markdown, max_chars))


@mcp.tool()
def crawl_site(
    url: PageUrl,
    pages: Annotated[int, Field(description="Nombre de pages à récolter, 1 à 100.", ge=1, le=100)] = 20,
    max_chars_per_page: Annotated[
        int,
        Field(description="Longueur maximale rendue par page.", ge=200, le=MAX_PAGE_CHARS),
    ] = 2_000,
) -> str:
    """Récolte plusieurs pages d'un même site en Markdown, en suivant ses liens.

    Long : le rendu est sérialisé, environ sept secondes par page, soit plus de deux minutes
    pour vingt pages. Préférer `read_page` quand une seule page suffit.
    """
    started = _post("/api/crawl", {"url": url, "limit": pages, "maxDiscoveryDepth": 3}, timeout=60.0)
    job_id = started.get("id")
    if not job_id:
        return "Le crawl n'a pas démarré pour {0}.".format(url)

    deadline = time.monotonic() + CRAWL_DEADLINE_SECONDS
    status = {}
    while time.monotonic() < deadline:
        status = _get("/api/crawl/" + job_id, timeout=90.0)
        if status.get("status") != "scraping":
            break
        time.sleep(CRAWL_POLL_SECONDS)
    else:
        return "Crawl de {0} toujours en cours après {1} s ; relancer avec moins de pages.".format(
            url, CRAWL_DEADLINE_SECONDS
        )

    documents = status.get("documents", [])
    if not documents:
        return "Crawl terminé sans page exploitable pour {0} (état : {1}).".format(
            url, status.get("status")
        )

    blocks = ["{0} page(s) récoltée(s) sur {1}.".format(len(documents), url)]
    for document in documents:
        blocks.append(
            "\n## {0}\n{1}\n\n{2}".format(
                document.get("title") or document.get("url"),
                document.get("url"),
                _clip(document.get("markdown") or "", max_chars_per_page),
            )
        )
    return "\n".join(blocks)


@mcp.tool()
def summarize(
    question: Annotated[str, Field(description="Question à laquelle la synthèse doit répondre.")],
    urls: Annotated[List[str], Field(description="Pages à lire puis synthétiser, 1 à 10.")],
) -> str:
    """Lit des pages puis répond à une question par un modèle local, sources citées entre crochets.

    Chaque page coûte environ sept secondes de lecture avant la synthèse. Dépend de l'hôte Ollama joignable :
    vérifier `check_services` en cas d'échec.
    """
    targets = [url for url in urls if url][:10]
    if not targets:
        return "Aucune URL fournie."

    sources = []
    failures = []
    for url in targets:
        try:
            page = _post("/api/read", {"url": url}, timeout=180.0)
            if page.get("markdown"):
                sources.append(
                    {"url": url, "title": page.get("title") or url, "markdown": page["markdown"]}
                )
            else:
                failures.append(url)
        except httpx.HTTPError:
            failures.append(url)

    if not sources:
        return "Aucune page lisible parmi : {0}".format(", ".join(targets))

    # Le flux est agrégé ici : un agent attend une réponse, pas des fragments.
    with httpx.stream(
        "POST",
        BASE_URL + "/api/summarize",
        json={"question": question, "sources": sources},
        timeout=900.0,
    ) as response:
        response.raise_for_status()
        answer = "".join(response.iter_text())

    if failures:
        answer += "\n\n[pages non lues : {0}]".format(", ".join(failures))
    return answer


def _upstream_health() -> dict:
    return _get("/api/health", timeout=20.0)


@mcp.tool()
def check_services() -> str:
    """État de SearXNG, Firecrawl et Ollama — à consulter quand un autre outil échoue."""
    payload = _upstream_health()
    lines = [
        "SearXNG   : {0}".format("en ligne" if payload.get("searxng") else "injoignable"),
        "Firecrawl : {0}".format("en ligne" if payload.get("firecrawl") else "injoignable"),
        "Ollama    : {0} ({1})".format(
            "en ligne" if payload.get("ollama") else "injoignable", payload.get("model") or "?"
        ),
    ]
    if not payload.get("ollama"):
        lines.append("La synthèse est indisponible ; recherche et lecture restent utilisables.")
    return "\n".join(lines)


# Un serveur MCP n'expose aucune sonde par lui-même : celle-ci rend l'état de ce dont il
# dépend, sous la même forme que l'orchestrateur, pour que le tableau de bord la lise.
@mcp.custom_route("/health", methods=["GET"])
async def health(_: Request) -> JSONResponse:
    try:
        payload = _upstream_health()
    except Exception as error:  # noqa: BLE001 — la sonde ne doit jamais faire tomber le serveur
        return JSONResponse(
            {"mcp": True, "searxng": False, "firecrawl": False, "ollama": False,
             "error": str(error)},
            status_code=503,
        )
    payload["mcp"] = True
    payload["tools"] = 5
    return JSONResponse(payload)


if __name__ == "__main__":
    if TRANSPORT == "stdio":
        mcp.run()
    else:
        mcp.run(transport=TRANSPORT, host=HOST, port=PORT, path=PATH)
