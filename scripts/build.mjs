// Builds the Worker into dist/worker.js, the exact file that is deployed
// (wrangler.jsonc has no_bundle), and writes its SHA-256 to
// dist/worker.js.sha256. The build is reproducible: the same commit, Node
// (.nvmrc) and lockfile (npm ci) give the same bytes on any machine, so
// anyone can check a release's hash (README.md, "Verifying a build").
//
// What keeps it reproducible: esbuild and Vite are pinned, no timestamps, no source
// maps, no absolute paths in the output (esbuild writes paths relative to
// the working directory only in comments, which are off), and no
// environment-dependent defines. The commit and hash reach the Worker as
// deploy-time variables (COMMIT, BUNDLE_SHA256), not from the bundle.

import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { build } from "esbuild";
import { build as vite } from "vite";

mkdirSync("dist", { recursive: true });

// The dashboard first (dashboard/, Vue and Nuxt UI): one script and one
// stylesheet, with fonts and icons inside them. The Worker serves the three
// at /admin, /admin/app.js and /admin/app.css (admin.ts), as text from its
// own bundle, so worker.js's hash covers them and the page loads nothing
// from elsewhere.
await vite({ configFile: "dashboard/vite.config.ts", logLevel: "warn" });
const out = "dist/dashboard";
const files = readdirSync(out, { recursive: true }).map(String);
const one = (ext) => {
  const found = files.filter((f) => f.endsWith(ext));
  if (found.length !== 1) throw new Error(`dashboard: expected one ${ext}, got ${found.join(", ") || "none"}`);
  return readFileSync(`${out}/${found[0]}`, "utf8");
};
const page = one(".html")
  .replace(/<script type="module"[^>]*><\/script>/, '<script type="module" src="/admin/app.js"></script>')
  .replace(/<link rel="stylesheet"[^>]*>/, '<link rel="stylesheet" href="/admin/app.css">');
if (!page.includes("/admin/app.js") || !page.includes("/admin/app.css")) throw new Error("dashboard: no script or stylesheet tag");
// Each icon the code names must be in the bundle (dashboard/vite.config.ts).
const js = one(".js");
for (const f of readdirSync("dashboard/src", { recursive: true }).map(String).filter((f) => /\.(ts|vue)$/.test(f))) {
  for (const icon of readFileSync(`dashboard/src/${f}`, "utf8").match(/i-lucide-[a-z0-9-]+/g) ?? []) {
    if (!js.includes(`"${icon.slice("i-lucide-".length)}"`)) throw new Error(`dashboard: ${icon} isn't bundled`);
  }
}
writeFileSync("dist/dashboard.html", page);
writeFileSync("dist/dashboard.js.txt", js);
writeFileSync("dist/dashboard.css.txt", one(".css"));
rmSync(out, { recursive: true });

await build({
  entryPoints: ["src/index.ts"],
  outfile: "dist/worker.js",
  bundle: true,
  format: "esm",
  platform: "neutral",
  target: "es2024",
  conditions: ["workerd", "worker", "browser"],
  loader: { ".html": "text", ".txt": "text", ".json": "json" },
  minify: false,
  sourcemap: false,
  legalComments: "none",
  charset: "utf8",
  logLevel: "warning",
});

const hash = createHash("sha256").update(readFileSync("dist/worker.js")).digest("hex");
writeFileSync("dist/worker.js.sha256", `${hash}  worker.js\n`);
console.log(hash);
