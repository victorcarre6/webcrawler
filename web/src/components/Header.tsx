import { House } from "lucide-react";

import type { Health } from "../lib/api";
import { Badge } from "./ui";

const services: { key: keyof Health; label: string }[] = [
  { key: "searxng", label: "SearXNG" },
  { key: "firecrawl", label: "Firecrawl" },
  { key: "ollama", label: "Ollama" },
];

// lien optionnel vers un tableau de bord d'accueil, fixé au build (VITE_HOME_URL)
const HOME_URL: string | undefined = import.meta.env.VITE_HOME_URL;

export function Header({ health }: { health: Health | null }) {
  return (
    <header className="border-b border-border">
      <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-3 px-6 py-4">
        <div className="flex items-center gap-2">
          <img className="size-8" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" />
          {HOME_URL && (
            <a
              href={HOME_URL}
              target="_blank"
              rel="noreferrer"
              title="Ouvrir l'accueil"
              aria-label="Ouvrir l'accueil"
              className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <House className="size-4" />
            </a>
          )}
          <div>
            <h1 className="m-0 font-semibold">Webcrawler</h1>
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
              Firecrawl · SearXNG
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {services.map(({ key, label }) => (
            <Badge
              key={key}
              status={health === null ? "degraded" : health[key] ? "healthy" : "down"}
              label={label}
            />
          ))}
        </div>
      </div>
    </header>
  );
}
