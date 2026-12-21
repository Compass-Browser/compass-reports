// The private dashboard's API, on ADMIN_HOST behind Cloudflare Access
// (access.ts). Only the people Access lets in reach any of it.
//
//   GET    /admin                                → the dashboard (dashboard.html)
//   GET    /admin/api/reports?type&status&platform&before
//   GET    /admin/api/reports/<id>
//   GET    /admin/api/reports/<id>/file          → the screenshot or dump
//   GET    /admin/api/reports/<id>/draft?screenshot=1&system=1
//   POST   /admin/api/reports/<id>/status {"status": "new" | "dismissed"}
//   POST   /admin/api/reports/<id>/publish {"title", "body", "labels", "screenshot": bool}
//   DELETE /admin/api/reports/<id>
//   GET    /admin/api/stats?days=30              → Analytics Engine sums
//   GET    /admin/api/version

import dashboard from "./dashboard.html";
import type { Env } from "./env.ts";
import { day, fail, json, randomId, readJSON } from "./http.ts";
import { createIssue, draft, type Report } from "./github.ts";
import { doubleColumns, groupColumns } from "./ping.ts";
import { PING_GROUPS } from "./validate.ts";

// The free plan's daily Workers requests and Analytics Engine data points
// (a ping is one request and one to five points); the dashboard warns at
// 70% of the points.
export const DAILY_REQUEST_LIMIT = 100_000;

async function getReport(env: Env, id: string): Promise<Report | null> {
  if (!/^[0-9a-f]{32}$/.test(id)) return null;
  return env.DB.prepare("SELECT * FROM reports WHERE id = ?").bind(id).first<Report>();
}

async function list(url: URL, env: Env): Promise<Response> {
  const where: string[] = [];
  const args: (string | number)[] = [];
  const add = (clause: string, v: string | number) => {
    where.push(clause);
    args.push(v);
  };
  const type = url.searchParams.get("type");
  if (type === "feedback" || type === "crash") add("type = ?", type);
  const status = url.searchParams.get("status");
  if (status === "new" || status === "dismissed" || status === "published") add("status = ?", status);
  const platform = url.searchParams.get("platform");
  if (platform && /^[a-z]{1,10}$/.test(platform)) add("platform = ?", platform);
  const before = Number(url.searchParams.get("before") ?? "");
  if (Number.isInteger(before) && before > 0) add("created_at < ?", before);
  const sql =
    "SELECT id, type, kind, status, created_at, platform, os, version, channel, substr(text, 1, 200) AS text, " +
    "file_type IS NOT NULL AS has_file, issue_url FROM reports" +
    (where.length ? " WHERE " + where.join(" AND ") : "") +
    " ORDER BY created_at DESC LIMIT 50";
  const r = await env.DB.prepare(sql).bind(...args).all();
  return json(200, { reports: r.results });
}

async function publish(req: Request, env: Env, r: Report): Promise<Response> {
  if (r.status === "published") return fail(409, "already_published");
  const b = await readJSON(req, 65536);
  if (!b || typeof b.title !== "string" || typeof b.body !== "string" || !b.title.trim()) {
    return fail(400, "bad_request");
  }
  const labels = Array.isArray(b.labels) ? b.labels.filter((l): l is string => typeof l === "string").slice(0, 10) : [];
  let body = b.body;
  let token: string | null = null;
  if (b.screenshot === true) {
    if (r.type !== "feedback" || !r.file_key) return fail(400, "no_screenshot");
    if (!env.PUBLIC_HOST) return fail(500, "public_host_not_configured");
    token = randomId();
    body = body.includes("{{screenshot}}")
      ? body.replaceAll("{{screenshot}}", `https://${env.PUBLIC_HOST}/a/${token}`)
      : body + `\n\n![Screenshot](https://${env.PUBLIC_HOST}/a/${token})`;
  } else {
    body = body.replace(/\n*!\[Screenshot\]\(\{\{screenshot\}\}\)/g, "");
  }
  const made = await createIssue(env, { title: b.title.trim().slice(0, 256), body, labels });
  if ("error" in made) return fail(502, made.error);
  await env.DB.prepare("UPDATE reports SET status = 'published', issue_url = ?, public_token = ? WHERE id = ?")
    .bind(made.url, token, r.id)
    .run();
  return json(200, { issue_url: made.url });
}

