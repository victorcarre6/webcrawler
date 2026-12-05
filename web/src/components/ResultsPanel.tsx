import { Download, ListOrdered } from "lucide-react";

import type { Harvested } from "../hooks/usePipeline";
import type { SearchResponse } from "../lib/api";
import { ResultList } from "./ResultList";
import { Button, Card } from "./ui";

interface ResultsPanelProps {
  response: SearchResponse | null;
  harvested: Harvested[];
  kept: number;
  excluded: Set<string>;
  onToggle: (origin: string) => void;
  onOpen: (url: string) => void;
  onExport: () => void;
}

export function ResultsPanel({
  response,
  harvested,
  kept,
  excluded,
  onToggle,
  onOpen,
  onExport,
}: ResultsPanelProps) {
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center gap-2">
        <ListOrdered className="size-4 text-brand" />
        <p className="text-sm font-medium">Résultats</p>
        {response && (
          <span className="text-xs text-muted-foreground">
            {response.results.length} trouvé(s)
            {harvested.length > 0 && ` · ${harvested.length} page(s) récoltée(s)`}
          </span>
        )}

        {harvested.length > 0 && (
          <div className="ml-auto flex gap-2">
            <Button onClick={onExport}>
              <Download className="size-4" />
              Exporter {kept}
            </Button>
          </div>
        )}
      </div>

      {response && (
        <div className="mt-3 border-t border-border pt-3">
          <ResultList
            category={response.category}
            results={response.results}
            harvested={harvested}
            excluded={excluded}
            onToggle={onToggle}
            onOpen={onOpen}
          />
        </div>
      )}
    </Card>
  );
}
