import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * The merchant app's unit tests (review finding #16). Node, no DOM: the
 * suites cover logic that costs money or leaks data when wrong - the
 * session storage switch, the 401 refresh-and-retry, money labels - not
 * rendering. Browser globals a suite needs are stubbed in that suite.
 * Phase 7 M1 adds markup checks through `react-dom/server`, so TSX from
 * `@cral/ui/v2` compiles with the automatic JSX runtime.
 */
export default defineConfig({
  esbuild: { jsx: "automatic" },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
