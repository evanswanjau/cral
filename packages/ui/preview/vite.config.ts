import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The preview reads two things from outside packages/ui: the customer
// app's logo and the licensed seed vehicle photos
// (apps/api/src/scripts/seed-assets/vehicles, credits in CREDITS.md).
const repoRoot = resolve(__dirname, "../../..");

export default defineConfig({
  root: __dirname,
  plugins: [react()],
  server: { port: 5180, fs: { allow: [repoRoot] } },
});
