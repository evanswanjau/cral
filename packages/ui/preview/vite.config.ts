import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { defineConfig, searchForWorkspaceRoot } from "vite";
import react from "@vitejs/plugin-react";

// The preview reads from outside packages/ui: the customer app's logo, the
// licensed seed vehicle photos (apps/api/src/scripts/seed-assets/vehicles,
// credits in CREDITS.md) and the self-hosted @fontsource fonts. In a git
// worktree without its own node_modules the fonts resolve to the main
// checkout, so their real folders are allowed too - otherwise they 403 and
// the preview silently falls back to system fonts.
const repoRoot = resolve(__dirname, "../../..");
const require = createRequire(import.meta.url);
const fontDirs = ["@fontsource-variable/archivo", "@fontsource-variable/instrument-sans", "@fontsource/ibm-plex-mono"].flatMap((p) => {
  try {
    return [dirname(require.resolve(`${p}/package.json`))];
  } catch {
    return [];
  }
});

export default defineConfig({
  root: __dirname,
  plugins: [react()],
  server: {
    port: 5180,
    fs: { allow: [searchForWorkspaceRoot(process.cwd()), repoRoot, ...fontDirs] },
  },
});
