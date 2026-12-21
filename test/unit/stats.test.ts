import assert from "node:assert/strict";
import { test } from "node:test";
import { parseFilter, statsQueries } from "../../src/stats.ts";

const all = (q: ReturnType<typeof statsQueries>) =>
  [q.daily, q.versions, q.features, q.languages, ...q.groups.map((g) => g.sql)];

test("stats filters come only from their lists", () => {
  assert.deepEqual(parseFilter(new URL("https://x/?platform=mac&channel=beta")), { platform: "mac", channel: "beta" });
  assert.deepEqual(parseFilter(new URL("https://x/?platform=mac'--&channel=nightly")), {});
  assert.deepEqual(parseFilter(new URL("https://x/")), {});
});

test("a filter narrows every query but today's", () => {
  const q = statsQueries("compass_pings", 30, "2026-12-21 00:00:00", { platform: "ios", channel: "stable" });
  for (const sql of all(q)) assert.ok(sql.includes("blob1 = 'ios' AND blob4 = 'stable'"), sql);
  // The free plan's limit counts every point, whatever the view.
  assert.ok(!q.today.includes("blob1"));
  const none = statsQueries("compass_pings", 30, "2026-12-21 00:00:00");
  for (const sql of all(none)) assert.ok(!sql.includes("blob4 ="), sql);
});
