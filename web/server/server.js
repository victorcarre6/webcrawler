import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.PORT ?? 8080);
const SEARXNG_URL = process.env.SEARXNG_URL ?? "http://searxng:8080";
const FIRECRAWL_URL = process.env.FIRECRAWL_URL ?? "http://api:3002";
const OLLAMA_URL = process.env.OLLAMA_URL ?? "http://ollama:11434";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL ?? "qwen3.8:27b";
const NUM_CTX = Number(process.env.OLLAMA_NUM_CTX ?? 16_384);
const MAX_SOURCES = Number(process.env.SUMMARY_MAX_SOURCES ?? 20);
const MAX_CONTEXT_CHARS = Number(process.env.SUMMARY_MAX_CHARS ?? 40_000);
const STATIC_ROOT = fileURLToPath(new URL("../dist/", import.meta.url));

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
};

const CATEGORIES = new Set(["general", "news", "images", "videos", "science", "it"]);
const TIME_RANGES = new Set(["", "day", "week", "month", "year"]);

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    "cache-control": "no-store",
  });
  res.end(payload);
}

async function readBody(req, limit = 1_000_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error("corps de requête trop volumineux");
    chunks.push(chunk);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function domainFilter(list) {
  const domains = (list ?? [])
    .map((entry) => String(entry).trim().toLowerCase().replace(/^www\./, ""))
    .filter(Boolean);
  return domains.length ? domains : null;
}

function matchesDomain(url, domains) {
  const host = hostOf(url).toLowerCase();
  return domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

// SearXNG : la recherche multi-catégories que Firecrawl ne sait pas exposer par requête.
async function search(params) {
  const category = CATEGORIES.has(params.category) ? params.category : "general";
  const timeRange = TIME_RANGES.has(params.timeRange ?? "") ? params.timeRange : "";
  const query = new URLSearchParams({
    q: params.q,
    format: "json",
    categories: category,
    language: params.language || "auto",
    safesearch: "0",
  });
  if (timeRange) query.set("time_range", timeRange);

  const response = await fetch(`${SEARXNG_URL}/search?${query}`, {
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`SearXNG a répondu ${response.status}`);
  const payload = await response.json();

  const include = domainFilter(params.includeDomains);
  const exclude = domainFilter(params.excludeDomains);
  const limit = Math.min(Math.max(Number(params.limit) || 10, 1), 50);

  const results = (payload.results ?? [])
    .filter((result) => result.url)
    .filter((result) => !include || matchesDomain(result.url, include))
    .filter((result) => !exclude || !matchesDomain(result.url, exclude))
    .slice(0, limit)
    .map((result) => ({
      url: result.url,
      title: result.title ?? result.url,
      content: result.content ?? "",
      engine: result.engine ?? "",
      host: hostOf(result.url),
      publishedDate: result.publishedDate ?? null,
      thumbnail: result.thumbnail_src ?? result.img_src ?? null,
      imageUrl: result.img_src ?? null,
    }));

  return {
    category,
    results,
    answers: payload.answers ?? [],
    suggestions: (payload.suggestions ?? []).slice(0, 6),
    total: payload.number_of_results ?? results.length,
  };
}

// Firecrawl : la lecture d'une page en Markdown.
async function read(url) {
  const response = await fetch(`${FIRECRAWL_URL}/v2/scrape`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer local" },
    body: JSON.stringify({
      url,
      formats: ["markdown"],
      onlyMainContent: true,
      timeout: 60_000,
    }),
    signal: AbortSignal.timeout(120_000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.success) {
    throw new Error(payload.error ?? `Firecrawl a répondu ${response.status}`);
  }
  return {
    url,
    title: payload.data?.metadata?.title ?? url,
    markdown: payload.data?.markdown ?? "",
    statusCode: payload.data?.metadata?.statusCode ?? null,
  };
}

// Firecrawl : crawl d'un site entier, asynchrone, suivi par le client.
async function startCrawl({ url, limit, maxDiscoveryDepth }) {
  const response = await fetch(`${FIRECRAWL_URL}/v2/crawl`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer local" },
    body: JSON.stringify({
      url,
      limit: Math.min(Math.max(Number(limit) || 20, 1), 200),
      // v2 a renommé maxDepth : la clé inconnue fait échouer la requête entière
      maxDiscoveryDepth: Math.min(Math.max(Number(maxDiscoveryDepth) || 2, 1), 5),
      scrapeOptions: { formats: ["markdown"], onlyMainContent: true },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.success) {
    throw new Error(payload.error ?? `Firecrawl a répondu ${response.status}`);
  }
  return { id: payload.id };
}

async function crawlStatus(id) {
  const response = await fetch(`${FIRECRAWL_URL}/v2/crawl/${encodeURIComponent(id)}`, {
    headers: { authorization: "Bearer local" },
    signal: AbortSignal.timeout(60_000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error ?? `Firecrawl a répondu ${response.status}`);

  return {
    status: payload.status ?? "scraping",
    completed: payload.completed ?? 0,
    total: payload.total ?? 0,
    documents: (payload.data ?? [])
      .filter((entry) => entry.markdown)
      .map((entry) => ({
        url: entry.metadata?.sourceURL ?? entry.metadata?.url ?? "",
        title: entry.metadata?.title ?? entry.metadata?.sourceURL ?? "",
        markdown: entry.markdown,
      })),
  };
}

const SUMMARY_PROMPT = [
  "Tu réponds en français, de façon factuelle et brève.",
  "Utilise uniquement les sources numérotées fournies.",
  "Cite les sources utilisées sous la forme [1], [2] au fil du texte.",
  "Si les sources ne permettent pas de répondre, dis-le au lieu de deviner.",
].join(" ");

// Ollama : synthèse en flux, toujours déclenchée par l'utilisateur.
async function summarize(res, { question, sources }) {
  // La fenêtre du modèle est fixée plus bas : le contexte est borné avant l'envoi,
  // sinon un crawl profond le dépasserait sans avertissement.
  const kept = (sources ?? []).slice(0, MAX_SOURCES);
  const budget = Math.floor(MAX_CONTEXT_CHARS / Math.max(kept.length, 1));
  const context = kept
    .map((source, index) => `[${index + 1}] ${source.title}\n${source.url}\n${(source.markdown ?? "").slice(0, budget)}`)
    .join("\n\n---\n\n");
  const dropped = (sources ?? []).length - kept.length;

  const upstream = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: OLLAMA_MODEL,
      stream: true,
      think: false,
      options: { num_ctx: NUM_CTX },
      messages: [
        { role: "system", content: SUMMARY_PROMPT },
        { role: "user", content: `Question : ${question}\n\nSources :\n\n${context}` },
      ],
    }),
    signal: AbortSignal.timeout(600_000),
  });

  if (!upstream.ok || !upstream.body) {
    throw new Error(`Ollama a répondu ${upstream.status}`);
  }

  res.writeHead(200, {
    "content-type": "text/plain; charset=utf-8",
    "cache-control": "no-store",
    "x-accel-buffering": "no",
  });

  if (dropped > 0) {
    res.write(`(synthèse sur les ${kept.length} premières sources, ${dropped} écartées faute de place)\n\n`);
  }

  let buffer = "";
  for await (const chunk of upstream.body) {
    buffer += Buffer.from(chunk).toString("utf8");
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const token = JSON.parse(line).message?.content;
        if (token) res.write(token);
      } catch {
        // ligne partielle ou bruit : ignorée, le flux continue
      }
    }
  }
  res.end();
}

async function probe(url, options = {}) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(4_000), ...options });
    return response.ok;
  } catch {
    return false;
  }
}

