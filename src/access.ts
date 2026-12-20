// The dashboard is behind Cloudflare Access, and the Worker checks it too:
// every /admin request must carry Access's signed JWT
// (Cf-Access-Jwt-Assertion) for this application, so the dashboard can't
// be reached another way (workers.dev, a route without Access).

import type { Env } from "./env.ts";

interface JWK extends JsonWebKey {
  kid?: string;
}

let certs: { at: number; keys: JWK[]; team: string } | null = null;

async function keys(team: string): Promise<JWK[]> {
  if (certs && certs.team === team && Date.now() - certs.at < 10 * 60 * 1000) return certs.keys;
  const r = await fetch(`https://${team}/cdn-cgi/access/certs`);
  if (!r.ok) throw new Error("access certs: " + r.status);
  const body = (await r.json()) as { keys: JWK[] };
  certs = { at: Date.now(), keys: body.keys, team };
  return body.keys;
}

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

// verifyJWT checks an RS256 JWT against |jwks| and returns its claims, or
// null. Exported for tests.
export async function verifyJWT(
  token: string,
  jwks: JWK[],
  want: { iss: string; aud: string },
  now = Date.now(),
): Promise<Record<string, unknown> | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  let header: { alg?: string; kid?: string };
  let claims: Record<string, any>;
  try {
    header = JSON.parse(new TextDecoder().decode(b64url(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(b64url(parts[1])));
  } catch {
    return null;
  }
  if (header.alg !== "RS256") return null;
  const jwk = jwks.find((k) => k.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, [
    "verify",
  ]);
  const ok = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    b64url(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  if (!ok) return null;
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const secs = now / 1000;
  if (claims.iss !== want.iss || !aud.includes(want.aud)) return null;
  if (typeof claims.exp !== "number" || claims.exp < secs) return null;
  if (typeof claims.nbf === "number" && claims.nbf > secs + 60) return null;
  return claims;
}

// admitted says whether |req| may use the dashboard.
export async function admitted(req: Request, env: Env): Promise<boolean> {
  if (env.INSECURE_ADMIN_FOR_TESTS === "1") return true;
  const host = new URL(req.url).hostname;
  if (!env.ADMIN_HOST || host !== env.ADMIN_HOST) return false;
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return false;
  const token = req.headers.get("cf-access-jwt-assertion");
  if (!token) return false;
  try {
    const claims = await verifyJWT(token, await keys(env.ACCESS_TEAM_DOMAIN), {
      iss: `https://${env.ACCESS_TEAM_DOMAIN}`,
      aud: env.ACCESS_AUD,
    });
    return claims !== null;
  } catch {
    return false;
  }
}
