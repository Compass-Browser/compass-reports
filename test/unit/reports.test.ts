import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import { accessOf, tokenMay, verifyJWT } from "../../src/access.ts";
import { draft, type Report } from "../../src/github.ts";
import { checkWork, leadingZeroBits, newChallenge, solves } from "../../src/pow.ts";
import { fileError, handleReport } from "../../src/reports.ts";
import { cleanUp } from "../../src/retention.ts";
import { fakeEnv } from "./fakes.ts";

const client = { platform: "windows", os: "11", version: "143.0.7499.40", channel: "stable", language: "en" };
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);

async function solve(challenge: string, bits: number): Promise<string> {
  for (let n = 0; ; n++) if (await solves(challenge, String(n), bits)) return String(n);
}

async function workHeaders(env: any): Promise<Record<string, string>> {
  const { challenge, bits } = await newChallenge(env);
  return { "compass-challenge": challenge, "compass-nonce": await solve(challenge, bits) };
}

test("leading zero bits", () => {
  assert.equal(leadingZeroBits(new Uint8Array([0, 0, 0x10])), 19);
  assert.equal(leadingZeroBits(new Uint8Array([0x80])), 0);
  assert.equal(leadingZeroBits(new Uint8Array([0, 1])), 15);
});

test("a challenge works once, while fresh, only when solved", async () => {
  const { env } = fakeEnv({ POW_BITS: "6" });
  const req = (h: Record<string, string>) => new Request("https://x/", { headers: h });
  const h = await workHeaders(env);
  assert.equal(await checkWork(req(h), env), null);
  assert.equal(await checkWork(req(h), env), "used_challenge");

  const h2 = await workHeaders(env);
  let wrong = 0;
  while (await solves(h2["compass-challenge"], String(wrong), 6)) wrong++;
  assert.equal(await checkWork(req({ ...h2, "compass-nonce": String(wrong) }), env), "bad_challenge");

  const forged = h2["compass-challenge"].replace(/.$/, (c) => (c === "0" ? "1" : "0"));
  assert.equal(await checkWork(req({ ...h2, "compass-challenge": forged }), env), "bad_challenge");

  const old = await newChallenge(env, Date.now() - 16 * 60 * 1000);
  const oh = { "compass-challenge": old.challenge, "compass-nonce": await solve(old.challenge, old.bits) };
  assert.equal(await checkWork(req(oh), env), "expired_challenge");
  assert.equal(await checkWork(req({}), env), "bad_challenge");
});

function multipart(report: unknown, file?: { part: string; type: string; bytes: Uint8Array }) {
  const f = new FormData();
  f.set("report", JSON.stringify(report));
  if (file) f.set(file.part, new Blob([file.bytes], { type: file.type }), "x");
  return f;
}

test("feedback is stored privately, with only allowed fields", async () => {
  const { env, db, files } = fakeEnv();
  const report = { schema: 1, type: "feedback", kind: "idea", text: "Vertical tabs in peek", client };
  const res = await handleReport(
    new Request("https://x/v1/feedback", {
      method: "POST",
      headers: await workHeaders(env),
      body: multipart(report, { part: "screenshot", type: "image/png", bytes: PNG }),
    }),
    env,
    "feedback",
  );
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  const row = db.prepare("SELECT * FROM reports").get() as any;
  assert.equal(row.kind, "idea");
  assert.equal(row.status, "new");
  assert.equal(row.platform, "windows");
  assert.equal(row.file_type, "image/png");
  assert.equal(files.size, 1);
});

test("reports without work, with extra parts or bad files are refused", async () => {
  const { env, db } = fakeEnv();
  const report = { schema: 1, type: "crash", process: "gpu", client };
  const post = async (headers: Record<string, string>, body: FormData) =>
    (await handleReport(new Request("https://x/v1/crash", { method: "POST", headers, body }), env, "crash")).status;
  const dump = { part: "dump", type: "application/x-minidump", bytes: new Uint8Array([0x4d, 0x44, 0x4d, 0x50, 1]) };
  assert.equal(await post({}, multipart(report, dump)), 403);
  assert.equal(await post(await workHeaders(env), multipart(report)), 400); // a crash needs its dump
  assert.equal(await post(await workHeaders(env), multipart(report, { ...dump, bytes: PNG })), 400);
  const extra = multipart(report, dump);
  extra.set("hostname", "x");
  assert.equal(await post(await workHeaders(env), extra), 400);
  assert.equal(await post(await workHeaders(env), multipart({ ...report, url: "x" }, dump)), 400);
  assert.equal(await post(await workHeaders(env), multipart(report, dump)), 200);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM reports").get() as any).n, 1);
});

test("attachment checks", () => {
  assert.equal(fileError("feedback", null), null);
  assert.equal(fileError("feedback", { type: "image/jpeg", bytes: new Uint8Array([0xff, 0xd8, 0xff, 0]) }), null);
  assert.match(fileError("feedback", { type: "image/gif", bytes: PNG })!, /type not allowed/);
  assert.match(fileError("feedback", { type: "image/png", bytes: new Uint8Array(5 << 20).fill(0x89) })!, /size/);
  assert.equal(fileError("crash", { type: "application/json", bytes: new TextEncoder().encode('{"a":1}') }), null);
  assert.match(fileError("crash", { type: "application/json", bytes: new TextEncoder().encode("[1]") })!, /not what/);
});

