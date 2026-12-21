// The built Worker (dist/worker.js) under `wrangler dev --env dev`, with
// local D1 and R2 and a fake GitHub and Analytics SQL API on :8799. It
// builds, migrates and starts everything itself:
//
//   npm run test:e2e

import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { after, before, test } from "node:test";

const W = "http://127.0.0.1:8798";
const client = { platform: "linux", os: "6", version: "143.0.7499.40", channel: "canary", language: "it" };
const issues: { auth: string; body: any }[] = [];
const sqlSeen: string[] = [];
let mock: Server;
let dev: ChildProcess;

before(async () => {
  mock = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (req.url === "/github/repos/example/repo/issues") {
        issues.push({ auth: req.headers.authorization ?? "", body: JSON.parse(body) });
        res.writeHead(201, { "content-type": "application/json" });
        res.end(JSON.stringify({ html_url: `https://github.com/example/repo/issues/${issues.length}` }));
      } else if (req.url === "/cf/accounts/dev/analytics_engine/sql") {
        sqlSeen.push(body);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ data: body.includes("AS points") && body.includes("toDateTime") ? [{ points: 75000, pings: 20000 }] : [] }));
      } else {
        res.writeHead(404);
        res.end();
      }
    });
  });
  await new Promise<void>((r) => mock.listen(8799, "127.0.0.1", r));
  rmSync(".wrangler/state", { recursive: true, force: true });
  execFileSync("node", ["scripts/build.mjs"]);
  execFileSync("npx", ["wrangler", "d1", "migrations", "apply", "DB", "--local", "--env", "dev"], { stdio: "ignore" });
  dev = spawn("npx", ["wrangler", "dev", "--env", "dev", "--port", "8798", "--ip", "127.0.0.1"], {
    stdio: "ignore",
    detached: true,
  });
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(W + "/v1")).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("wrangler dev didn't start");
});

after(() => {
  if (dev.pid) process.kill(-dev.pid);
  mock.close();
});

async function work(): Promise<Record<string, string>> {
  const { challenge, bits } = (await (await fetch(W + "/v1/challenge")).json()) as any;
  for (let n = 0; ; n++) {
    const h = createHash("sha256").update(`${challenge}:${n}`).digest();
    const zeros = h.readUInt32BE(0).toString(2).padStart(32, "0").indexOf("1");
    if (zeros >= bits) return { "compass-challenge": challenge, "compass-nonce": String(n) };
  }
}

function form(report: unknown, part?: string, type?: string, bytes?: Uint8Array) {
  const f = new FormData();
  f.set("report", JSON.stringify(report));
  if (part) f.set(part, new Blob([bytes!], { type }), "x");
  return f;
}

const admin = (path: string, init?: RequestInit) => fetch(W + "/admin/api/" + path, init);

test("pings: allowed ones in, anything else out", async () => {
  const ok = await fetch(W + "/v1/ping", {
    method: "POST",
    body: JSON.stringify({
      schema: 1, type: "ping", client, crashes: 0, features: { spaces: 3, sync_enabled: true },
      uses: { reader_opens: 1 }, states: { theme: "dark" }, settings: { opens: 1, panes: { ai: 1 }, changes: { ai: 2 } },
    }),
  });
  assert.equal(ok.status, 200);
  const bad = await fetch(W + "/v1/ping", {
    method: "POST",
    body: JSON.stringify({ schema: 1, type: "ping", client, features: {}, device_id: "x" }),
  });
  assert.equal(bad.status, 400);
  assert.equal(((await bad.json()) as any).detail, "$.device_id: not allowed");
});

test("feedback to the dashboard, then published by hand", async () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const report = {
    schema: 1,
    type: "feedback",
    kind: "bug",
    text: "Split view loses focus\nafter a peek",
    client,
    system: { arch: "x64", memory_gb: 32 },
  };
  const sent = await fetch(W + "/v1/feedback", {
    method: "POST",
    headers: await work(),
    body: form(report, "screenshot", "image/png", png),
  });
  assert.equal(sent.status, 200);
  assert.equal(issues.length, 0, "nothing is published on arrival");

  const { reports } = (await (await admin("reports?status=new&type=feedback")).json()) as any;
  assert.equal(reports.length, 1);
  const id = reports[0].id;
  const file = await admin(`reports/${id}/file`);
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), png);

  const draft = (await (await admin(`reports/${id}/draft?screenshot=1&system=1`)).json()) as any;
  assert.equal(draft.title, "Split view loses focus");
  const pub = await admin(`reports/${id}/publish`, {
    method: "POST",
    body: JSON.stringify({ ...draft, title: "Split view loses focus after peek", screenshot: true }),
  });
  assert.equal(pub.status, 200);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].auth, "Bearer dev");
  assert.equal(issues[0].body.title, "Split view loses focus after peek");
  const link = /\(https:\/\/127\.0\.0\.1:8798(\/a\/[0-9a-f]{32})\)/.exec(issues[0].body.body);
  assert.ok(link, "the screenshot is a link to /a/<token>");
  const shot = await fetch(W + link![1]);
  assert.equal(shot.headers.get("content-type"), "image/png");

  const again = await admin(`reports/${id}/publish`, { method: "POST", body: JSON.stringify(draft) });
  assert.equal(again.status, 409);
});

