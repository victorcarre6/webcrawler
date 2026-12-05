"""Capture the Webcrawler interface on fictitious data, in both themes.

Usage (Playwright and its Chromium installed in a dedicated venv):
    $PLAYWRIGHT_VENV/bin/python scripts/capture.py

Builds web/, starts the real web/server/server.js on the TNR mock upstream (SearXNG,
Firecrawl, Ollama) fed with fixtures/demo-search.json, runs one search through the
interface and writes docs/screenshots/{view}-{theme}.png for view in empty, results,
reader and theme in dark, light. Nothing leaves the machine.
"""

import json
import os
import subprocess
import sys
import threading
from http.server import ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
sys.dont_write_bytecode = True  # no __pycache__ left in tests/ by the import below
sys.path.insert(0, str(ROOT / "tests" / "tnr"))
import harness  # noqa: E402  (TNR mock upstream, reused as the demo backend)

FIXTURE = ROOT / "fixtures" / "demo-search.json"
NODE_SERVER = ROOT / "web" / "server" / "server.js"
OUT_DIR = ROOT / "docs" / "screenshots"

THEMES = ["dark", "light"]
THEME_KEY = "firecrawl-recherche-theme"  # localStorage key read by web/src/ThemeSwitch.tsx
BASE_PATH = "/recherche/"  # Vite base; the gateway strips it before the backend
VIEWPORT = {"width": 1280, "height": 800}


class DemoUpstream(harness.Upstream):
    """TNR mock upstream, with the summary streamed exactly as written in the fixture."""

    def do_POST(self):
        if self.path != "/api/chat":
            return super().do_POST()

        # Ollama: NDJSON stream of the fixture tokens
        self._body()
        self.send_response(200)
        self.send_header("content-type", "application/x-ndjson")
        self.end_headers()
        for token in self.server.case["upstream"]["ollama"]:
            line = json.dumps({"message": {"content": token}}) + "\n"
            self.wfile.write(line.encode())

        return None


def start_upstream(fixture: dict) -> ThreadingHTTPServer:
    """Serve the fixture as SearXNG, Firecrawl and Ollama on a free local port."""

    # same case shape as data/tnr/cases.json
    server = ThreadingHTTPServer(("127.0.0.1", 0), DemoUpstream)
    server.case = {
        "id": "demo",
        "upstream": {
            "search": fixture["search"],
            "pages": fixture["pages"],
            "crawl": [],
            "ollama": fixture["summary"],
        },
    }
    threading.Thread(target=server.serve_forever, daemon=True).start()

    return server


def start_node(upstream_url: str, model: str) -> tuple[subprocess.Popen, int]:
    """Run web/server/server.js against the mock upstream; it also serves web/dist."""

    port = harness.free_port()
    env = {
        "PATH": os.environ["PATH"],
        "PORT": str(port),
        "SEARXNG_URL": upstream_url,
        "FIRECRAWL_URL": upstream_url,
        "OLLAMA_URL": upstream_url,
        "OLLAMA_MODEL": model,
    }
    child = subprocess.Popen(["node", str(NODE_SERVER)], env=env, stdout=subprocess.DEVNULL)
    harness.wait_port(port)

    return child, port


def strip_base(route) -> None:
    """Forward /recherche/... to the backend root, as the Nginx gateway does."""

    url = route.request.url.replace(BASE_PATH, "/", 1)
    route.fulfill(response=route.fetch(url=url))


def shoot(page, path: Path) -> None:
    """
    Screenshot the whole page once network, fonts and paint have settled.

    The viewport grows to the document height instead of using full_page: fixed
    elements (background grid, theme switch) would otherwise stay at the first screen.
    """

    # settle, without the focus ring or hover state of the last control used
    page.evaluate("document.activeElement?.blur()")
    page.mouse.move(0, VIEWPORT["height"] - 1)
    page.wait_for_load_state("networkidle")
    page.evaluate("document.fonts.ready")
    page.wait_for_timeout(300)

    # viewport as tall as the document, then back to the base size
    height = page.evaluate("document.documentElement.scrollHeight")
    page.set_viewport_size({"width": VIEWPORT["width"], "height": max(VIEWPORT["height"], height)})
    page.wait_for_timeout(100)
    page.screenshot(path=path)
    page.set_viewport_size(VIEWPORT)


def capture_theme(browser, url: str, fixture: dict, theme: str) -> list[Path]:
    """Capture the empty screen, the results with their summary, and the reader, for one theme."""

    # fresh context: theme stored before the app script reads it, empty search history
    context = browser.new_context(viewport=VIEWPORT, locale="en-US", timezone_id="UTC")
    context.add_init_script(f"localStorage.setItem('{THEME_KEY}', '{theme}')")
    context.route(f"**{BASE_PATH}**", strip_base)
    page = context.new_page()
    written = []

    # empty screen, service status loaded
    page.goto(url)
    empty_path = OUT_DIR / f"empty-{theme}.png"
    shoot(page, empty_path)
    written.append(empty_path)

    # one search through the real form, until the summary has streamed in
    query_field = page.get_by_label("Requête")
    query_field.fill(fixture["query"])
    query_field.press("Enter")
    last_sentence = fixture["summary"][-1].split("[")[0].strip()
    page.get_by_text(last_sentence, exact=False).wait_for()
    results_path = OUT_DIR / f"results-{theme}.png"
    shoot(page, results_path)
    written.append(results_path)

    # reader on the first harvested page
    page.get_by_role("button", name="Lire").first.click()
    page.get_by_title("Fermer").wait_for()
    reader_path = OUT_DIR / f"reader-{theme}.png"
    shoot(page, reader_path)
    written.append(reader_path)

    context.close()

    return written


def main() -> None:
    """Build, start the demo backend and capture every view in every theme."""

    # build the interface served by server.js
    subprocess.run(["npm", "run", "build"], cwd=ROOT / "web", check=True, stdout=subprocess.DEVNULL)
    fixture = json.loads(FIXTURE.read_text())
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    # demo backend: mock upstream + real server.js
    upstream = start_upstream(fixture)
    upstream_url = f"http://127.0.0.1:{upstream.server_address[1]}"
    node, port = start_node(upstream_url, fixture["model"])
    url = f"http://127.0.0.1:{port}{BASE_PATH}"

    # capture both themes
    written = []
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch()
            for theme in THEMES:
                written += capture_theme(browser, url, fixture, theme)
            browser.close()
    finally:
        node.terminate()
        node.wait()
        upstream.shutdown()
        upstream.server_close()

    # logging
    log_content = f"wrote {len(written)} screenshots to {OUT_DIR.relative_to(ROOT)}"
    print(log_content)


if __name__ == "__main__":
    main()
