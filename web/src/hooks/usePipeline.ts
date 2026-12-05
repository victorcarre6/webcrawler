import { useCallback, useEffect, useRef, useState } from "react";

import {
  fetchCrawl,
  fetchHealth,
  fetchRead,
  fetchSearch,
  startCrawl,
  streamSummary,
  type CrawlDocument,
  type Health,
  type SearchQuery,
  type SearchResponse,
} from "../lib/api";

const HISTORY_KEY = "recherche.historique";
const HISTORY_SIZE = 20;

export type Phase = "idle" | "search" | "harvest" | "summary" | "done" | "error";

export interface Harvested extends CrawlDocument {
  origin: string;
}

export const defaultQuery: SearchQuery = {
  q: "",
  category: "general",
  timeRange: "",
  language: "auto",
  limit: 10,
  includeDomains: [],
  excludeDomains: [],
  deepCrawl: false,
  pagesPerSite: 20,
};

function loadHistory(): string[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function usePipeline() {
  const [health, setHealth] = useState<Health | null>(null);
  const [query, setQuery] = useState<SearchQuery>(defaultQuery);
  const [response, setResponse] = useState<SearchResponse | null>(null);

  const [phase, setPhase] = useState<Phase>("idle");
  const [step, setStep] = useState("");
  const [harvested, setHarvested] = useState<Harvested[]>([]);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const [summary, setSummary] = useState("");
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const [history, setHistory] = useState<string[]>(loadHistory);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    const refresh = () => void fetchHealth().then(setHealth).catch(() => setHealth(null));
    refresh();
    const timer = setInterval(refresh, 30_000);
    return () => clearInterval(timer);
  }, []);

  const patchQuery = useCallback((patch: Partial<SearchQuery>) => {
    setQuery((current) => ({ ...current, ...patch }));
  }, []);

  const cancel = useCallback(() => {
    abort.current?.abort();
    abort.current = null;
    setPhase("idle");
    setStep("");
  }, []);

  const remember = useCallback((term: string) => {
    setHistory((current) => {
      const next = [term, ...current.filter((entry) => entry !== term)].slice(0, HISTORY_SIZE);
      localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  // Une seule page à la fois en aval : un worker NuQ, une page Playwright.
  const harvestPage = useCallback(
    async (url: string, signal: AbortSignal): Promise<Harvested[]> => {
      const page = await fetchRead(url, signal);
      return page.markdown
        ? [{ url: page.url, title: page.title, markdown: page.markdown, origin: url }]
        : [];
    },
    [],
  );

  const harvestSite = useCallback(
    async (url: string, pages: number, signal: AbortSignal): Promise<Harvested[]> => {
      const { id } = await startCrawl(url, pages, signal);

      for (;;) {
        if (signal.aborted) throw new DOMException("annulé", "AbortError");
        const status = await fetchCrawl(id, signal);
        setStep(`crawl de ${new URL(url).hostname} — ${status.completed}/${status.total || pages} pages`);

        if (status.status === "completed" || status.status === "failed" || status.status === "cancelled") {
          return status.documents.map((document) => ({ ...document, origin: url }));
        }
        await sleep(3_000);
      }
    },
    [],
  );

  const run = useCallback(() => {
    const term = query.q.trim();
    if (!term) return;

    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const { signal } = controller;

    setError(null);
    setSummary("");
    setSummaryError(null);
    setHarvested([]);
    setExcluded(new Set());
    setResponse(null);

    void (async () => {
      try {
        setPhase("search");
        setStep("recherche…");
        const found = await fetchSearch({ ...query, q: term }, signal);
        setResponse(found);
        remember(term);

        if (found.results.length === 0) {
          setPhase("done");
          setStep("aucun résultat");
          return;
        }

        setPhase("harvest");
        const collected: Harvested[] = [];

        for (const [index, result] of found.results.entries()) {
          if (signal.aborted) return;
          setStep(
            `${query.deepCrawl ? "crawl" : "lecture"} ${index + 1}/${found.results.length} — ${result.host}`,
          );
          try {
            const documents = query.deepCrawl
              ? await harvestSite(result.url, query.pagesPerSite, signal)
              : await harvestPage(result.url, signal);
            collected.push(...documents);
            setHarvested([...collected]);
          } catch (cause) {
            if (signal.aborted) return;
            // une page ou un site en échec ne doit pas arrêter la récolte
            console.warn("récolte échouée", result.url, cause);
          }
        }

        if (collected.length === 0) {
          setPhase("error");
          setError("Aucune page n'a pu être lue.");
          return;
        }

        if (!health?.ollama) {
          setPhase("done");
          setStep(`${collected.length} page(s) récoltée(s) — synthèse indisponible, Ollama est éteint`);
          return;
        }

        setPhase("summary");
        setStep(`synthèse de ${collected.length} page(s)…`);
        await streamSummary(
          term,
          collected.map((document) => ({
            url: document.url,
            title: document.title,
            markdown: document.markdown,
          })),
          (token) => setSummary((current) => current + token),
          signal,
        );

        setPhase("done");
        setStep(`${collected.length} page(s) récoltée(s)`);
      } catch (cause) {
        if (signal.aborted) return;
        setPhase("error");
        const message = cause instanceof Error ? cause.message : String(cause);
        setError(message);
      } finally {
        if (abort.current === controller) abort.current = null;
      }
    })();
  }, [harvestPage, harvestSite, health, query, remember]);

  // L'exclusion porte sur le résultat d'origine : en crawl profond, une source
  // pèse des dizaines de pages et les écarter une à une serait inutilisable.
  const toggleExcluded = useCallback((origin: string) => {
    setExcluded((current) => {
      const next = new Set(current);
      if (next.has(origin)) next.delete(origin);
      else next.add(origin);
      return next;
    });
  }, []);

  const kept = harvested.filter((document) => !excluded.has(document.origin));

  const resummarize = useCallback(() => {
    if (!health?.ollama || kept.length === 0) return;
    const controller = new AbortController();
    abort.current = controller;
    setSummary("");
    setSummaryError(null);
    setPhase("summary");
    setStep(`synthèse de ${kept.length} page(s)…`);

    streamSummary(
      query.q.trim(),
      kept.map((document) => ({
        url: document.url,
        title: document.title,
        markdown: document.markdown,
      })),
      (token) => setSummary((current) => current + token),
      controller.signal,
    )
      .then(() => setPhase("done"))
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setPhase("done");
        setSummaryError(cause instanceof Error ? cause.message : String(cause));
      });
  }, [health, kept, query.q]);

  return {
    health,
    query,
    patchQuery,
    response,
    phase,
    step,
    harvested,
    kept,
    excluded,
    toggleExcluded,
    error,
    summary,
    summaryError,
    history,
    run,
    cancel,
    resummarize,
  };
}
