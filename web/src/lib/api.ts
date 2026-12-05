export type Category = "general" | "news" | "images" | "videos" | "science" | "it";
export type TimeRange = "" | "day" | "week" | "month" | "year";

export interface SearchResult {
  url: string;
  title: string;
  content: string;
  engine: string;
  host: string;
  publishedDate: string | null;
  thumbnail: string | null;
  imageUrl: string | null;
}

export interface SearchResponse {
  category: Category;
  results: SearchResult[];
  answers: string[];
  suggestions: string[];
  total: number;
}

export interface ReadResponse {
  url: string;
  title: string;
  markdown: string;
  statusCode: number | null;
}

export interface Health {
  searxng: boolean;
  firecrawl: boolean;
  ollama: boolean;
  model: string;
}

export interface CrawlDocument {
  url: string;
  title: string;
  markdown: string;
}

export interface CrawlStatus {
  status: "scraping" | "completed" | "failed" | "cancelled";
  completed: number;
  total: number;
  documents: CrawlDocument[];
}

export interface SearchQuery {
  q: string;
  category: Category;
  timeRange: TimeRange;
  language: string;
  limit: number;
  includeDomains: string[];
  excludeDomains: string[];
  deepCrawl: boolean;
  pagesPerSite: number;
}

async function unwrap<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error ?? `Erreur ${response.status}`);
  return payload as T;
}

export function fetchHealth(): Promise<Health> {
  return fetch("api/health").then(unwrap<Health>);
}

export function fetchSearch(query: SearchQuery, signal?: AbortSignal): Promise<SearchResponse> {
  const params = new URLSearchParams({
    q: query.q,
    category: query.category,
    language: query.language,
    limit: String(query.limit),
  });
  if (query.timeRange) params.set("time_range", query.timeRange);
  for (const domain of query.includeDomains) params.append("include", domain);
  for (const domain of query.excludeDomains) params.append("exclude", domain);

  return fetch(`api/search?${params}`, { signal }).then(unwrap<SearchResponse>);
}

export function fetchRead(url: string, signal?: AbortSignal): Promise<ReadResponse> {
  return fetch("api/read", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url }),
    signal,
  }).then(unwrap<ReadResponse>);
}

export function startCrawl(
  url: string,
  limit: number,
  signal?: AbortSignal,
): Promise<{ id: string }> {
  return fetch("api/crawl", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url, limit, maxDiscoveryDepth: 3 }),
    signal,
  }).then(unwrap<{ id: string }>);
}

export function fetchCrawl(id: string, signal?: AbortSignal): Promise<CrawlStatus> {
  return fetch(`api/crawl/${encodeURIComponent(id)}`, { signal }).then(unwrap<CrawlStatus>);
}

export interface SummarySource {
  url: string;
  title: string;
  markdown: string;
}

// Le flux arrive en texte brut : chaque fragment est rendu dès sa réception.
export async function streamSummary(
  question: string,
  sources: SummarySource[],
  onToken: (token: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch("api/summarize", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ question, sources }),
    signal,
  });

  if (!response.ok || !response.body) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(payload.error ?? `Erreur ${response.status}`);
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) onToken(value);
  }
}