test("old reports and their files are cleaned up", async () => {
  const { env, db, files } = fakeEnv();
  const now = Date.now();
  const ins = db.prepare(
    "INSERT INTO reports (id, type, kind, created_at, platform, os, version, channel, language, file_key) VALUES (?, ?, 'bug', ?, 'mac', '15', '1.0', 'beta', 'en', ?)",
  );
  const days = (d: number) => Math.floor(now / 1000) - d * 86400;
  ins.run("a".repeat(32), "feedback", days(181), "feedback/a");
  ins.run("b".repeat(32), "feedback", days(100), null);
  ins.run("c".repeat(32), "crash", days(91), "crash/c");
  ins.run("d".repeat(32), "crash", days(10), "crash/d");
  for (const k of ["feedback/a", "crash/c", "crash/d"]) files.set(k, new Uint8Array(1));
  db.prepare("INSERT INTO challenges VALUES ('old', ?), ('new', ?)").run(days(2), days(0));
  assert.equal(await cleanUp(env, now), 2);
  assert.deepEqual(
    (db.prepare("SELECT id FROM reports ORDER BY id").all() as any[]).map((r) => r.id[0]),
    ["b", "d"],
  );
  assert.deepEqual([...files.keys()], ["crash/d"]);
  assert.deepEqual((db.prepare("SELECT id FROM challenges").all() as any[]).map((r) => r.id), ["new"]);
});

const report: Report = {
  id: "e".repeat(32), type: "feedback", kind: "bug", status: "new", created_at: 0, platform: "android", os: "16",
  version: "143.0.1.2", channel: "beta", language: "it", text: "Peek closes\nwhen rotating", contact: "me@example.org",
  system: JSON.stringify({ device_model: "Pixel 9" }), file_key: "feedback/e", file_type: "image/png", file_size: 10,
  issue_url: null, public_token: null,
};

test("the issue draft leaves out what wasn't chosen, and contacts always", () => {
  const plain = draft(report, { screenshot: false, system: false });
  assert.equal(plain.title, "Peek closes");
  assert.deepEqual(plain.labels, ["bug", "from-app"]);
  assert.doesNotMatch(plain.body, /Pixel|Screenshot|example\.org/);
  const all = draft(report, { screenshot: true, system: true });
  assert.match(all.body, /Pixel 9/);
  assert.match(all.body, /\{\{screenshot\}\}/);
  assert.doesNotMatch(all.body, /example\.org/);
  const crash = draft({ ...report, type: "crash", kind: "gpu", text: "" }, { screenshot: true, system: false });
  assert.equal(crash.title, "Crash (gpu) on Android 143.0.1.2");
  assert.doesNotMatch(crash.body, /screenshot/i);
});

test("Access JWTs: signature, audience, issuer, expiry", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1" } as JsonWebKey & { kid: string };
  const iss = "https://team.cloudflareaccess.com";
  const mk = (claims: object, kid = "k1") => {
    const h = Buffer.from(JSON.stringify({ alg: "RS256", kid })).toString("base64url");
    const c = Buffer.from(JSON.stringify(claims)).toString("base64url");
    return `${h}.${c}.${sign("sha256", Buffer.from(`${h}.${c}`), privateKey).toString("base64url")}`;
  };
  const exp = Math.floor(Date.now() / 1000) + 600;
  const want = { iss, aud: "aud1" };
  assert.ok(await verifyJWT(mk({ iss, aud: ["aud1"], exp }), [jwk], want));
  assert.equal(await verifyJWT(mk({ iss, aud: ["other"], exp }), [jwk], want), null);
  assert.equal(await verifyJWT(mk({ iss: "https://evil", aud: ["aud1"], exp }), [jwk], want), null);
  assert.equal(await verifyJWT(mk({ iss, aud: ["aud1"], exp: 1 }), [jwk], want), null);
  assert.equal(await verifyJWT(mk({ iss, aud: ["aud1"], exp }, "k2"), [jwk], want), null);
  const t = mk({ iss, aud: ["aud1"], exp });
  assert.equal(await verifyJWT(t.slice(0, -4) + "AAAA", [jwk], want), null);
});

test("a service token reads and archives, and no more", () => {
  assert.equal(accessOf({ email: "me@example.org" }), "person");
  assert.equal(accessOf({ common_name: "abc.access" }), "token");
  assert.equal(accessOf({ email: "", common_name: "abc.access" }), "token");
  const id = "a".repeat(32);
  const may = (method: string, path: string) => tokenMay(new Request("https://admin.test" + path, { method }));
  for (const path of ["reports", `reports/${id}`, `reports/${id}/file`, "stats", "version"]) {
    assert.ok(may("GET", "/admin/api/" + path), path);
  }
  assert.ok(may("POST", `/admin/api/reports/${id}/status`));
  assert.ok(!may("POST", `/admin/api/reports/${id}/publish`));
  assert.ok(!may("DELETE", `/admin/api/reports/${id}`));
  assert.ok(!may("DELETE", `/admin/api/reports/${id}/status`));
  assert.ok(!may("POST", "/admin/api/reports"));
  assert.ok(!may("GET", "/admin"));
});
