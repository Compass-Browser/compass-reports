import assert from "node:assert/strict";
import { test } from "node:test";
import { dataPoint, dataPoints, doubleColumns, groupColumns, type Ping } from "../../src/ping.ts";
import { featureNames, groupFields, validate } from "../../src/validate.ts";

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

test("uses, states and settings: valid, and refused with anything else", () => {
  const ping = {
    schema: 1, type: "ping", client, features: {},
    uses: { reader_opens: 2, ai_messages: 5, drm_plays: 1 },
    states: { ai_provider: "claude_code", theme: "dark", ai_memory: true, live_folders: 3 },
    settings: { opens: 4, panes: { ai: 2, privacy: 1 }, changes: { ai: 3 } },
  };
  assert.equal(validate(ping, "ping"), null);
  assert.match(validate({ ...ping, uses: { visited: 1 } }, "ping")!, /visited: not allowed/);
  assert.match(validate({ ...ping, states: { ai_provider: "sk-ant-x" } }, "ping")!, /ai_provider: not allowed/);
  assert.match(validate({ ...ping, settings: { panes: { secret: 1 } } }, "ping")!, /secret: not allowed/);
  assert.match(validate({ ...ping, settings: { changes: { ai: "x" } } }, "ping")!, /not an integer/);
});

test("each group becomes its own data points, at most 20 doubles", () => {
  const p: Ping = {
    client, features: {},
    uses: { reader_opens: 2, mcp_calls: 7 },
    states: { ai_provider: "openai", theme: "light", sidebar_side: "right", god_mode: true },
    settings: { opens: 4, panes: { you: 1, system: 2 }, changes: { system: 5 } },
  };
  const points = dataPoints(p);
  const by = (index: string) => points.find((d) => d.indexes![0] === index)!;
  assert.deepEqual(points.map((d) => d.indexes![0]), ["ping", "uses", "states", "settings", "settings.2"]);
  for (const d of points) assert.ok(d.doubles!.length <= 20 && d.blobs!.length <= 20);

  const uses = groupFields("uses").map((f) => f.name);
  assert.equal(by("uses").doubles![uses.indexOf("reader_opens")], 2);
  assert.equal(by("uses").doubles![uses.indexOf("mcp_calls")], 7);
  assert.deepEqual(by("uses").blobs, ["mac", "15", "143.0.7499.40", "beta", "it"]);

  assert.deepEqual(by("states").blobs!.slice(5), ["openai", "light", "right"]);
  const stateDoubles = groupFields("states").filter((f) => f.kind !== "blob").map((f) => f.name);
  assert.equal(by("states").doubles![stateDoubles.indexOf("god_mode")], 1);

  const settings = [...by("settings").doubles!, ...by("settings.2").doubles!];
  const names = groupFields("settings").map((f) => f.name);
  assert.equal(settings[names.indexOf("opens")], 4);
  assert.equal(settings[names.indexOf("panes.system")], 2);
  assert.equal(settings[names.indexOf("changes.system")], 5);
  assert.equal(groupColumns("settings")[1].index, "settings.2");

  // A ping without the groups is one point, as before.
  assert.equal(dataPoints({ client, features: {} }).length, 1);
});

// Positions are stored data: appending is fine, reordering is not.
test("group order is frozen", () => {
  assert.deepEqual(groupFields("uses").map((f) => f.name).slice(0, 12), [
    "reader_opens", "find_opens", "tab_switcher_uses", "pip_opens", "screenshots", "text_from_image",
    "drm_plays", "ai_messages", "command_bar_answers", "tidy_today_runs", "ai_tab_names", "mcp_calls",
  ]);
  assert.deepEqual(groupFields("states").map((f) => f.name).slice(0, 11), [
    "ai_provider", "ai_memory", "mcp_enabled", "god_mode", "toolbar_shown", "translucent", "theme",
    "sidebar_side", "auto_archive_hours", "link_routing_rules", "live_folders",
  ]);
  assert.equal(groupFields("settings")[0].name, "opens");
});
