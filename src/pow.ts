// Proof of work for feedback and crash reports: the server's only spam
// brake, so that it never needs to keep IP addresses.
//
//   GET /v1/challenge → {"challenge": "<ts>.<rand>.<mac>", "bits": 18}
//
// The app looks for a decimal nonce such that
// SHA-256("<challenge>:<nonce>") starts with |bits| zero bits (about 2^bits
// hashes: well under a second), and sends both with the report in the
// Compass-Challenge and Compass-Nonce headers. A challenge is good for 15
// minutes and once: its random part goes into D1's challenges table, which
// the daily cleanup empties (retention.ts).

import type { Env } from "./env.ts";
import { hex, randomId } from "./http.ts";

export const CHALLENGE_TTL_MS = 15 * 60 * 1000;
const DEFAULT_BITS = 18;

export function powBits(env: Env): number {
  const n = Number(env.POW_BITS ?? DEFAULT_BITS);
  return Number.isInteger(n) && n >= 0 && n <= 28 ? n : DEFAULT_BITS;
}

async function mac(env: Env, msg: string): Promise<string> {
  if (!env.POW_KEY) throw new Error("POW_KEY is not set");
  const raw = Uint8Array.from(atob(env.POW_KEY), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return hex(sig).slice(0, 32);
}

export async function newChallenge(env: Env, now = Date.now()): Promise<{ challenge: string; bits: number }> {
  const bits = powBits(env);
  const body = `${now}.${randomId(12)}`;
  return { challenge: `${body}.${await mac(env, `${body}.${bits}`)}`, bits };
}

export function leadingZeroBits(b: Uint8Array): number {
  let n = 0;
  for (const x of b) {
    if (x === 0) {
      n += 8;
      continue;
    }
    return n + Math.clz32(x) - 24;
  }
  return n;
}

export async function solves(challenge: string, nonce: string, bits: number): Promise<boolean> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${challenge}:${nonce}`));
  return leadingZeroBits(new Uint8Array(h)) >= bits;
}

// checkWork returns null when the headers carry a fresh, solved, unused
// challenge (and marks it used), else an error code.
export async function checkWork(req: Request, env: Env, now = Date.now()): Promise<string | null> {
  const challenge = req.headers.get("compass-challenge") ?? "";
  const nonce = req.headers.get("compass-nonce") ?? "";
  const m = /^([0-9]{13})\.([0-9a-f]{24})\.([0-9a-f]{32})$/.exec(challenge);
  if (!m || !/^[0-9]{1,15}$/.test(nonce)) return "bad_challenge";
  const bits = powBits(env);
  if ((await mac(env, `${m[1]}.${m[2]}.${bits}`)) !== m[3]) return "bad_challenge";
  const age = now - Number(m[1]);
  if (age < -60_000 || age > CHALLENGE_TTL_MS) return "expired_challenge";
  if (!(await solves(challenge, nonce, bits))) return "bad_challenge";
  const r = await env.DB.prepare("INSERT OR IGNORE INTO challenges (id, used_at) VALUES (?, ?)")
    .bind(m[2], Math.floor(now / 1000))
    .run();
  return r.meta.changes === 1 ? null : "used_challenge";
}
