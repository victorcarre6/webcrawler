import { Clock } from "lucide-react";
import { useState } from "react";

import { ErrorBoundary } from "./components/ErrorBoundary";
import { Header } from "./components/Header";
import { Progress } from "./components/Progress";
import { ReaderPanel } from "./components/ReaderPanel";
import { ResultsPanel } from "./components/ResultsPanel";
import { SearchBar } from "./components/SearchBar";
import { SummaryPanel } from "./components/SummaryPanel";
import { usePipeline } from "./hooks/usePipeline";

function exportJson(payload: unknown, name: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export function App() {
  const pipeline = usePipeline();
  const [openUrl, setOpenUrl] = useState<string | null>(null);
  const open = pipeline.harvested.find((document) => document.url === openUrl);

  const running =
    pipeline.phase === "search" || pipeline.phase === "harvest" || pipeline.phase === "summary";

  return (
    <div className="min-h-screen text-foreground">
      <Header health={pipeline.health} />

      <main className="mx-auto w-full max-w-7xl px-6 py-6">
        <SearchBar
          query={pipeline.query}
          running={running}
          onChange={pipeline.patchQuery}
          onSubmit={pipeline.run}
          onCancel={pipeline.cancel}
        />

        <div className="mt-4 space-y-3">
          <Progress phase={pipeline.phase} step={pipeline.step} onCancel={pipeline.cancel} />

          {pipeline.error && (
            <p className="rounded-md border border-error/40 bg-error/10 px-3 py-2 text-sm text-error">
              {pipeline.error}
            </p>
          )}

          {pipeline.health && !pipeline.health.searxng && (
            <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
              SearXNG injoignable.
            </p>
          )}

          {pipeline.history.length > 0 && !pipeline.response && (
            <div className="flex flex-wrap items-center gap-2">
              <Clock className="size-4 text-muted-foreground" />
              {pipeline.history.slice(0, 8).map((entry) => (
                <button
                  key={entry}
                  onClick={() => {
                    pipeline.patchQuery({ q: entry });
                    setTimeout(pipeline.run, 0);
                  }}
                  className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground hover:bg-accent"
                >
                  {entry}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="mt-5 grid items-start gap-5 lg:grid-cols-2">
          <ErrorBoundary>
            <ResultsPanel
              response={pipeline.response}
              harvested={pipeline.harvested}
              kept={pipeline.kept.length}
              excluded={pipeline.excluded}
              onToggle={pipeline.toggleExcluded}
              onOpen={setOpenUrl}
              onExport={() =>
                exportJson(
                  pipeline.kept.map((document) => ({
                    url: document.url,
                    title: document.title,
                    origine: document.origin,
                    markdown: document.markdown,
                  })),
                  "recolte.json",
                )
              }
            />
          </ErrorBoundary>

          <div className="space-y-4 lg:sticky lg:top-6">
            <SummaryPanel
              phase={pipeline.phase}
              text={pipeline.summary}
              error={pipeline.summaryError}
              available={pipeline.health?.ollama ?? false}
              sources={pipeline.kept.length}
              onResummarize={pipeline.resummarize}
            />

            {open && (
              <div className="h-[32rem]">
                <ReaderPanel
                  document={{ ...open, statusCode: null }}
                  onClose={() => setOpenUrl(null)}
                />
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
