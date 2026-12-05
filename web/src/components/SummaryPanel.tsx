import { Copy, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { useState } from "react";

import type { Phase } from "../hooks/usePipeline";
import { Markdown } from "./Markdown";
import { Button, Card } from "./ui";

interface SummaryPanelProps {
  phase: Phase;
  text: string;
  error: string | null;
  available: boolean;
  sources: number;
  onResummarize: () => void;
}

export function SummaryPanel({
  phase,
  text,
  error,
  available,
  sources,
  onResummarize,
}: SummaryPanelProps) {
  const [copied, setCopied] = useState(false);
  const running = phase === "summary";

  function copy() {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles className="size-4 text-brand" />
        <p className="text-sm font-medium">Synthèse</p>
        {!available && <span className="text-xs text-muted-foreground">Ollama hors ligne</span>}

        <div className="ml-auto flex gap-2">
          {text && !running && (
            <Button onClick={copy}>
              <Copy className="size-4" />
              {copied ? "Copié" : "Copier"}
            </Button>
          )}
          {available && sources > 0 && !running && (
            <Button variant={text ? "default" : "brand"} onClick={onResummarize}>
              <RefreshCw className="size-4" />
              {text ? "Refaire" : `Synthétiser ${sources} page(s)`}
            </Button>
          )}
        </div>
      </div>

      {error && <p className="mt-3 text-sm text-error">{error}</p>}

      {(text || running) && (
        <div className="mt-3 border-t border-border pt-3 text-sm leading-relaxed">
          <Markdown>{text}</Markdown>
          {running && <Loader2 className="mt-1 inline size-3.5 animate-spin text-muted-foreground" />}
        </div>
      )}
    </Card>
  );
}
