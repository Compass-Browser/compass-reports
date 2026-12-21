// The private dashboard's API, on ADMIN_HOST behind Cloudflare Access
// (access.ts). Only the people Access lets in reach any of it.
//
//   GET    /admin, /admin/app.js, /admin/app.css → the dashboard (dashboard/, built by scripts/build.mjs)
//   GET    /admin/api/reports?type&status&platform&before
//   GET    /admin/api/reports/<id>
//   GET    /admin/api/reports/<id>/file          → the screenshot or dump
//   GET    /admin/api/reports/<id>/draft?screenshot=1&system=1
//   POST   /admin/api/reports/<id>/status {"status": "new" | "dismissed"}
//   POST   /admin/api/reports/<id>/publish {"title", "body", "labels", "screenshot": bool}
//   DELETE /admin/api/reports/<id>
//   GET    /admin/api/stats?days=30&platform&channel → Analytics Engine sums
//   GET    /admin/api/version

import dashboard from "../dist/dashboard.html";
import dashboardCss from "../dist/dashboard.css.txt";
import dashboardJs from "../dist/dashboard.js.txt";
import type { Env } from "./env.ts";
import { day, fail, json, randomId, readJSON } from "./http.ts";
import { createIssue, draft, type Report } from "./github.ts";
import { groupLayout, parseFilter, statsQueries } from "./stats.ts";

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

async function stats(url: URL, env: Env): Promise<Response> {
  const dataset = env.PINGS_DATASET ?? "";
  if (!/^[a-z_][a-z0-9_]{0,63}$/.test(dataset)) return fail(500, "analytics_not_configured");
  const days = Math.min(Math.max(Number(url.searchParams.get("days")) || 30, 1), 90);
  const filter = parseFilter(url);
  const q = statsQueries(dataset, days, `${day()} 00:00:00`, filter);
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
      filter,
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

// The page and its one script and stylesheet, all from this bundle. Inline
// styles stay allowed: Vue and Nuxt UI set style attributes (positions,
// sizes); scripts come only from /admin/app.js. Fonts are data: URLs.
const DASHBOARD: Record<string, { body: string; type: string }> = {
  "/admin": { body: dashboard, type: "text/html; charset=utf-8" },
  "/admin/": { body: dashboard, type: "text/html; charset=utf-8" },
  "/admin/app.js": { body: dashboardJs, type: "text/javascript; charset=utf-8" },
  "/admin/app.css": { body: dashboardCss, type: "text/css; charset=utf-8" },
};
export const DASHBOARD_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src data:; " +
  "img-src 'self' blob: data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export async function handleAdmin(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname;
  const page = DASHBOARD[path];
  if (page && req.method === "GET") {
    return new Response(page.body, {
      headers: {
        "content-type": page.type,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": DASHBOARD_CSP,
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
