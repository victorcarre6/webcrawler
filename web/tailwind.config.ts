import type { Config } from "tailwindcss";

// noms sémantiques des classes existantes → jetons du thème « verre et mire »
const tokens = {
  background: "--ground",
  foreground: "--ink",
  muted: "--glass-control",
  "muted-foreground": "--muted",
  secondary: "--glass-control",
  "secondary-foreground": "--muted",
  accent: "--glass-control-hover",
  border: "--border",
  brand: "--status-ok",
  "brand-foreground": "--band-label",
  success: "--status-ok",
  error: "--status-critical",
  warning: "--status-warning",
};

// `<alpha-value>` : 1 sans modificateur, 0.1 pour `/10` (mélange avec transparent)
const colors = Object.fromEntries(
  Object.entries(tokens).map(([name, token]) => [
    name,
    `color-mix(in srgb, var(${token}) calc(<alpha-value> * 100%), transparent)`,
  ]),
);

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: "media",
  theme: {
    extend: { colors },
  },
  plugins: [],
} satisfies Config;
