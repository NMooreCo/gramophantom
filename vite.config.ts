import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The Cloudflare Vite plugin 2.x reads cloudflare.config.ts (the Worker, assets, bindings and cron).
// Nothing from data/catalog/ or any audio file is imported here or placed in a public/ folder:
// the app reads the catalog only through the Worker's /api routes.
export default defineConfig({
  plugins: [react(), cloudflare()],
});
