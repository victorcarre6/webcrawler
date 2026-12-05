import { BookOpen, ExternalLink } from "lucide-react";

import type { Harvested } from "../hooks/usePipeline";
import type { Category, SearchResult } from "../lib/api";
import { Button, Empty } from "./ui";

interface ResultListProps {
  category: Category;
  results: SearchResult[];
  harvested: Harvested[];
  excluded: Set<string>;
  onToggle: (origin: string) => void;
  onOpen: (url: string) => void;
}

function formatDate(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? null
    : date.toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });
}

function ImageGrid({ results }: { results: SearchResult[] }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {results.map((result) => (
        <a
          key={result.url}
          href={result.url}
          target="_blank"
          rel="noreferrer"
          className="group overflow-hidden rounded-xl border border-border bg-muted"
        >
          <img
            src={result.thumbnail ?? result.imageUrl ?? ""}
            alt={result.title}
            loading="lazy"
            className="h-32 w-full object-cover transition group-hover:opacity-90"
          />
          <p className="line-clamp-2 px-2 py-2 text-xs text-muted-foreground">{result.title}</p>
        </a>
      ))}
    </div>
  );
}

export function ResultList({
  category,
  results,
  harvested,
  excluded,
  onToggle,
  onOpen,
}: ResultListProps) {
  if (results.length === 0) {
    return <Empty>Aucun résultat.</Empty>;
  }

  if (category === "images") {
    return <ImageGrid results={results} />;
  }

  return (
    <ul className="divide-y divide-border">
      {results.map((result) => {
        const pages = harvested.filter((document) => document.origin === result.url);
        const kept = !excluded.has(result.url);
        const date = formatDate(result.publishedDate);

        return (
          <li key={result.url} className="flex gap-3 py-3 first:pt-0 last:pb-0">
            <input
              type="checkbox"
              checked={kept}
              onChange={() => onToggle(result.url)}
              disabled={pages.length === 0}
              aria-label={`Garder ${result.title} dans la synthèse`}
              className="mt-1 size-4 shrink-0 accent-[var(--status-ok)] disabled:opacity-40"
            />

            <div className="min-w-0 flex-1">
              <a
                href={result.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-baseline gap-1.5 font-medium text-foreground hover:text-brand"
              >
                <span className="line-clamp-2">{result.title}</span>
                <ExternalLink className="size-3.5 shrink-0 self-center" />
              </a>

              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                <span className="truncate">{result.host}</span>
                {result.engine && <span>· {result.engine}</span>}
                {date && <span>· {date}</span>}
                {pages.length > 0 && (
                  <span className="text-brand">
                    · {pages.length} page{pages.length > 1 ? "s" : ""}
                  </span>
                )}
              </p>

              {result.content && (
                <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">{result.content}</p>
              )}
            </div>

            {pages.length > 0 && (
              <Button onClick={() => onOpen(pages[0].url)} className="self-start">
                <BookOpen className="size-4" />
                Lire
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
