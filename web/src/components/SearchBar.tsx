import { Layers, Loader2, Search, X } from "lucide-react";
import type { FormEvent } from "react";

import type { SearchQuery, TimeRange } from "../lib/api";
import { Button, Field, Select } from "./ui";

const timeRanges: { value: TimeRange; label: string }[] = [
  { value: "", label: "Toute période" },
  { value: "day", label: "24 heures" },
  { value: "week", label: "Semaine" },
  { value: "month", label: "Mois" },
  { value: "year", label: "Année" },
];

interface SearchBarProps {
  query: SearchQuery;
  running: boolean;
  onChange: (patch: Partial<SearchQuery>) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

function parseDomains(value: string): string[] {
  return value
    .split(/[\s,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function SearchBar({ query, running, onChange, onSubmit, onCancel }: SearchBarProps) {
  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    onSubmit();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query.q}
            onChange={(event) => onChange({ q: event.target.value })}
            placeholder="Mots-clés ou phrase…"
            aria-label="Requête"
            className="h-11 w-full rounded-lg border py-0 pl-9 pr-3 text-sm outline-none focus-visible:border-brand"
          />
        </div>

        {running ? (
          <Button type="button" onClick={onCancel} className="h-11">
            <X className="size-4" />
            Annuler
          </Button>
        ) : (
          <Button type="submit" variant="brand" disabled={!query.q.trim()} className="h-11 px-5">
            <Search className="size-4" />
            Chercher
          </Button>
        )}
        {running && <Loader2 className="size-4 animate-spin self-center text-muted-foreground" />}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label
          className={
            "flex h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-medium transition " +
            (query.deepCrawl
              ? "border-brand bg-brand/10 text-brand"
              : "border-border bg-muted text-muted-foreground hover:bg-accent")
          }
        >
          <input
            type="checkbox"
            checked={query.deepCrawl}
            onChange={(event) => onChange({ deepCrawl: event.target.checked })}
            className="size-4 accent-[var(--status-ok)]"
          />
          <Layers className="size-4" />
          Deep crawl
        </label>

        {query.deepCrawl && (
          <Field label="Pages par site">
            <Select
              value={String(query.pagesPerSite)}
              onChange={(event) => onChange({ pagesPerSite: Number(event.target.value) })}
            >
              {[10, 20, 50, 100].map((pages) => (
                <option key={pages} value={pages}>
                  {pages}
                </option>
              ))}
            </Select>
          </Field>
        )}

        <Field label="Résultats">
          <Select
            value={String(query.limit)}
            onChange={(event) => onChange({ limit: Number(event.target.value) })}
          >
            {[5, 10, 20, 30].map((limit) => (
              <option key={limit} value={limit}>
                {limit}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Période">
          <Select
            value={query.timeRange}
            onChange={(event) => onChange({ timeRange: event.target.value as TimeRange })}
          >
            {timeRanges.map((range) => (
              <option key={range.value} value={range.value}>
                {range.label}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Domaines gardés">
          <input
            defaultValue={query.includeDomains.join(" ")}
            onBlur={(event) => onChange({ includeDomains: parseDomains(event.target.value) })}
            placeholder="exemple.fr"
            className="h-9 w-36 rounded-lg border px-2 py-0 text-sm outline-none focus-visible:border-brand"
          />
        </Field>

        <Field label="Domaines exclus">
          <input
            defaultValue={query.excludeDomains.join(" ")}
            onBlur={(event) => onChange({ excludeDomains: parseDomains(event.target.value) })}
            placeholder="pinterest.com"
            className="h-9 w-36 rounded-lg border px-2 py-0 text-sm outline-none focus-visible:border-brand"
          />
        </Field>
      </div>
    </form>
  );
}
