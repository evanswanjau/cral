import { defineConfig } from "vitest/config";

/**
 * The customer app's unit tests (Phase 7 R6). Node, no DOM: pure shell rules
 * (which menu items or tabs show, and when), not rendering. C1 adds markup
 * checks through `react-dom/server`, so TSX from `@cral/ui/v2` compiles
 * with the automatic JSX runtime.
 */
export default defineConfig({
  esbuild: { jsx: "automatic" },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
