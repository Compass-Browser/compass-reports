// "Publish to GitHub" (admin.ts): turns one private report into an issue,
// only when someone clicks it in the dashboard, with the title and body
// they reviewed. A crash's dump is never published; a screenshot only when
// they tick it, as a link to /a/<token> (index.ts) in place of
// {{screenshot}}.

import type { Env } from "./env.ts";

export interface Report {
  id: string;
  type: "feedback" | "crash";
  kind: string;
  status: string;
  created_at: number;
  platform: string;
  os: string;
  version: string;
  channel: string;
  language: string;
  text: string;
  contact: string | null;
  system: string | null;
  file_key: string | null;
  file_type: string | null;
  file_size: number | null;
  issue_url: string | null;
  public_token: string | null;
}

const PLATFORM: Record<string, string> = {
  mac: "macOS",
  windows: "Windows",
  linux: "Linux",
  android: "Android",
  ios: "iOS",
};

const quote = (s: string) =>
  s
    .split("\n")
    .map((l) => "> " + l)
    .join("\n");

// draft is the issue the dashboard shows for review, before any edit.
export function draft(r: Report, opts: { screenshot: boolean; system: boolean }) {
  const firstLine = r.text.split("\n")[0].trim();
  const title =
    r.type === "crash"
      ? `Crash (${r.kind}) on ${PLATFORM[r.platform]} ${r.version}`
      : firstLine.length > 80
        ? firstLine.slice(0, 77) + "…"
        : firstLine || (r.kind === "bug" ? "Bug report" : "Idea");
  const lines: string[] = [];
  if (r.text) lines.push(quote(r.text), "");
  lines.push(
    `**App:** Compass ${r.version} (${r.channel}) on ${PLATFORM[r.platform]} ${r.os}`,
    `**Sent from:** the app's ${r.type === "crash" ? "crash prompt" : "feedback form"}, anonymously`,
  );
  if (opts.system && r.system) {
    const sys = JSON.parse(r.system) as Record<string, unknown>;
    lines.push("", "<details><summary>System</summary>", "");
    for (const [k, v] of Object.entries(sys)) lines.push(`- ${k}: ${String(v)}`);
    lines.push("", "</details>");
  }
  if (opts.screenshot && r.file_key && r.type === "feedback") lines.push("", "![Screenshot]({{screenshot}})");
  const labels = r.type === "crash" ? ["crash", "from-app"] : [r.kind === "bug" ? "bug" : "idea", "from-app"];
  return { title, body: lines.join("\n"), labels };
}

export async function createIssue(
  env: Env,
  issue: { title: string; body: string; labels: string[] },
): Promise<{ url: string } | { error: string }> {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPO) return { error: "github_not_configured" };
  const api = env.GITHUB_API ?? "https://api.github.com";
  const r = await fetch(`${api}/repos/${env.GITHUB_REPO}/issues`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "compass-reports",
      "content-type": "application/json",
    },
    body: JSON.stringify(issue),
  });
  if (!r.ok) return { error: `github_${r.status}` };
  const body = (await r.json()) as { html_url?: string };
  return body.html_url ? { url: body.html_url } : { error: "github_bad_answer" };
}
