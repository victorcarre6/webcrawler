// Tests TDD de web/server/server.js : process enfant réel, amont simulé (SearXNG, Firecrawl,
// Ollama) par un serveur HTTP local. Ni réseau, ni hôte, ni LLM. Lancé par `make test`.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

const SERVER = fileURLToPath(new URL("../../web/server/server.js", import.meta.url));

// dernier contexte reçu par le faux Ollama, pour vérifier ce que Node lui envoie
let lastPrompt = "";

const upstream = createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
  const path = req.url.split("?")[0];
  const json = (status, payload) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(payload));
  };

  // sondes de santé
  if (["/healthz", "/v0/health/readiness", "/api/tags"].includes(path)) return json(200, {});

  // SearXNG
  if (path === "/search") {
    return json(200, {
      results: [
        { url: "https://www.example.com/a", title: "A", content: "a", engine: "e1" },
        { url: "https://docs.example.org/b", title: "B", engine: "e2" },
        { url: "https://example.net/c", title: "C" },
        { title: "sans url" },
      ],
      suggestions: ["s1", "s2", "s3", "s4", "s5", "s6", "s7"],
    });
  }

  // Firecrawl
  if (path === "/v2/scrape") {
    if (body.url === "https://example.com/absente") return json(404, { success: false, error: "page absente" });
    return json(200, { success: true, data: { markdown: "# Titre", metadata: { title: "T", statusCode: 200 } } });
  }
  if (path === "/v2/crawl") return json(200, { success: true, id: "job-1", seen: body });
  if (path.startsWith("/v2/crawl/")) {
    return json(200, {
      status: "completed",
      completed: 2,
      total: 2,
      data: [
        { markdown: "p1", metadata: { sourceURL: "https://example.com/1", title: "P1" } },
        { markdown: "", metadata: { sourceURL: "https://example.com/vide" } },
      ],
    });
  }

  // Ollama : flux NDJSON, une ligne de bruit au milieu
  if (path === "/api/chat") {
    lastPrompt = body.messages.at(-1).content;
    res.writeHead(200, { "content-type": "application/x-ndjson" });
    res.write(`${JSON.stringify({ message: { content: "Réponse " } })}\n`);
    res.write("pas du json\n");
    res.end(`${JSON.stringify({ message: { content: "[1]" } })}\n`);
    return undefined;
  }

  return json(404, { error: "route simulée inconnue" });
});

async function freePort() {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address();
  probe.close();
  await once(probe, "close");
  return port;
}

