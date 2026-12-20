// Compass reports (README.md): optional, anonymous analytics pings,
// feedback and crash reports from the Compass apps, and the private
// dashboard where they're read and, one by one, published as GitHub issues.
//
// Public, on PUBLIC_HOST:
//   GET  /v1                 → {"service": "compass-reports", "schema": 1}
//   GET  /v1/challenge       → proof of work for the next two (pow.ts)
//   POST /v1/ping            → the daily analytics ping (ping.ts)
//   POST /v1/feedback        → a bug report or idea (reports.ts)
//   POST /v1/crash           → one crash the user chose to send (reports.ts)
//   GET  /a/<token>          → a screenshot someone published in an issue
//   GET  /version            → the deployed commit and bundle hash
// Private, on ADMIN_HOST behind Cloudflare Access: /admin (admin.ts).
//
// Nothing here reads the client's address, Cloudflare's guess at its
// location (request.cf) or any header but the few named in the code.

import { admitted } from "./access.ts";
import { handleAdmin } from "./admin.ts";
import type { Env } from "./env.ts";
import { fail, json } from "./http.ts";
import { handlePing } from "./ping.ts";
import { newChallenge } from "./pow.ts";
import { handleReport } from "./reports.ts";
import { cleanUp } from "./retention.ts";
import { schemaVersion } from "./validate.ts";

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;

    if (path === "/admin" || path.startsWith("/admin/")) {
      if (!(await admitted(req, env))) return fail(403, "forbidden");
      return handleAdmin(req, env);
    }
    if (env.ADMIN_HOST && url.hostname === env.ADMIN_HOST) return fail(404, "not_found");

    if (path === "/version") {
      return json(200, { commit: env.COMMIT ?? null, bundle_sha256: env.BUNDLE_SHA256 ?? null });
    }
    if (path === "/v1" && req.method === "GET") {
      return json(200, { service: "compass-reports", schema: schemaVersion() });
    }
    if (path === "/v1/challenge" && req.method === "GET") return json(200, await newChallenge(env));
    if (path === "/v1/ping" && req.method === "POST") return handlePing(req, env);
    if (path === "/v1/feedback" && req.method === "POST") return handleReport(req, env, "feedback");
    if (path === "/v1/crash" && req.method === "POST") return handleReport(req, env, "crash");

    const a = /^\/a\/([0-9a-f]{32})$/.exec(path);
    if (a && req.method === "GET") {
      const r = await env.DB.prepare(
        "SELECT file_key, file_type FROM reports WHERE public_token = ? AND type = 'feedback'",
      )
        .bind(a[1])
        .first<{ file_key: string; file_type: string }>();
      const obj = r?.file_key ? await env.FILES.get(r.file_key) : null;
      if (!r || !obj) return fail(404, "not_found");
      return new Response(obj.body, {
        headers: {
          "content-type": r.file_type,
          "cache-control": "public, max-age=86400",
          "x-content-type-options": "nosniff",
          "content-security-policy": "default-src 'none'",
        },
      });
    }
    return fail(404, "not_found");
  },

  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(cleanUp(env));
  },
} satisfies ExportedHandler<Env>;
