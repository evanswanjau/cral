import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * The admin app's unit tests (Phase 7 R6). Node, no DOM: pure shell rules
 * (which menu items or tabs show, and when), not rendering. Phase 7 O2a
 * adds markup checks of the review kit through `react-dom/server`, so TSX
 * from `@cral/ui/v2` compiles with the automatic JSX runtime.
 */
export default defineConfig({
  esbuild: { jsx: "automatic" },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
