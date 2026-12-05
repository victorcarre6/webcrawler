import { Loader2, X } from "lucide-react";

import type { Phase } from "../hooks/usePipeline";
import { Button } from "./ui";

const phaseLabel: Record<Phase, string> = {
  idle: "",
  search: "Recherche",
  harvest: "Récolte",
  summary: "Synthèse",
  done: "Terminé",
  error: "Échec",
};

export function Progress({
  phase,
  step,
  onCancel,
}: {
  phase: Phase;
  step: string;
  onCancel: () => void;
}) {
  if (phase === "idle" || (phase === "done" && !step)) return null;
  const running = phase === "search" || phase === "harvest" || phase === "summary";

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-muted px-3 py-2 text-xs text-muted-foreground">
      {running && <Loader2 className="size-3.5 animate-spin" />}
      <span className="font-medium text-foreground">{phaseLabel[phase]}</span>
      <span className="truncate">{step}</span>

      {running && (
        <Button className="ml-auto h-7 px-2" onClick={onCancel}>
          <X className="size-3.5" />
          Annuler
        </Button>
      )}
    </div>
  );
}
