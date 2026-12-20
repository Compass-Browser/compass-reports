// Checks a deployed Worker against this checkout: builds it, then asks
// the server's /version for the commit and hash it was deployed with.
//
//   git checkout <commit from /version> && npm ci && npm run verify
//   npm run verify -- https://metrics.compassbrowser.org
//
// It proves that the given commit builds to the hash CI attested and
// deployed (see README.md for what it can't prove).

import { execFileSync } from "node:child_process";

const base = process.argv[2] ?? "https://metrics.compassbrowser.org";
const local = execFileSync("node", ["scripts/build.mjs"], { encoding: "utf8" }).trim();
const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const remote = await (await fetch(new URL("/version", base))).json();
console.log(`this checkout  ${head}  ${local}`);
console.log(`${base}  ${remote.commit}  ${remote.bundle_sha256}`);
if (remote.commit !== head) {
  console.log(`Check out ${remote.commit} first, then run this again.`);
  process.exit(2);
}
if (remote.bundle_sha256 !== local) {
  console.log("MISMATCH: this commit doesn't build to the deployed hash.");
  process.exit(1);
}
console.log("OK: the deployed bundle's hash is this commit's build.");
