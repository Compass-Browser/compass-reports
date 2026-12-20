// POST /v1/ping: the daily analytics report (schema/v1.json, "ping").
//
// It becomes one Analytics Engine data point and is gone: nothing about
// the request (address, headers, Cloudflare's location guess) is kept.
//
//   blobs:   platform, os, version, channel, language
//   doubles: 1 (one ping), crashes, then the features in the schema's
//            order (true = 1, false or absent = 0)
//   index:   "ping"

import type { Env } from "./env.ts";
import { fail, json, readJSON } from "./http.ts";
import { featureNames, validate } from "./validate.ts";

const FEATURES = featureNames();
if (FEATURES.length + 2 > 20) throw new Error("Analytics Engine takes at most 20 doubles");

export interface Ping {
  client: { platform: string; os: string; version: string; channel: string; language: string };
  crashes?: number;
  features: Record<string, number | boolean>;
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
  const b = await readJSON(req, 4096);
  if (!b) return fail(400, "bad_request");
  const err = validate(b, "ping");
  if (err) return fail(400, "bad_request", err);
  env.PINGS.writeDataPoint(dataPoint(b as unknown as Ping));
  return json(200, { ok: true });
}

// The dashboard's column names for the doubles, for SQL (admin.ts).
export function doubleColumns(): { name: string; column: string }[] {
  return [
    { name: "pings", column: "double1" },
    { name: "crashes", column: "double2" },
    ...FEATURES.map((f, i) => ({ name: f, column: `double${i + 3}` })),
  ];
}
