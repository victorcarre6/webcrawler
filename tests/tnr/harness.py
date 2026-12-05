"""Harnais TNR : rejoue des cas fictifs sur `server.js` réel et les outils MCP, amont simulé.

Topologie : un serveur HTTP local tient les trois amonts (SearXNG, Firecrawl, Ollama) ;
`server.js` tourne en process enfant sur ce mock, un process par environnement distinct ;
les outils MCP sont appelés en direct avec `WEBCRAWLER_URL` pointé sur ce `server.js`.
Un amont « en panne » est un port fermé. Une régression plantée est un patch appliqué à
une copie temporaire du code, jamais aux sources.

Usage : python tests/tnr/harness.py [--mutation N] [--ids a,b] --out résultats.json
Chemins : `MCP_DIR` (défaut mcp), `NODE_SERVER` (défaut web/server/server.js).
"""
import argparse
import hashlib
import importlib.util
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib import error, request

sys.dont_write_bytecode = True

ROOT = Path(__file__).resolve().parents[2]
CASES = ROOT / "data" / "tnr" / "cases.json"
MCP_DIR = Path(os.environ.get("MCP_DIR", ROOT / "mcp"))
NODE_SERVER = Path(os.environ.get("NODE_SERVER", ROOT / "web" / "server" / "server.js"))

# régressions plantées : (fichier, motif d'origine, remplacement)
MUTATIONS = {
    1: ("server.py", "    if len(text) <= limit:\n", "    if True:\n"),
    2: ("server.js", "(sources ?? []).slice(0, MAX_SOURCES)", "(sources ?? []).slice(0)"),
    3: ("server.js", "probe(`${OLLAMA_URL}/api/tags`)", "Promise.resolve(true)"),
}

ERROR_MARKERS = ("injoignable", "indisponible", "Aucune page lisible")
TRUNCATION_MARKERS = ("tronqué à", "premières sources")


# ---------- amont simulé ----------

class Upstream(BaseHTTPRequestHandler):
    """SearXNG, Firecrawl et Ollama sur un seul port ; le cas courant est sur le serveur."""

    def log_message(self, *args):
        pass

    def _json(self, status, body):
        payload = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def _body(self):
        size = int(self.headers.get("content-length") or 0)
        return json.loads(self.rfile.read(size) or b"{}")

    def do_GET(self):
        case = self.server.case
        path = self.path.split("?")[0]

        # sondes de santé
        if path in ("/healthz", "/v0/health/readiness"):
            return self._json(200, {"ok": True})
        if path == "/api/tags":
            return self._json(200, {"models": []})

        # SearXNG
        if path == "/search":
            return self._json(200, case["upstream"]["search"] or {"results": []})

        # Firecrawl : état du crawl, terminé dès le premier sondage
        if path.startswith("/v2/crawl/"):
            documents = case["upstream"].get("crawl") or []
            data = [
                {"markdown": doc["markdown"], "metadata": {"sourceURL": doc["url"], "title": doc["title"]}}
                for doc in documents
            ]
            body = {"status": "completed", "completed": len(data), "total": len(data), "data": data}
            return self._json(200, body)

        return self._json(404, {"error": "route simulée inconnue"})

    def do_POST(self):
        case = self.server.case
        body = self._body()

        # Firecrawl : lecture d'une page
        if self.path == "/v2/scrape":
            found = case["upstream"]["pages"].get(body.get("url"))
            if not found:
                return self._json(404, {"success": False, "error": "page simulée absente"})
            data = {"markdown": found["markdown"], "metadata": {"title": found["title"], "statusCode": 200}}
            return self._json(200, {"success": True, "data": data})

        # Firecrawl : départ du crawl
        if self.path == "/v2/crawl":
            return self._json(200, {"success": True, "id": "job-" + case["id"]})

        # Ollama : flux NDJSON, dernier jeton dérivé du contexte reçu
        if self.path == "/api/chat":
            prompt = body["messages"][-1]["content"]
            cited = len(re.findall(r"^\[\d+\] ", prompt, flags=re.M))
            tokens = case["upstream"]["ollama"] + [f"[contexte : {cited} sources, {len(prompt)} car.]"]
            self.send_response(200)
            self.send_header("content-type", "application/x-ndjson")
            self.end_headers()
            for token in tokens:
                line = json.dumps({"message": {"content": token}}) + "\n"
                self.wfile.write(line.encode())
            return None

        return self._json(404, {"error": "route simulée inconnue"})


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def wait_port(port, deadline=10.0):
    end = time.monotonic() + deadline
    while time.monotonic() < end:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.2):
                return
        except OSError:
            time.sleep(0.02)
    raise RuntimeError(f"port {port} jamais ouvert")


