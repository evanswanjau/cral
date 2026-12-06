import { defineConfig } from "vitest/config";

/**
 * The customer app's unit tests (Phase 7 R6). Node, no DOM: pure shell rules
 * (which menu items or tabs show, and when), not rendering.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
