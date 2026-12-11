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

/**
 * First-paint hints in the built HTML head (Phase 7 P1).
 *
 * Fonts: the app renders from JS, so the browser only finds a font when the
 * first render lays out text. Without a preload, Archivo (the headline,
 * about 90 KB) and Instrument Sans (all UI text) start downloading after
 * the JS has run, and the headline waits on them; preloaded, they download
 * alongside the JS. Latin subsets only (latin-ext is fetched only for text
 * that needs it). Only these two: preloading IBM Plex Mono and the logo as
 * well measured worse, as they take bandwidth from the JS. The file names
 * are hashed, so they are read from the bundle; a rename fails the build
 * rather than shipping a preload of a file that isn't there.
 *
 * API: every page calls the API (session, launch switch) as soon as it
 * renders, and the API is another origin, so its connection is opened while
 * the JS downloads. The same default as `src/lib/api.ts`; no hint when the
 * API URL is relative (same origin). No crossorigin attribute: the API
 * calls send the session cookie, which uses the plain connection pool.
 */
const PRELOAD_FONTS = [/^archivo-latin-wdth-normal-[^/]*\.woff2$/, /^instrument-sans-latin-wght-normal-[^/]*\.woff2$/];

function firstPaintHints(): Plugin {
  let base = "/";
  let apiOrigin: string | null = null;
  return {
    name: "cral-first-paint-hints",
    apply: "build",
    configResolved(config) {
      base = config.base;
      const api = config.env.VITE_API_URL ?? "http://localhost:4000";
      apiOrigin = /^https?:\/\//.test(api) ? new URL(api).origin : null;
    },
    transformIndexHtml: {
      order: "post",
      handler(_html, ctx) {
        const files = Object.keys(ctx.bundle ?? {});
        const fonts = PRELOAD_FONTS.map((re) => {
          const file = files.find((f) => re.test(f.slice(f.lastIndexOf("/") + 1)));
          if (!file) throw new Error(`cral-first-paint-hints: no built font matches ${re}`);
          return {
            tag: "link",
            attrs: { rel: "preload", href: base + file, as: "font", type: "font/woff2", crossorigin: "" },
            injectTo: "head" as const,
          };
        });
        const api = apiOrigin ? [{ tag: "link", attrs: { rel: "preconnect", href: apiOrigin }, injectTo: "head" as const }] : [];
        return [...api, ...fonts];
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), firstPaintHints(), marketingHeads()],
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