# ---------- code sous test (sources ou copie mutée) ----------

def code_paths(mutation, workdir):
    """Chemins de `server.js` et `server.py`, copiés et patchés si une mutation est demandée."""

    node, mcp = NODE_SERVER, MCP_DIR / "server.py"
    if not mutation:
        return node, mcp

    # copie temporaire des deux fichiers, patch sur celui visé
    node_copy = Path(workdir) / "server.js"
    mcp_copy = Path(workdir) / "server.py"
    shutil.copy(node, node_copy)
    shutil.copy(mcp, mcp_copy)
    name, pattern, replacement = MUTATIONS[mutation]
    target = node_copy if name == "server.js" else mcp_copy
    source = target.read_text(encoding="utf-8")
    if source.count(pattern) != 1:
        raise RuntimeError(f"mutation {mutation} : motif introuvable ou ambigu dans {name}")
    target.write_text(source.replace(pattern, replacement), encoding="utf-8")

    return node_copy, mcp_copy


class Stack:
    """Mock amont + un `server.js` par environnement + un module MCP par `server.js`."""

    def __init__(self, node_path, mcp_path):
        self.node_path = node_path
        self.mcp_path = mcp_path
        self.mock = ThreadingHTTPServer(("127.0.0.1", 0), Upstream)
        self.mock.case = None
        threading.Thread(target=self.mock.serve_forever, daemon=True).start()
        self.mock_url = f"http://127.0.0.1:{self.mock.server_port}"
        self.dead_url = f"http://127.0.0.1:{free_port()}"
        self.nodes = {}
        self.modules = {}

    def node_env(self, case):
        """Environnement complet de `server.js` : chaque variable lue est fixée."""

        def at(service):
            return self.dead_url if service in case["down"] else self.mock_url

        env = {
            "SEARXNG_URL": at("searxng"),
            "FIRECRAWL_URL": at("firecrawl"),
            "OLLAMA_URL": at("ollama"),
            **case["env"],
        }

        return env

    def node_url(self, case):
        """URL d'un `server.js` lancé avec l'environnement du cas (réutilisé s'il existe)."""

        env = self.node_env(case)
        key = tuple(sorted(env.items()))
        if key in self.nodes:
            return self.nodes[key][1]

        # process enfant, environnement minimal et explicite
        port = free_port()
        full_env = {"PATH": os.environ["PATH"], "PORT": str(port), **env}
        process = subprocess.Popen(
            ["node", str(self.node_path)], env=full_env,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
        wait_port(port)
        self.nodes[key] = (process, f"http://127.0.0.1:{port}")

        return self.nodes[key][1]

    def mcp(self, base_url):
        """Module MCP chargé avec `WEBCRAWLER_URL` pointé sur `base_url`."""

        if base_url in self.modules:
            return self.modules[base_url]

        os.environ["WEBCRAWLER_URL"] = base_url
        name = f"webcrawler_mcp_{len(self.modules)}"
        spec = importlib.util.spec_from_file_location(name, self.mcp_path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        self.modules[base_url] = module

        return module

    def close(self):
        for process, _ in self.nodes.values():
            process.terminate()
            process.wait()
        self.mock.shutdown()
        self.mock.server_close()


# ---------- exécution d'un cas ----------

def http(method, url, body=None):
    """Appel HTTP brut : (statut, corps JSON ou texte)."""

    data = json.dumps(body).encode() if body is not None else None
    req = request.Request(url, data=data, method=method, headers={"content-type": "application/json"})
    try:
        with request.urlopen(req, timeout=30) as response:
            status, raw, kind = response.status, response.read(), response.headers.get("content-type", "")
    except error.HTTPError as failure:
        status, raw, kind = failure.code, failure.read(), failure.headers.get("content-type", "")
    text = raw.decode("utf-8")

    return status, json.loads(text) if kind.startswith("application/json") else text


def run_api(case, base):
    """Surfaces `api/*` : liste des échanges (statut, corps)."""

    surface, req = case["surface"], case["request"]
    api = base + "/api"

    if surface == "api/search":
        query = [("q", req["q"]), ("category", req["category"]), ("limit", str(req["limit"]))]
        query += [("time_range", req["time_range"])] if req["time_range"] else []
        query += [("include", host) for host in req["include"]]
        query += [("exclude", host) for host in req["exclude"]]
        encoded = "&".join(f"{key}={request.quote(value)}" for key, value in query)
        return [http("GET", f"{api}/search?{encoded}")]

    if surface == "api/read":
        return [http("POST", f"{api}/read", {"url": req["url"]})]

    if surface == "api/crawl":
        started = http("POST", f"{api}/crawl", {"url": req["url"], "limit": req["pages"]})
        if started[0] != 200:
            return [started]
        return [started, http("GET", f"{api}/crawl/{started[1]['id']}")]

    if surface == "api/summarize":
        return [http("POST", f"{api}/summarize", {"question": req["question"], "sources": req["sources"]})]

    raise ValueError(surface)


def run_mcp(case, module):
    """Outils MCP : texte rendu par l'outil."""

    surface, req = case["surface"], case["request"]

    if surface == "web_search":
        return module.web_search(req["q"], category=req["category"], time_range=req["time_range"], limit=req["limit"])
    if surface == "read_page":
        return module.read_page(req["url"], max_chars=req["max_chars"])
    if surface == "crawl_site":
        return module.crawl_site(req["url"], pages=req["pages"], max_chars_per_page=req["max_chars_per_page"])
    if surface == "summarize":
        return module.summarize(req["question"], req["urls"])
    if surface == "check_services":
        return module.check_services()

    raise ValueError(surface)


def normalize(value):
    """Sortie canonique : JSON trié, ports locaux masqués."""

    text = json.dumps(value, ensure_ascii=False, sort_keys=True)

    return re.sub(r"127\.0\.0\.1:\d+", "127.0.0.1:PORT", text)


def explicit_error(case, output):
    """Vrai si la sortie signale l'échec de façon explicite."""

    if case["surface"].startswith("api/"):
        status, body = output[-1]
        return status >= 400 and isinstance(body, dict) and bool(body.get("error"))
    if isinstance(output, dict) and "exception" in output:
        return True

    return any(marker in output for marker in ERROR_MARKERS)


def run_case(stack, case):
    """Rejoue un cas : sortie normalisée, empreinte et indicateurs par unité."""

    stack.mock.case = case
    base = stack.node_url(case)

    # surface API ou outil MCP ; une exception d'outil est une sortie
    if case["surface"].startswith("api/"):
        output = run_api(case, base)
    else:
        try:
            output = run_mcp(case, stack.mcp(base))  # le gateway retire /recherche : Node sert /api directement
        except Exception as failure:  # noqa: BLE001 — l'exception fait partie de la sortie observée
            output = {"exception": f"{type(failure).__name__}: {failure}"}

    canonical = normalize(output)
    text = canonical if isinstance(output, (dict, list)) else output
    result = {
        "id": case["id"],
        "surface": case["surface"],
        "situation": case["situation"],
        "fingerprint": hashlib.sha256(canonical.encode()).hexdigest(),
        "explicit_error": explicit_error(case, output),
        "truncation": any(marker in text for marker in TRUNCATION_MARKERS),
    }

    return result


def run_cases(cases, mutation=0):
    """Rejoue une liste de cas sur le code courant ou une copie mutée."""

    with tempfile.TemporaryDirectory() as workdir:
        node_path, mcp_path = code_paths(mutation, workdir)
        stack = Stack(node_path, mcp_path)
        try:
            results = [run_case(stack, case) for case in cases]
        finally:
            stack.close()

    return results


def load_cases(ids=None):
    cases = json.loads(CASES.read_text(encoding="utf-8"))
    if not ids:
        return cases
    wanted = set(ids)
    return [case for case in cases if case["id"] in wanted]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--mutation", type=int, default=0, choices=[0, *MUTATIONS])
    parser.add_argument("--ids", default="")
    parser.add_argument("--out", required=True)
    args = parser.parse_args()

    started = time.monotonic()
    cases = load_cases([item for item in args.ids.split(",") if item])
    results = run_cases(cases, args.mutation)
    Path(args.out).write_text(json.dumps(results, indent=1) + "\n", encoding="utf-8")

    # logging
    log_content = f"{len(results)} cas rejoués (mutation {args.mutation}) en {time.monotonic() - started:.1f} s → {args.out}"
    print(log_content)
