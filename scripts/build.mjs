// Builds the Worker into dist/worker.js, the exact file that is deployed
// (wrangler.jsonc has no_bundle), and writes its SHA-256 to
// dist/worker.js.sha256. The build is reproducible: the same commit, Node
// (.nvmrc) and lockfile (npm ci) give the same bytes on any machine, so
// anyone can check a release's hash (README.md, "Verifying a build").
//
// What keeps it reproducible: esbuild is pinned, no timestamps, no source
// maps, no absolute paths in the output (esbuild writes paths relative to
// the working directory only in comments, which are off), and no
// environment-dependent defines. The commit and hash reach the Worker as
// deploy-time variables (COMMIT, BUNDLE_SHA256), not from the bundle.

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

mkdirSync("dist", { recursive: true });
await build({
  entryPoints: ["src/index.ts"],
  outfile: "dist/worker.js",
  bundle: true,
  format: "esm",
  platform: "neutral",
  target: "es2024",
  conditions: ["workerd", "worker", "browser"],
  loader: { ".html": "text", ".json": "json" },
  minify: false,
  sourcemap: false,
  legalComments: "none",
  charset: "utf8",
  logLevel: "warning",
});

const hash = createHash("sha256").update(readFileSync("dist/worker.js")).digest("hex");
writeFileSync("dist/worker.js.sha256", `${hash}  worker.js\n`);
console.log(hash);
