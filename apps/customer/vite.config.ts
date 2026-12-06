import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderHead } from "./src/lib/head-tags";
import { fullTitle, MARKETING_PAGES, SITE_URL } from "./src/lib/seo-pages";

/**
 * Marketing pages get their own head tags in static HTML (Phase 7 R4):
 * after the build, `dist/index.html` gets Home's tags (no canonical: it is
 * every route's fallback) and each other marketing route gets a copy,
 * `dist/how-it-works.html` and so on, with its own title, description and
 * canonical. nginx serves them with `try_files $uri $uri.html /index.html`
 * (docs/decisions/deploy.md "Share previews"). Same hashed assets, so the
 * app boots as normal.
 */
function marketingHeads(): Plugin {
  return {
    name: "cral-marketing-heads",
    apply: "build",
    writeBundle(options) {
      const dir = options.dir ?? "dist";
      const indexPath = join(dir, "index.html");
      const shell = readFileSync(indexPath, "utf8");
      for (const [path, page] of Object.entries(MARKETING_PAGES)) {
        const tags = { title: fullTitle(page.title), description: page.description };
        if (path === "/") {
          writeFileSync(indexPath, renderHead(shell, tags));
        } else {
          writeFileSync(join(dir, `${path.slice(1)}.html`), renderHead(shell, { ...tags, url: SITE_URL + path }));
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), marketingHeads()],
  server: { port: 5173 },
  build: {
    rollupOptions: {
      output: {
        // React, the router and React Query change less often than the app,
        // so their own chunk stays cached across deploys (R1, after the
        // merchant app). Only these: other libraries (icons) stay with the
        // pages that use them, out of the first route.
        manualChunks: (id) =>
          /[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|@remix-run[\\/]router|@tanstack[\\/](react-query|query-core))[\\/]/.test(id)
            ? "vendor"
            : undefined,
      },
    },
  },
});
