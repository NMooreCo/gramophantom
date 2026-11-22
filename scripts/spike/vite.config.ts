import { defineConfig } from "vite";

// Dev server for the spike page only (task 6.1). Run it with `npm run spike` from the repo root.
// It has no Cloudflare plugin and no React plugin. `vite build` uses the root vite.config.ts,
// which never references scripts/spike, so the spike cannot reach the production bundle.
export default defineConfig({
  // Relative to the working directory, which is the repo root for `npm run spike`.
  root: "scripts/spike",
  // A separate cache folder so the spike does not disturb the app's pre-bundled dependencies.
  cacheDir: "../../node_modules/.vite-spike",
  server: {
    host: "localhost",
    port: 5199,
    strictPort: true,
    open: false,
  },
  // Pre-bundle the two audio libraries up front. They are imported dynamically by the page, and
  // discovering them late would make Vite reload the page in the middle of a run.
  optimizeDeps: {
    include: ["tone", "signalsmith-stretch"],
  },
});
