// FieldTotals (stats.ts) as bars and as a table with a column per platform.
import type { TableColumn } from "@nuxt/ui";
import type { Platform } from "./api";
import type { Bar } from "./components/BarList.vue";
import { field, n, PLATFORM } from "./labels";
import { rate, type FieldTotal } from "./stats";

const show = (t: FieldTotal, v: { sum: number; pings: number }) =>
  v.pings ? (t.bool ? `${n(100 * rate(v), 1)}%` : n(rate(v), 2)) : "–";

export function toBars(totals: FieldTotal[], sort: "value" | "name" = "value"): Bar[] {
  const bars = totals.map((t) => ({
    label: field(t.name),
    value: t.bool ? 100 * rate(t) : rate(t),
    display: show(t, t),
    hint:
      Object.entries(t.byPlatform)
        .map(([p, v]) => `${PLATFORM[p as Platform]} ${show(t, v!)}`)
        .join(" · ") + ` (${t.name})`,
  }));
  return sort === "name" ? bars.sort((a, b) => a.label.localeCompare(b.label)) : bars.sort((a, b) => b.value - a.value);
}

export function tableOf(totals: FieldTotal[], platforms: Platform[]) {
  const columns: TableColumn<any>[] = [
    { accessorKey: "label", header: "" },
    { accessorKey: "all", header: "All" },
    ...platforms.map((p) => ({ accessorKey: p, header: PLATFORM[p] })),
  ];
  const rows = totals.map((t) => ({
    label: field(t.name),
    all: show(t, t),
    ...Object.fromEntries(platforms.map((p) => [p, t.byPlatform[p] ? show(t, t.byPlatform[p]!) : "–"])),
  }));
  return { columns, rows };
}
