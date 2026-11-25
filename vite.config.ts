import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import type { HtmlTagDescriptor, Plugin } from "vite";
import { FIRST_VIEWPORT_FONTS } from "./src/app/styles/firstViewportFonts.ts";
// The Cloudflare Vite plugin 2.x reads cloudflare.config.ts (the Worker, assets, bindings and cron).
// Nothing from data/catalog/ or any audio file is imported here or placed in a public/ folder:
// the app reads the catalog only through the Worker's /api routes.

/**
 * first-load R5: preloads the shop floor's first-viewport fonts from the built index.html. Each file name must
 * match exactly one built asset (the same hashed file the @font-face rules use), or the build fails.
 */
function preloadFonts(files: readonly string[]): Plugin {
  return {
    name: "gramophantom-preload-fonts",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        const bundle = ctx.bundle;
        if (bundle === undefined) return [];
        const assets = Object.values(bundle).filter((o) => o.type === "asset");
        const tags: HtmlTagDescriptor[] = [];
        for (const file of files) {
          const hits = assets.filter((a) => {
            const names: readonly string[] = (a as { names?: readonly string[] }).names ?? [];
            return names.some((n) => n.split("/").pop() === file);
          });
          if (hits.length !== 1) throw new Error(`preload-fonts: ${file} matches ${hits.length} built files, expected 1`);
          tags.push({
            tag: "link",
            attrs: { rel: "preload", as: "font", type: "font/woff2", href: `/${(hits[0] as { fileName: string }).fileName}`, crossorigin: "" },
            injectTo: "head",
          });
        }
        return tags;
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), cloudflare(), preloadFonts(FIRST_VIEWPORT_FONTS)],
});
