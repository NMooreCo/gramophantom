import { bindings, defineConfig, triggers } from "cf/config";

// No `domains`, no r2.dev setting, no bucket custom domain, no presigned URLs.
// `gramophantom-holding` keeps gramophantom.com until launch.
export default defineConfig({
  worker: {
    name: "gramophantom",
    compatibilityDate: "2026-11-20",
    entrypoint: "src/worker/index.ts",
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
