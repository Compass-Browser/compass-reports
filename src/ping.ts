// POST /v1/ping: the daily analytics report (schema/v1.json, "ping").
//
// It becomes Analytics Engine data points and is gone: nothing about the
// request (address, headers, Cloudflare's location guess) is kept.
//
//   index "ping":     blobs platform, os, version, channel, language;
//                     doubles 1 (one ping), crashes, then the features in
//                     the schema's order (true = 1, false or absent = 0)
//   index "<group>":  for each of uses, states and settings the ping has:
//                     the same five blobs, then the group's enums; doubles
//                     its counts and booleans in the schema's order, at
//                     most 20 a point, so "<group>.2" takes the rest
//
// A data point carries at most 20 doubles and 20 blobs. Each ping costs
// one to five of the free plan's 100,000 data points a day.

import type { Env } from "./env.ts";
import { fail, json, readJSON } from "./http.ts";
import { featureNames, groupFields, PING_GROUPS, type PingGroup, validate } from "./validate.ts";

const FEATURES = featureNames();
if (FEATURES.length + 2 > 20) throw new Error("Analytics Engine takes at most 20 doubles");

const MAX_DOUBLES = 20;
const CLIENT_BLOBS = 5;

type Value = number | boolean | string | Record<string, unknown>;

export interface Ping {
  client: { platform: string; os: string; version: string; channel: string; language: string };
  crashes?: number;
  features: Record<string, number | boolean>;
  uses?: Record<string, Value>;
  states?: Record<string, Value>;
  settings?: Record<string, Value>;
}

// A group's fields split into data points: the first takes the enums.
export function groupPoints(group: PingGroup): { index: string; blobs: string[]; doubles: string[]; bools: string[] }[] {
  const fields = groupFields(group);
  const blobs = fields.filter((f) => f.kind === "blob").map((f) => f.name);
  const doubles = fields.filter((f) => f.kind !== "blob").map((f) => f.name);
  const bools = fields.filter((f) => f.kind === "bool").map((f) => f.name);
  if (CLIENT_BLOBS + blobs.length > 20) throw new Error(`${group}: too many enums`);
  const points = [];
  for (let i = 0; i === 0 || i < doubles.length; i += MAX_DOUBLES) {
    points.push({
      index: i === 0 ? group : `${group}.${i / MAX_DOUBLES + 1}`,
      blobs: i === 0 ? blobs : [],
      doubles: doubles.slice(i, i + MAX_DOUBLES),
      bools: bools.filter((b) => doubles.slice(i, i + MAX_DOUBLES).includes(b)),
    });
  }
  return points;
}

function lookup(value: unknown, name: string): unknown {
  return name.split(".").reduce<unknown>((v, k) => (v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined), value);
}

// Every data point of a ping: "ping", then one or more per group it has.
export function dataPoints(p: Ping): AnalyticsEngineDataPoint[] {
  const c = p.client;
  const client = [c.platform, c.os, c.version, c.channel, c.language];
  const out = [dataPoint(p)];
  for (const group of PING_GROUPS) {
    const values = p[group];
    if (!values) continue;
    for (const point of groupPoints(group)) {
      out.push({
        indexes: [point.index],
        blobs: [...client, ...point.blobs.map((b) => String(lookup(values, b) ?? ""))],
        doubles: point.doubles.map((d) => Number(lookup(values, d) ?? 0)),
      });
    }
  }
  return out;
}

export function dataPoint(p: Ping): AnalyticsEngineDataPoint {
  const c = p.client;
  return {
    indexes: ["ping"],
    blobs: [c.platform, c.os, c.version, c.channel, c.language],
    doubles: [1, p.crashes ?? 0, ...FEATURES.map((f) => Number(p.features[f] ?? 0))],
  };
}

export async function handlePing(req: Request, env: Env): Promise<Response> {
  const b = await readJSON(req, 8192);
  if (!b) return fail(400, "bad_request");
  const err = validate(b, "ping");
  if (err) return fail(400, "bad_request", err);
  for (const point of dataPoints(b as unknown as Ping)) env.PINGS.writeDataPoint(point);
  return json(200, { ok: true });
}

// A group's columns, for SQL (admin.ts): per data point, its index and
// the name of each blob and double column.
export function groupColumns(group: PingGroup) {
  return groupPoints(group).map((p) => ({
    index: p.index,
    blobs: p.blobs.map((name, i) => ({ name, column: `blob${CLIENT_BLOBS + 1 + i}` })),
    doubles: p.doubles.map((name, i) => ({ name, column: `double${i + 1}`, bool: p.bools.includes(name) })),
  }));
}

// The dashboard's column names for the doubles, for SQL (admin.ts).
export function doubleColumns(): { name: string; column: string }[] {
  return [
    { name: "pings", column: "double1" },
    { name: "crashes", column: "double2" },
    ...FEATURES.map((f, i) => ({ name: f, column: `double${i + 3}` })),
  ];
}