async function health() {
  const [searxng, firecrawl, ollama] = await Promise.all([
    probe(`${SEARXNG_URL}/healthz`),
    probe(`${FIRECRAWL_URL}/v0/health/readiness`),
    probe(`${OLLAMA_URL}/api/tags`),
  ]);
  return { searxng, firecrawl, ollama, model: OLLAMA_MODEL };
}

async function serveStatic(res, pathname) {
  const relative = pathname === "/" ? "index.html" : normalize(pathname).replace(/^(\.\.[/\\])+/, "").slice(1);
  const target = join(STATIC_ROOT, relative);
  if (!target.startsWith(STATIC_ROOT)) {
    return sendJson(res, 403, { error: "chemin refusé" });
  }
  try {
    const file = await readFile(target);
    res.writeHead(200, { "content-type": MIME[extname(target)] ?? "application/octet-stream" });
    res.end(file);
  } catch {
    // application à page unique : toute route inconnue rend l'index
    const index = await readFile(join(STATIC_ROOT, "index.html")).catch(() => null);
    if (!index) return sendJson(res, 404, { error: "interface non construite" });
    res.writeHead(200, { "content-type": MIME[".html"] });
    res.end(index);
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");

  try {
    if (url.pathname === "/api/health") {
      return sendJson(res, 200, await health());
    }

    if (url.pathname === "/api/search" && req.method === "GET") {
      const q = url.searchParams.get("q")?.trim();
      if (!q) return sendJson(res, 400, { error: "requête vide" });
      return sendJson(res, 200, await search({
        q,
        category: url.searchParams.get("category") ?? "general",
        timeRange: url.searchParams.get("time_range") ?? "",
        language: url.searchParams.get("language") ?? "auto",
        limit: url.searchParams.get("limit"),
        includeDomains: url.searchParams.getAll("include"),
        excludeDomains: url.searchParams.getAll("exclude"),
      }));
    }

    if (url.pathname === "/api/read" && req.method === "POST") {
      const { url: target } = await readBody(req);
      if (!target) return sendJson(res, 400, { error: "url manquante" });
      return sendJson(res, 200, await read(target));
    }

    if (url.pathname === "/api/crawl" && req.method === "POST") {
      const body = await readBody(req);
      if (!body.url) return sendJson(res, 400, { error: "url manquante" });
      return sendJson(res, 200, await startCrawl(body));
    }

    if (url.pathname.startsWith("/api/crawl/") && req.method === "GET") {
      return sendJson(res, 200, await crawlStatus(url.pathname.slice("/api/crawl/".length)));
    }

    if (url.pathname === "/api/summarize" && req.method === "POST") {
      const body = await readBody(req, 4_000_000);
      if (!body.question || !body.sources?.length) {
        return sendJson(res, 400, { error: "question ou sources manquantes" });
      }
      return await summarize(res, body);
    }

    if (req.method !== "GET") return sendJson(res, 405, { error: "méthode refusée" });
    return await serveStatic(res, url.pathname);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (res.headersSent) return res.end();
    return sendJson(res, 502, { error: message });
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`recherche: http://0.0.0.0:${PORT} (searxng=${SEARXNG_URL}, firecrawl=${FIRECRAWL_URL}, ollama=${OLLAMA_URL})`);
});