test("a crash's dump is private and never published", async () => {
  const dump = new Uint8Array([0x4d, 0x44, 0x4d, 0x50, 9, 9, 9]);
  const r = await fetch(W + "/v1/crash", {
    method: "POST",
    headers: await work(),
    body: form({ schema: 1, type: "crash", process: "renderer", client }, "dump", "application/x-minidump", dump),
  });
  assert.equal(r.status, 200);
  const { reports } = (await (await admin("reports?type=crash")).json()) as any;
  const id = reports[0].id;
  const d = await admin(`reports/${id}/file`);
  assert.match(d.headers.get("content-disposition") ?? "", /attachment; filename="crash-[0-9a-f]+\.dmp"/);
  const draft = (await (await admin(`reports/${id}/draft?screenshot=1`)).json()) as any;
  const pub = await admin(`reports/${id}/publish`, { method: "POST", body: JSON.stringify({ ...draft, screenshot: true }) });
  assert.equal(pub.status, 400, "no screenshot link for a crash");
  const del = await admin(`reports/${id}`, { method: "DELETE" });
  assert.equal(del.status, 200);
  assert.equal((await admin(`reports/${id}`)).status, 404);
});

test("the same challenge can't be used twice", async () => {
  const h = await work();
  const report = { schema: 1, type: "feedback", kind: "idea", text: "x", client };
  assert.equal((await fetch(W + "/v1/feedback", { method: "POST", headers: h, body: form(report) })).status, 200);
  const r = await fetch(W + "/v1/feedback", { method: "POST", headers: h, body: form(report) });
  assert.equal(r.status, 403);
  assert.equal(((await r.json()) as any).error, "used_challenge");
});

test("stats warn past 70% of the free plan", async () => {
  const s = (await (await admin("stats?days=7")).json()) as any;
  assert.deepEqual(s.today, { pings: 20000, points: 75000, limit: 100000, warn: true });
  // Each group's points are queried apart from the pings.
  assert.ok(sqlSeen.some((q) => q.includes("index1 = 'settings.2'")));
  assert.deepEqual(s.layout.map((g: any) => g.group), ["uses", "states", "settings"]);
  assert.ok(sqlSeen.every((q) => q.includes("compass_pings_dev") && q.endsWith(" FORMAT JSON")));
  assert.ok(sqlSeen.some((q) => q.includes("INTERVAL '7' DAY")));
});

test("stats filters reach every query", async () => {
  sqlSeen.length = 0;
  const s = (await (await admin("stats?days=90&platform=ios&channel=beta")).json()) as any;
  assert.deepEqual(s.filter, { platform: "ios", channel: "beta" });
  const filtered = sqlSeen.filter((q) => !q.includes("toDateTime"));
  assert.ok(filtered.length > 5);
  assert.ok(filtered.every((q) => q.includes("blob1 = 'ios' AND blob4 = 'beta'")));
  sqlSeen.length = 0;
  await admin("stats?platform=x'--");
  assert.ok(sqlSeen.every((q) => !q.includes("blob1 =")));
});

test("the dashboard: a page, one script and one stylesheet, all from the bundle", async () => {
  const page = await fetch(W + "/admin");
  assert.equal(page.status, 200);
  const csp = page.headers.get("content-security-policy") ?? "";
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /script-src 'self';/);
  const html = await page.text();
  assert.match(html, /<script type="module" src="\/admin\/app.js"><\/script>/);
  assert.match(html, /<link rel="stylesheet" href="\/admin\/app.css">/);
  const js = await fetch(W + "/admin/app.js");
  assert.match(js.headers.get("content-type") ?? "", /^text\/javascript/);
  assert.match(await js.text(), /Publish to GitHub/);
  const css = await fetch(W + "/admin/app.css");
  assert.match(css.headers.get("content-type") ?? "", /^text\/css/);
  // Fonts are inside the stylesheet; nothing is loaded from elsewhere.
  assert.match(await css.text(), /url\(data:font\/woff2/);
});
