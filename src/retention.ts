// The daily cleanup (the cron in wrangler.jsonc): feedback is deleted
// after 180 days, crash reports and their dumps after 90, used challenges
// after a day. Pings live only in Analytics Engine, which keeps them for
// three months.

import type { Env } from "./env.ts";

export const KEEP_DAYS = { feedback: 180, crash: 90 } as const;

export async function cleanUp(env: Env, now = Date.now()): Promise<number> {
  const secs = Math.floor(now / 1000);
  let deleted = 0;
  for (const [type, days] of Object.entries(KEEP_DAYS)) {
    const cutoff = secs - days * 86400;
    for (;;) {
      const old = await env.DB.prepare("SELECT id, file_key FROM reports WHERE type = ? AND created_at < ? LIMIT 100")
        .bind(type, cutoff)
        .all<{ id: string; file_key: string | null }>();
      if (old.results.length === 0) break;
      const keys = old.results.map((r) => r.file_key).filter((k): k is string => !!k);
      if (keys.length) await env.FILES.delete(keys);
      await env.DB.batch(old.results.map((r) => env.DB.prepare("DELETE FROM reports WHERE id = ?").bind(r.id)));
      deleted += old.results.length;
    }
  }
  await env.DB.prepare("DELETE FROM challenges WHERE used_at < ?").bind(secs - 86400).run();
  return deleted;
}