// sql runs one Analytics Engine SQL query (the dataset's name is ours,
// checked below; nothing from the request goes in but whole numbers).
async function sql(env: Env, query: string): Promise<Record<string, unknown>[]> {
  if (!env.ACCOUNT_ID || !env.ANALYTICS_TOKEN) throw new Error("analytics_not_configured");
  const api = env.ANALYTICS_API ?? "https://api.cloudflare.com/client/v4";
  const r = await fetch(`${api}/accounts/${env.ACCOUNT_ID}/analytics_engine/sql`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.ANALYTICS_TOKEN}` },
    body: query + " FORMAT JSON",
  });
  if (!r.ok) throw new Error(`analytics_${r.status}`);
  return ((await r.json()) as { data: Record<string, unknown>[] }).data;
}

export function statsQueries(dataset: string, days: number, todayStart: string) {
  const since = `timestamp > NOW() - INTERVAL '${days}' DAY AND index1 = 'ping'`;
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
    groups: groupQueries(dataset, days),
  };
}

// Column aliases can't hold dots: "panes.you" is "panes__you" in SQL.
const alias = (name: string) => name.replaceAll(".", "__");

// The groups' data points (ping.ts): per point, sums by platform and the
// pings it came with; per enum, how many pings had each value.
export function groupQueries(dataset: string, days: number) {
  const queries: { key: string; sql: string }[] = [];
  for (const group of PING_GROUPS) {
    for (const point of groupColumns(group)) {
      const where = `timestamp > NOW() - INTERVAL '${days}' DAY AND index1 = '${point.index}'`;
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

async function stats(url: URL, env: Env): Promise<Response> {
  const dataset = env.PINGS_DATASET ?? "";
  if (!/^[a-z_][a-z0-9_]{0,63}$/.test(dataset)) return fail(500, "analytics_not_configured");
  const days = Math.min(Math.max(Number(url.searchParams.get("days")) || 30, 1), 90);
  const q = statsQueries(dataset, days, `${day()} 00:00:00`);
  try {
    const [daily, versions, features, languages, today, ...groupRows] = await Promise.all([
      sql(env, q.daily),
      sql(env, q.versions),
      sql(env, q.features),
      sql(env, q.languages),
      sql(env, q.today),
      ...q.groups.map((g) => sql(env, g.sql)),
    ]);
    const pingsToday = Number(today[0]?.pings ?? 0);
    const pointsToday = Number(today[0]?.points ?? 0);
    return json(200, {
      days,
      daily,
      versions,
      features,
      languages,
      groups: Object.fromEntries(q.groups.map((g, i) => [g.key, groupRows[i]])),
      layout: groupLayout(),
      today: {
        pings: pingsToday,
        points: pointsToday,
        limit: DAILY_REQUEST_LIMIT,
        warn: pointsToday >= 0.7 * DAILY_REQUEST_LIMIT,
      },
    });
  } catch (e) {
    return fail(502, (e as Error).message);
  }
}

export async function handleAdmin(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname;
  if (path === "/admin" || path === "/admin/") {
    return new Response(dashboard, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "content-security-policy":
          "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'",
      },
    });
  }
  if (path === "/admin/api/version") {
    return json(200, { commit: env.COMMIT ?? null, bundle_sha256: env.BUNDLE_SHA256 ?? null });
  }
  if (path === "/admin/api/stats" && req.method === "GET") return stats(url, env);
  if (path === "/admin/api/reports" && req.method === "GET") return list(url, env);

  const m = /^\/admin\/api\/reports\/([0-9a-f]{32})(\/[a-z]+)?$/.exec(path);
  if (!m) return fail(404, "not_found");
  const r = await getReport(env, m[1]);
  if (!r) return fail(404, "not_found");
  const sub = m[2] ?? "";

  if (sub === "" && req.method === "GET") return json(200, { report: r });
  if (sub === "" && req.method === "DELETE") {
    if (r.file_key) await env.FILES.delete(r.file_key);
    await env.DB.prepare("DELETE FROM reports WHERE id = ?").bind(r.id).run();
    return json(200, { ok: true });
  }
  if (sub === "/file" && req.method === "GET") {
    if (!r.file_key) return fail(404, "not_found");
    const obj = await env.FILES.get(r.file_key);
    if (!obj) return fail(404, "not_found");
    const name = r.type === "crash" ? `crash-${r.id}${r.file_type === "application/json" ? ".json" : ".dmp"}` : "";
    return new Response(obj.body, {
      headers: {
        "content-type": r.file_type ?? "application/octet-stream",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        ...(name ? { "content-disposition": `attachment; filename="${name}"` } : {}),
      },
    });
  }
  if (sub === "/draft" && req.method === "GET") {
    return json(
      200,
      draft(r, {
        screenshot: url.searchParams.get("screenshot") === "1",
        system: url.searchParams.get("system") === "1",
      }),
    );
  }
  if (sub === "/status" && req.method === "POST") {
    const b = await readJSON(req, 1024);
    if (!b || (b.status !== "new" && b.status !== "dismissed")) return fail(400, "bad_request");
    if (r.status === "published") return fail(409, "already_published");
    await env.DB.prepare("UPDATE reports SET status = ? WHERE id = ?").bind(b.status, r.id).run();
    return json(200, { ok: true });
  }
  if (sub === "/publish" && req.method === "POST") return publish(req, env, r);
  return fail(405, "method_not_allowed");
}
