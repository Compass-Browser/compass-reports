// The Worker's admin API (src/admin.ts), same origin, behind Cloudflare
// Access.

export async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch("/admin/api/" + path, {
    credentials: "same-origin",
    ...init,
    headers: init.body ? { "content-type": "application/json" } : {},
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || String(r.status));
  return body as T;
}

export type Platform = "mac" | "windows" | "linux" | "android" | "ios";
export const PLATFORMS: Platform[] = ["mac", "windows", "linux", "android", "ios"];
export const CHANNELS = ["stable", "beta", "canary"] as const;

export interface ReportSummary {
  id: string;
  type: "feedback" | "crash";
  kind: string;
  status: "new" | "dismissed" | "published";
  created_at: number;
  platform: Platform;
  os: string;
  version: string;
  channel: string;
  text: string | null;
  has_file: number;
  issue_url: string | null;
}

export interface Report extends ReportSummary {
  language: string;
  contact: string | null;
  system: string | null;
  file_key: string | null;
  file_type: string | null;
  file_size: number | null;
}

export interface Draft {
  title: string;
  body: string;
  labels: string[];
}

type Row = Record<string, string | number>;

export interface Stats {
  days: number;
  filter: { platform?: Platform; channel?: string };
  daily: Row[];
  versions: Row[];
  features: Row[];
  languages: Row[];
  groups: Record<string, Row[]>;
  layout: {
    group: "uses" | "states" | "settings";
    points: { index: string; blobs: string[]; doubles: { name: string; alias: string; bool: boolean }[] }[];
  }[];
  today: { pings: number; points: number; limit: number; warn: boolean };
}
