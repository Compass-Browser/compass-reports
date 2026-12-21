// The Analytics Engine queries behind the dashboard's analytics
// (admin.ts, GET /admin/api/stats). Apart from admin.ts so that they can be
// tested without the bundled dashboard.

import { doubleColumns, groupColumns } from "./ping.ts";
import { PING_GROUPS } from "./validate.ts";

// The stats' filters, each from a fixed list: only these strings ever go
// into the SQL.
export const PLATFORMS = ["mac", "windows", "linux", "android", "ios"] as const;
export const CHANNELS = ["stable", "beta", "canary"] as const;
export interface StatsFilter {
  platform?: (typeof PLATFORMS)[number];
  channel?: (typeof CHANNELS)[number];
}

export function parseFilter(url: URL): StatsFilter {
  const f: StatsFilter = {};
  const p = PLATFORMS.find((x) => x === url.searchParams.get("platform"));
  if (p) f.platform = p;
  const c = CHANNELS.find((x) => x === url.searchParams.get("channel"));
  if (c) f.channel = c;
  return f;
}

// Every point has the client's blobs first (ping.ts): blob1 the platform,
// blob4 the channel.
function filterSql(f: StatsFilter): string {
  return (f.platform ? ` AND blob1 = '${f.platform}'` : "") + (f.channel ? ` AND blob4 = '${f.channel}'` : "");
}

export function statsQueries(dataset: string, days: number, todayStart: string, filter: StatsFilter = {}) {
  const since = `timestamp > NOW() - INTERVAL '${days}' DAY AND index1 = 'ping'${filterSql(filter)}`;
  const sums = doubleColumns()
    .map((c) => `SUM(_sample_interval * ${c.column}) AS ${c.name}`)
    .join(", ");
  return {
    daily:
      `SELECT toStartOfInterval(timestamp, INTERVAL '1' DAY) AS day, blob1 AS platform, ` +
      `SUM(_sample_interval * double1) AS pings, SUM(_sample_interval * double2) AS crashes ` +
      `FROM ${dataset} WHERE ${since} GROUP BY day, platform ORDER BY day`,
    versions:
      `SELECT blob1 AS platform, blob3 AS version, blob4 AS channel, ` +
      `SUM(_sample_interval * double1) AS pings, SUM(_sample_interval * double2) AS crashes ` +
      `FROM ${dataset} WHERE ${since} GROUP BY platform, version, channel ORDER BY pings DESC LIMIT 50`,
    features: `SELECT blob1 AS platform, ${sums} FROM ${dataset} WHERE ${since} GROUP BY platform`,
    languages:
      `SELECT blob5 AS language, SUM(_sample_interval * double1) AS pings FROM ${dataset} ` +
      `WHERE ${since} GROUP BY language ORDER BY pings DESC LIMIT 30`,
    // Every data point written today (a ping writes one to five): what the
    // free plan's daily limit counts.
    today:
      `SELECT SUM(_sample_interval) AS points, SUM(if(index1 = 'ping', _sample_interval, 0)) AS pings ` +
      `FROM ${dataset} WHERE timestamp >= toDateTime('${todayStart}')`,
    groups: groupQueries(dataset, days, filter),
  };
}

// Column aliases can't hold dots: "panes.you" is "panes__you" in SQL.
const alias = (name: string) => name.replaceAll(".", "__");

// The groups' data points (ping.ts): per point, sums by platform and the
// pings it came with; per enum, how many pings had each value.
export function groupQueries(dataset: string, days: number, filter: StatsFilter = {}) {
  const queries: { key: string; sql: string }[] = [];
  for (const group of PING_GROUPS) {
    for (const point of groupColumns(group)) {
      const where = `timestamp > NOW() - INTERVAL '${days}' DAY AND index1 = '${point.index}'${filterSql(filter)}`;
      const sums = point.doubles.map((d) => `SUM(_sample_interval * ${d.column}) AS ${alias(d.name)}`);
      queries.push({
        key: point.index,
        sql: `SELECT blob1 AS platform, ${["SUM(_sample_interval) AS pings", ...sums].join(", ")} ` +
          `FROM ${dataset} WHERE ${where} GROUP BY platform`,
      });
      for (const b of point.blobs) {
        queries.push({
          key: `${group}:${b.name}`,
          sql: `SELECT blob1 AS platform, ${b.column} AS value, SUM(_sample_interval) AS pings ` +
            `FROM ${dataset} WHERE ${where} GROUP BY platform, value ORDER BY pings DESC`,
        });
      }
    }
  }
  return queries;
}

// What the dashboard needs to show the groups: their fields and kinds.
export function groupLayout() {
  return PING_GROUPS.map((group) => ({
    group,
    points: groupColumns(group).map((p) => ({
      index: p.index,
      blobs: p.blobs.map((b) => b.name),
      doubles: p.doubles.map((d) => ({ name: d.name, alias: alias(d.name), bool: d.bool })),
    })),
  }));
}
