import { fileURLToPath, URL } from "node:url";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { renderShareHead, SHARE_PAGES } from "./src/lib/share-pages";

/**
 * Writes a copy of the built `index.html` per shared page with its own
 * preview tags: `/join/drivers` becomes `dist/join/drivers.html`. nginx
 * serves it with `try_files $uri $uri.html /index.html`
 * (docs/decisions/deploy.md "Share previews"). Same hashed assets, so the
 * app boots as normal.
 */
function shareHeads(): Plugin {
  return {
    name: "cral-share-heads",
    apply: "build",
    writeBundle(options) {
      const dir = options.dir ?? "dist";
      const shell = readFileSync(join(dir, "index.html"), "utf8");
      for (const [route, page] of Object.entries(SHARE_PAGES)) {
        const file = join(dir, `${route.slice(1)}.html`);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, renderShareHead(shell, route, page));
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), shareHeads()],
  // The table and card components import each other as `@/components/ui/...`, as in the admin app.
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: { port: 5174 },
  build: {
    rollupOptions: {
      output: {
        // Libraries change less often than the app: their own chunk stays
        // cached across deploys (review #20, with the lazy portal screens).
        manualChunks: (id) => (id.includes("node_modules") ? "vendor" : undefined),
      },
    },
  },
});
