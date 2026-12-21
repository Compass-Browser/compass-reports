import type { ReportSummary } from "./api";

export const when = (s: number, short = false) =>
  new Date(s * 1000).toLocaleString(undefined, short ? { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" } : { dateStyle: "medium", timeStyle: "short" });

export function kindBadge(r: Pick<ReportSummary, "type" | "kind">) {
  if (r.type === "crash") return { label: `Crash · ${r.kind}`, color: "error" as const, icon: "i-lucide-zap" };
  if (r.kind === "bug") return { label: "Bug", color: "warning" as const, icon: "i-lucide-bug" };
  return { label: "Idea", color: "success" as const, icon: "i-lucide-lightbulb" };
}
