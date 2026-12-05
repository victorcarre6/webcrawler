import { Check, Copy, Download, X } from "lucide-react";
import { useState } from "react";

import type { ReadResponse } from "../lib/api";
import { Markdown } from "./Markdown";
import { Button, Card } from "./ui";

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export function ReaderPanel({
  document: page,
  onClose,
}: {
  document: ReadResponse;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  function copy() {
    void navigator.clipboard.writeText(page.markdown).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <Card className="flex h-full flex-col overflow-hidden">
      <div className="flex items-start gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="m-0 truncate text-sm font-semibold">{page.title}</h2>
          <a
            href={page.url}
            target="_blank"
            rel="noreferrer"
            className="truncate text-xs text-muted-foreground hover:text-brand"
          >
            {page.url}
          </a>
        </div>

        <Button onClick={copy} title="Copier le Markdown">
          {copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
        </Button>
        <Button
          onClick={() => download(`${page.title.slice(0, 60)}.md`, page.markdown, "text/markdown")}
          title="Télécharger le Markdown"
        >
          <Download className="size-4" />
        </Button>
        <Button onClick={onClose} title="Fermer">
          <X className="size-4" />
        </Button>
      </div>

      <div className="flex-1 overflow-auto px-4 py-3 text-sm leading-relaxed text-foreground">
        {page.markdown ? <Markdown>{page.markdown}</Markdown> : "Page vide."}
      </div>
    </Card>
  );
}