// lance server.js avec un environnement explicite ; résout sur sa ligne de démarrage
async function launch(env) {
  const port = await freePort();
  const child = spawn("node", [SERVER], {
    env: { PATH: process.env.PATH, PORT: String(port), ...env },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const [banner] = await once(child.stdout, "data");
  return { child, banner: banner.toString(), base: `http://127.0.0.1:${port}/api` };
}

const children = [];
let mock;
let dead;
let up;
let down;

before(async () => {
  upstream.listen(0, "127.0.0.1");
  await once(upstream, "listening");
  mock = `http://127.0.0.1:${upstream.address().port}`;
  dead = `http://127.0.0.1:${await freePort()}`;

  // chaque variable lue est fixée : aucun résultat ne dépend d'un défaut du code
  const tuning = { OLLAMA_MODEL: "modele-test", OLLAMA_NUM_CTX: "2048", SUMMARY_MAX_SOURCES: "2", SUMMARY_MAX_CHARS: "100" };
  up = await launch({ SEARXNG_URL: mock, FIRECRAWL_URL: mock, OLLAMA_URL: mock, ...tuning });
  down = await launch({ SEARXNG_URL: dead, FIRECRAWL_URL: dead, OLLAMA_URL: dead, ...tuning });
  children.push(up.child, down.child);
});

after(() => {
  for (const child of children) child.kill();
  upstream.close();
});

const post = (url, body) =>
  fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("api/search", () => {
  test("filtre include/exclude, écarte les résultats sans url, coupe les suggestions", async () => {
    const response = await fetch(`${up.base}/search?q=x&include=example.com&include=example.org&exclude=docs.example.org`);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(body.results.map((r) => r.host), ["example.com"]);
    assert.equal(body.suggestions.length, 6);
    assert.equal(body.category, "general");
  });

  test("limit borné à 1 au minimum, catégorie inconnue ramenée à general", async () => {
    const body = await (await fetch(`${up.base}/search?q=x&limit=-5&category=inconnue`)).json();
    assert.equal(body.results.length, 1);
    assert.equal(body.category, "general");
  });

  test("requête vide → 400", async () => {
    assert.equal((await fetch(`${up.base}/search?q=%20`)).status, 400);
  });

  test("SearXNG en panne → 502 avec erreur", async () => {
    const response = await fetch(`${down.base}/search?q=x`);
    assert.equal(response.status, 502);
    assert.ok((await response.json()).error);
  });
});

describe("api/read", () => {
  test("rend le Markdown et le titre", async () => {
    const body = await (await post(`${up.base}/read`, { url: "https://example.com/p" })).json();
    assert.deepEqual(body, { url: "https://example.com/p", title: "T", markdown: "# Titre", statusCode: 200 });
  });

  test("erreur Firecrawl relayée en 502", async () => {
    const response = await post(`${up.base}/read`, { url: "https://example.com/absente" });
    assert.equal(response.status, 502);
    assert.equal((await response.json()).error, "page absente");
  });

  test("url manquante → 400", async () => {
    assert.equal((await post(`${up.base}/read`, {})).status, 400);
  });
});

describe("api/crawl", () => {
  test("démarrage puis état : documents sans Markdown écartés", async () => {
    const { id } = await (await post(`${up.base}/crawl`, { url: "https://example.com" })).json();
    assert.equal(id, "job-1");
    const status = await (await fetch(`${up.base}/crawl/${id}`)).json();
    assert.equal(status.status, "completed");
    assert.deepEqual(status.documents, [{ url: "https://example.com/1", title: "P1", markdown: "p1" }]);
  });

  test("Firecrawl en panne → 502", async () => {
    assert.equal((await post(`${down.base}/crawl`, { url: "https://example.com" })).status, 502);
  });
});

describe("api/summarize", () => {
  const sources = [1, 2, 3].map((n) => ({ url: `https://example.com/${n}`, title: `S${n}`, markdown: "x".repeat(500) }));

  test("SUMMARY_MAX_SOURCES et SUMMARY_MAX_CHARS bornent le contexte, l'écart est annoncé", async () => {
    const text = await (await post(`${up.base}/summarize`, { question: "q", sources })).text();
    assert.equal(text, "(synthèse sur les 2 premières sources, 1 écartées faute de place)\n\nRéponse [1]");
    assert.equal(lastPrompt.match(/^\[\d+\] /gm).length, 2);
    assert.ok(!lastPrompt.includes("x".repeat(51)));
  });

  test("question ou sources manquantes → 400", async () => {
    assert.equal((await post(`${up.base}/summarize`, { question: "q", sources: [] })).status, 400);
  });

  test("Ollama en panne → 502", async () => {
    assert.equal((await post(`${down.base}/summarize`, { question: "q", sources })).status, 502);
  });
});

describe("api/health", () => {
  test("amont joignable : tout à true, modèle rapporté", async () => {
    const body = await (await fetch(`${up.base}/health`)).json();
    assert.deepEqual(body, { searxng: true, firecrawl: true, ollama: true, model: "modele-test" });
  });

  test("amont en panne : chaque service signalé à false", async () => {
    const body = await (await fetch(`${down.base}/health`)).json();
    assert.deepEqual(body, { searxng: false, firecrawl: false, ollama: false, model: "modele-test" });
  });
});

describe("défauts du code", () => {
  test("URL amont par défaut : noms de service Compose, aucun hôte", async () => {
    const bare = await launch({});
    children.push(bare.child);
    assert.match(bare.banner, /\(searxng=http:\/\/searxng:8080, firecrawl=http:\/\/api:3002, ollama=http:\/\/ollama:11434\)/);
  });

  test("SUMMARY_MAX_SOURCES vaut 20 par défaut", async () => {
    const plain = await launch({ SEARXNG_URL: mock, FIRECRAWL_URL: mock, OLLAMA_URL: mock });
    children.push(plain.child);
    const many = Array.from({ length: 21 }, (_, n) => ({ url: `https://example.com/${n}`, title: `S${n}`, markdown: "m" }));
    const text = await (await post(`${plain.base}/summarize`, { question: "q", sources: many })).text();
    assert.ok(text.startsWith("(synthèse sur les 20 premières sources, 1 écartées"));
  });
});
