// Builds mcp/dist/cli.js: a single self-contained ESM file runnable with plain
// node (no Vite, no DOM). Run from the repo root: `node mcp/build.mjs`.
// .png imports from the app's asset index ride along via esbuild's file loader
// (emitted next to the bundle); they are never read headless.
import { buildSync } from "esbuild";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)));
mkdirSync(join(root, "dist"), { recursive: true });

buildSync({
  entryPoints: [join(root, "src", "cli.ts"), join(root, "src", "server.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  outdir: join(root, "dist"),
  entryNames: "[name]",
  banner: { js: "#!/usr/bin/env node" },
  logLevel: "warning",
});
console.log("mcp/dist/cli.js + mcp/dist/server.js built");
