"""Tests TDD des outils MCP (`$MCP_DIR/server.py`) contre une fausse API Node locale.

Ni réseau, ni hôte, ni LLM : un serveur HTTP stdlib rend les réponses de `/api/*`.
Lancé par `make test` (`uv run --project $MCP_DIR python -m unittest`).
"""
import importlib.util
import json
import os
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.dont_write_bytecode = True

ROOT = Path(__file__).resolve().parents[2]
MCP_SERVER = Path(os.environ.get("MCP_DIR", ROOT / "mcp")) / "server.py"


def load(name, base_url):
    """Charge `server.py` sous un nom propre, `WEBCRAWLER_URL` fixé (ou retiré si None)."""

    # environnement explicite : seule variable lue au chargement
    if base_url is None:
        os.environ.pop("WEBCRAWLER_URL", None)
    else:
        os.environ["WEBCRAWLER_URL"] = base_url

    spec = importlib.util.spec_from_file_location(name, MCP_SERVER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    return module


class FakeApi(BaseHTTPRequestHandler):
    """Réponses de `/api/*` ; `server.state` règle la santé et les sondages du crawl."""

    def log_message(self, *args):
        pass

    def _json(self, status, body):
        payload = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        state = self.server.state
        path = self.path.split("?")[0]

        if path == "/api/search":
            if "q=vide" in self.path:
                return self._json(200, {"results": []})
            results = [
                {"url": "https://example.com/a", "title": "A", "engine": "e1", "publishedDate": "2026-01-01", "content": "extrait"},
                {"url": "https://example.org/b", "title": "", "engine": ""},
            ]
            return self._json(200, {"results": results})

        if path == "/api/health":
            return self._json(200, state["health"])

        # crawl : « scraping » au premier sondage, terminé au second
        if path.startswith("/api/crawl/"):
            state["polls"] += 1
            if state["polls"] == 1:
                return self._json(200, {"status": "scraping", "documents": []})
            documents = [{"url": "https://example.com/1", "title": "P1", "markdown": "y" * 300}]
            return self._json(200, {"status": "completed", "documents": documents})

        return self._json(404, {"error": "inconnu"})

    def do_POST(self):
        size = int(self.headers.get("content-length") or 0)
        body = json.loads(self.rfile.read(size) or b"{}")

        if self.path == "/api/read":
            url = body["url"]
            if url.endswith("/absente"):
                return self._json(502, {"error": "page absente"})
            markdown = "" if url.endswith("/vide") else "z" * 1000
            return self._json(200, {"url": url, "title": "Page", "markdown": markdown})

        if self.path == "/api/crawl":
            return self._json(200, {"id": "job-1"})

        # synthèse : texte brut, compte des sources reçues
        if self.path == "/api/summarize":
            payload = "Réponse sur {0} source(s)".format(len(body["sources"])).encode()
            self.send_response(200)
            self.send_header("content-type", "text/plain; charset=utf-8")
            self.send_header("content-length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return None

        return self._json(404, {"error": "inconnu"})


class ToolsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.api = ThreadingHTTPServer(("127.0.0.1", 0), FakeApi)
        threading.Thread(target=cls.api.serve_forever, daemon=True).start()
        cls.server = load("mcp_tdd", "http://127.0.0.1:{0}".format(cls.api.server_port))
        cls.server.CRAWL_POLL_SECONDS = 0

    @classmethod
    def tearDownClass(cls):
        cls.api.shutdown()
        cls.api.server_close()

    def setUp(self):
        self.api.state = {"polls": 0, "health": {"searxng": True, "firecrawl": True, "ollama": True, "model": "m"}}

    # ---------- _clip ----------

    def test_clip_garde_un_texte_court(self):
        self.assertEqual(self.server._clip("abc", 500), "abc")

    def test_clip_coupe_et_annonce(self):
        clipped = self.server._clip("a" * 1000, 300)
        self.assertTrue(clipped.startswith("a" * 300 + "\n\n[...] tronqué à 300 caractères sur 1000"))

    def test_clip_borne_la_limite(self):
        self.assertIn("tronqué à 200 ", self.server._clip("a" * 1000, 5))
        self.assertIn("tronqué à 40000 ", self.server._clip("a" * 50_000, 10**6))

    # ---------- outils ----------

    def test_web_search_formate_les_resultats(self):
        text = self.server.web_search("x")
        self.assertEqual(
            text,
            "1. A\n   https://example.com/a\n   e1 · 2026-01-01\n   extrait\n"
            "2. https://example.org/b\n   https://example.org/b\n",
        )

    def test_web_search_sans_resultat(self):
        self.assertEqual(self.server.web_search("vide"), "Aucun résultat pour vide.")

    def test_read_page_tronque_au_budget(self):
        text = self.server.read_page("https://example.com/p", max_chars=200)
        self.assertTrue(text.startswith("# Page\nhttps://example.com/p\n\n" + "z" * 200))
        self.assertIn("tronqué à 200 caractères sur 1000", text)

    def test_read_page_vide(self):
        self.assertEqual(self.server.read_page("https://example.com/vide"), "Page lue mais vide : https://example.com/vide")

    def test_read_page_erreur_amont_levee(self):
        with self.assertRaises(self.server.httpx.HTTPStatusError):
            self.server.read_page("https://example.com/absente")

    def test_crawl_site_attend_la_fin_et_tronque(self):
        text = self.server.crawl_site("https://example.com", pages=2, max_chars_per_page=200)
        self.assertEqual(self.api.state["polls"], 2)
        self.assertTrue(text.startswith("1 page(s) récoltée(s) sur https://example.com."))
        self.assertIn("tronqué à 200 caractères sur 300", text)

    def test_summarize_signale_les_pages_non_lues(self):
        urls = ["https://example.com/1", "https://example.com/vide", "https://example.com/absente"]
        text = self.server.summarize("q", urls)
        self.assertEqual(
            text,
            "Réponse sur 1 source(s)\n\n[pages non lues : https://example.com/vide, https://example.com/absente]",
        )

    def test_summarize_limite_a_dix_urls(self):
        urls = ["https://example.com/{0}".format(n) for n in range(12)]
        self.assertEqual(self.server.summarize("q", urls), "Réponse sur 10 source(s)")

    def test_summarize_sans_url_ni_page_lisible(self):
        self.assertEqual(self.server.summarize("q", ["", ""]), "Aucune URL fournie.")
        self.assertEqual(
            self.server.summarize("q", ["https://example.com/vide"]),
            "Aucune page lisible parmi : https://example.com/vide",
        )

    def test_check_services_en_ligne(self):
        self.assertEqual(
            self.server.check_services(),
            "SearXNG   : en ligne\nFirecrawl : en ligne\nOllama    : en ligne (m)",
        )

    def test_check_services_ollama_injoignable(self):
        self.api.state["health"] = {"searxng": True, "firecrawl": True, "ollama": False, "model": "m"}
        text = self.server.check_services()
        self.assertIn("Ollama    : injoignable (m)", text)
        self.assertTrue(text.endswith("La synthèse est indisponible ; recherche et lecture restent utilisables."))


class DefaultsTest(unittest.TestCase):
    """Défauts du code, testés à part : seuls tests où une variable n'est pas fixée."""

    def tearDown(self):
        os.environ.pop("WEBCRAWLER_URL", None)

    def test_webcrawler_url_par_defaut_neutre(self):
        server = load("mcp_tdd_defaut", None)
        self.assertEqual(server.BASE_URL, "http://localhost:3002/recherche")
        self.assertEqual((server.DEFAULT_PAGE_CHARS, server.MAX_PAGE_CHARS), (6_000, 40_000))

    def test_webcrawler_url_sans_slash_final(self):
        server = load("mcp_tdd_slash", "http://example.lan/recherche/")
        self.assertEqual(server.BASE_URL, "http://example.lan/recherche")


if __name__ == "__main__":
    unittest.main()
