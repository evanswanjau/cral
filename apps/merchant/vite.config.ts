import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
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
