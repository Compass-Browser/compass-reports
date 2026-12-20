import assert from "node:assert/strict";
import { test } from "node:test";
import { dataPoint, doubleColumns, type Ping } from "../../src/ping.ts";
import { featureNames, validate } from "../../src/validate.ts";

const client = { platform: "mac", os: "15", version: "143.0.7499.40", channel: "beta", language: "it" };

test("a ping with only allowed fields passes", () => {
  const ping = { schema: 1, type: "ping", client, crashes: 2, features: { spaces: 4, sync_enabled: true } };
  assert.equal(validate(ping, "ping"), null);
  // Compass's own versions: a date and a build.
  assert.equal(validate({ ...ping, client: { ...client, version: "20261128.2009" } }, "ping"), null);
  assert.match(validate({ ...ping, client: { ...client, version: "12345678901.1" } }, "ping")!, /version: bad format/);
});

test("anything not in the schema is refused", () => {
  const base = { schema: 1, type: "ping", client, features: {} };
  assert.match(validate({ ...base, install_id: "x" }, "ping")!, /install_id: not allowed/);
  assert.match(validate({ ...base, features: { url: "https://x" } }, "ping")!, /url: not allowed/);
  assert.match(validate({ ...base, client: { ...client, region: "IT" } }, "ping")!, /region: not allowed/);
  assert.match(validate({ ...base, client: { ...client, os: "15.2.1" } }, "ping")!, /os: bad format/);
  assert.match(validate({ ...base, client: { ...client, language: "it-IT" } }, "ping")!, /language: bad format/);
  assert.match(validate({ ...base, client: { ...client, platform: "beos" } }, "ping")!, /platform: not allowed/);
  assert.match(validate({ ...base, features: { spaces: 1.5 } }, "ping")!, /not an integer/);
  assert.match(validate({ ...base, features: { spaces: -1 } }, "ping")!, /too small/);
  assert.match(validate({ ...base, features: { sync_enabled: 1 } }, "ping")!, /not a boolean/);
  assert.match(validate({ ...base, schema: 2 }, "ping")!, /schema: must be 1/);
  assert.match(validate({ schema: 1, type: "ping", features: {} }, "ping")!, /client: missing/);
  assert.match(validate([], "ping")!, /not an object/);
});

test("feedback and crash reports", () => {
  const fb = { schema: 1, type: "feedback", kind: "bug", text: "Tabs vanish", client };
  assert.equal(validate(fb, "feedback"), null);
  assert.equal(validate({ ...fb, system: { arch: "arm64", memory_gb: 16, gpu: "Apple M3" } }, "feedback"), null);
  assert.match(validate({ ...fb, system: { hostname: "x" } }, "feedback")!, /hostname: not allowed/);
  assert.match(validate({ ...fb, text: "" }, "feedback")!, /too short/);
  assert.match(validate({ ...fb, text: "x".repeat(5001) }, "feedback")!, /too long/);
  assert.match(validate({ ...fb, type: "crash" }, "feedback")!, /type: must be "feedback"/);
  const crash = { schema: 1, type: "crash", process: "renderer", client };
  assert.equal(validate(crash, "crash"), null);
  assert.match(validate({ ...crash, url: "x" }, "crash")!, /url: not allowed/);
});

test("pings become one data point, features by position", () => {
  const names = featureNames();
  assert.ok(names.length + 2 <= 20);
  const p: Ping = { client, crashes: 3, features: { spaces: 5, adblock_enabled: true } };
  const dp = dataPoint(p);
  assert.deepEqual(dp.blobs, ["mac", "15", "143.0.7499.40", "beta", "it"]);
  assert.equal(dp.doubles![0], 1);
  assert.equal(dp.doubles![1], 3);
  assert.equal(dp.doubles![2 + names.indexOf("spaces")], 5);
  assert.equal(dp.doubles![2 + names.indexOf("adblock_enabled")], 1);
  assert.equal(dp.doubles![2 + names.indexOf("sync_enabled")], 0);
  assert.equal(doubleColumns()[2 + names.indexOf("spaces")].column, `double${3 + names.indexOf("spaces")}`);
});

// Positions are stored data: appending is fine, reordering is not.
test("feature order is frozen", () => {
  assert.deepEqual(featureNames().slice(0, 12), [
    "spaces", "profiles", "boosts", "peek_opens", "command_bar_opens", "ai_sidebar_opens",
    "split_view_opens", "little_window_opens", "translations", "sync_enabled", "adblock_enabled", "default_browser",
  ]);
});
