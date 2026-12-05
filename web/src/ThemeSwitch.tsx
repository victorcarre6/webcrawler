import { useState } from "react";

type Theme = "light" | "dark";

// clé propre au projet : deux apps servies sur la même origine ne partagent pas leur choix
const KEY = "firecrawl-recherche-theme";

// choix mémorisé, sinon sombre (quelle que soit la préférence du système)
function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // stockage navigateur indisponible : thème par défaut
  }

  return "dark";
}

// appliqué à l'import, avant le premier rendu : pas de flash de l'autre thème
document.documentElement.dataset.theme = initialTheme();

export default function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>(document.documentElement.dataset.theme as Theme);
  const dark = theme === "dark";

  function toggle() {
    const next: Theme = dark ? "light" : "dark";
    const root = document.documentElement;

    // thème appliqué d'un coup : sans transitions, texte et fonds ne se croisent pas en cours de fondu
    root.classList.add("theme-switching");
    root.dataset.theme = next;
    void document.body.offsetHeight; // force le recalcul des styles avant de rendre les transitions
    root.classList.remove("theme-switching");
    setTheme(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // stockage navigateur indisponible : choix valable pour cette page seulement
    }
  }

  return (
    <button
      className="theme-switch"
      role="switch"
      aria-checked={dark}
      aria-label="Mode sombre"
      title={dark ? "Passer en mode clair" : "Passer en mode sombre"}
      onClick={toggle}
    >
      <span className="theme-knob" aria-hidden="true" />
      <span aria-hidden="true">☀︎</span>
      <span aria-hidden="true">☾︎</span>
    </button>
  );
}
