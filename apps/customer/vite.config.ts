import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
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
