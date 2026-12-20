// Small response helpers. Every answer is no-store: nothing is cached on
// the way.

export function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body) + "\n", {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });
}

export const fail = (status: number, error: string, detail?: string) =>
  json(status, detail ? { error, detail } : { error });

// readJSON reads a small JSON object body, or null.
export async function readJSON(req: Request, max: number): Promise<Record<string, unknown> | null> {
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > max) return null;
  try {
    const text = await req.text();
    if (text.length > max) return null;
    const v = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

export function hex(b: ArrayBuffer | Uint8Array): string {
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export function randomId(bytes = 16): string {
  return hex(crypto.getRandomValues(new Uint8Array(bytes)));
}

// day is the UTC date, "YYYY-MM-DD".
export function day(ms = Date.now()): string {
  return new Date(ms).toISOString().slice(0, 10);
}
