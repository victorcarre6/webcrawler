import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // servie par le gateway Nginx sous /recherche/, qui retire ce préfixe avant le backend
  base: "/recherche/",
  plugins: [react()],
  server: { proxy: { "/api": "http://localhost:8080" } },
});
