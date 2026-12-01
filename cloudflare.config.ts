import { bindings, defineConfig, triggers } from "cf/config";

// The shop Worker owns gramophantom.com and www.gramophantom.com.
// No r2.dev setting, no bucket custom domain, no presigned URLs.
export default defineConfig({
  worker: {
    name: "gramophantom",
    compatibilityDate: "2026-11-20",
    entrypoint: "src/worker/index.ts",
    domains: ["gramophantom.com", "www.gramophantom.com"],
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*", "/audio/*", "/mcp", "/mcp/*"],
    },
    env: {
      ASSETS: bindings.assets(),
      DB: bindings.d1({ name: "gramophantom-catalog" }),
      AUDIO: bindings.r2({ name: "gramophantom-audio" }),
    },
    triggers: [triggers.scheduled({ schedule: "0 12 * * *" })],
  },
});
