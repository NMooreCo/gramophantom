// Smoke tests for the deploy configuration and the repo layout. They read files as text through
// Vite (workerd has no file system, and this file runs in the node project; see vitest.config.ts).

import { describe, expect, it } from "vitest";
import config from "../../cloudflare.config.ts";
import packageJson from "../../package.json?raw";

const worker = (config as { worker: Record<string, unknown> }).worker;

const wranglerFiles = Object.keys(
  import.meta.glob(["/*wrangler*", "/.wrangler/**", "/{src,tests,data,migrations,pipeline,public}/**/*wrangler*"], {
    query: "?raw",
    import: "default",
    eager: true,
  }),
);

const publicFiles = Object.keys(import.meta.glob(["/public/**"], { query: "?raw", import: "default", eager: true }));

describe("cloudflare.config.ts", () => {
  it("names the Worker gramophantom, not the holding-page Worker", () => {
    expect(worker.name).toBe("gramophantom");
    expect(worker.name).not.toBe("gramophantom-holding");
  });

  it("has the three bindings by name", () => {
    expect(Object.keys(worker.env as object).sort()).toEqual(["ASSETS", "AUDIO", "DB"]);
  });

  it("runs the Worker first for exactly the api, audio and mcp paths", () => {
    const assets = worker.assets as { runWorkerFirst: string[]; notFoundHandling: string };
    expect(assets.runWorkerFirst).toEqual(["/api/*", "/audio/*", "/mcp", "/mcp/*"]);
    expect(assets.notFoundHandling).toBe("single-page-application");
  });

  it("has one daily cron trigger at 12:00 UTC", () => {
    const triggers = worker.triggers as unknown[];
    expect(triggers).toHaveLength(1);
    expect(JSON.stringify(triggers)).toContain('"0 12 * * *"');
  });

  it("owns exactly gramophantom.com and www.gramophantom.com, with no r2.dev URL, no bucket custom domain and no presigned URL", () => {
    expect((worker.domains as string[]).slice().sort()).toEqual(["gramophantom.com", "www.gramophantom.com"]);
    const text = JSON.stringify(config).toLowerCase();
    for (const banned of ["r2.dev", "presign", "customdomain"]) {
      expect(text.includes(banned), banned).toBe(false);
    }
  });
});

describe("repo layout", () => {
  it("has no Wrangler config file", () => {
    expect(wranglerFiles).toEqual([]);
  });

  it("has no public/ files, so no catalog or audio file can ship as a static asset", () => {
    expect(publicFiles).toEqual([]);
  });

  it("keeps data/catalog out of the app source", () => {
    const files = import.meta.glob(["/src/app/**/*", "/index.html"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    expect(Object.keys(files).length).toBeGreaterThan(0);
    for (const [path, text] of Object.entries(files)) {
      expect(text.includes("data/catalog"), path).toBe(false);
      expect(text.includes("launch-catalog"), path).toBe(false);
    }
  });

  it("has no npm script that deploys or reaches a remote resource", () => {
    const scripts = (JSON.parse(packageJson) as { scripts: Record<string, string> }).scripts;
    for (const [name, command] of Object.entries(scripts)) {
      expect(command.includes("cf deploy"), name).toBe(false);
      expect(command.includes("--remote"), name).toBe(false);
    }
  });
});
