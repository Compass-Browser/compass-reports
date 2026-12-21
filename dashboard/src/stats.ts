// The analytics views' shared state: the period and filters from the
// route's query, and the stats for them (fetched once per combination and
// kept while the page is open).
import { computed, ref, shallowRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api, CHANNELS, PLATFORMS, type Platform, type Stats } from "./api";

export const PERIODS = [7, 30, 90] as const;
const cache = new Map<string, Promise<Stats>>();

export function useFilters() {
  const route = useRoute();
  const router = useRouter();
  const set = (k: string, v: string | number | undefined) =>
    router.replace({ query: { ...route.query, [k]: v === undefined || v === "" ? undefined : String(v) } });
  const days = computed({
    get: () => (PERIODS as readonly number[]).find((d) => String(d) === route.query.days) ?? 30,
    set: (v: number) => set("days", v === 30 ? undefined : v),
  });
  const platform = computed({
    get: () => PLATFORMS.find((p) => p === route.query.platform),
    set: (v: Platform | undefined) => set("platform", v),
  });
  const channel = computed({
    get: () => CHANNELS.find((c) => c === route.query.channel),
    set: (v: string | undefined) => set("channel", v),
  });
  return { days, platform, channel };
}

export function useStats() {
  const { days, platform, channel } = useFilters();
  const stats = shallowRef<Stats | null>(null);
  const error = ref("");
  const loading = ref(true);
  const key = computed(() => {
    const q = new URLSearchParams({ days: String(days.value) });
    if (platform.value) q.set("platform", platform.value);
    if (channel.value) q.set("channel", channel.value);
    return q.toString();
  });
  async function load(force = false) {
    loading.value = true;
    error.value = "";
    if (force || !cache.has(key.value)) {
      const p = api<Stats>("stats?" + key.value);
      p.catch(() => cache.delete(key.value));
      cache.set(key.value, p);
    }
    const k = key.value;
    try {
      const s = await cache.get(k)!;
      if (k === key.value) stats.value = s;
    } catch (e) {
      if (k === key.value) error.value = (e as Error).message;
    } finally {
      if (k === key.value) loading.value = false;
    }
  }
  watch(key, () => load(), { immediate: true });
  return { stats, error, loading, reload: () => load(true), days, platform, channel };
}

export const num = (x: unknown) => Number(x) || 0;
export const dayOf = (x: unknown) => String(x).slice(0, 10);

// The platforms that sent anything, in the fixed order.
export function platformsIn(rows: { platform?: unknown }[]): Platform[] {
  const seen = new Set(rows.map((r) => r.platform));
  return PLATFORMS.filter((p) => seen.has(p));
}

// Days of the period, oldest first, with each platform's pings and the
// crashes; a day nobody pinged on is zero, not missing.
export function dailySeries(s: Stats) {
  const byDay = new Map<string, Record<string, number>>();
  const end = new Date();
  for (let i = s.days - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate() - i));
    byDay.set(d.toISOString().slice(0, 10), { crashes: 0, pings: 0 });
  }
  for (const r of s.daily) {
    const row = byDay.get(dayOf(r.day));
    if (!row) continue;
    row[String(r.platform)] = (row[String(r.platform)] ?? 0) + num(r.pings);
    row.pings += num(r.pings);
    row.crashes += num(r.crashes);
  }
  return [...byDay].map(([day, v]) => ({ ...v, day, pings: v.pings, crashes: v.crashes }) as Record<string, number> & { day: string; pings: number; crashes: number });
}

// Compass versions sort as strings (dates); Chromium-style ones by parts.
export function compareVersions(a: string, b: string) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

export interface FieldTotal {
  name: string;
  bool: boolean;
  // The sum over the period, and the pings that could have sent it.
  sum: number;
  pings: number;
  byPlatform: Partial<Record<Platform, { sum: number; pings: number }>>;
}

// A group's (uses, states, settings) counts and booleans, summed over the
// selected platforms. Each of its points has its own pings: the ones that
// sent the group.
export function groupTotals(s: Stats, group: string): FieldTotal[] {
  const out: FieldTotal[] = [];
  for (const point of s.layout.find((g) => g.group === group)?.points ?? []) {
    const rows = s.groups[point.index] ?? [];
    for (const d of point.doubles) {
      const t: FieldTotal = { name: d.name, bool: d.bool, sum: 0, pings: 0, byPlatform: {} };
      for (const r of rows) {
        const p = r.platform as Platform;
        const v = { sum: num(r[d.alias]), pings: num(r.pings) };
        t.byPlatform[p] = v;
        t.sum += v.sum;
        t.pings += v.pings;
      }
      out.push(t);
    }
  }
  return out;
}

// The ping's own features (always sent): the same shape.
export function featureTotals(s: Stats): FieldTotal[] {
  const BOOL = ["sync_enabled", "adblock_enabled", "default_browser"];
  const names = s.features.length ? Object.keys(s.features[0]).filter((k) => !["platform", "pings", "crashes"].includes(k)) : [];
  return names.map((name) => {
    const t: FieldTotal = { name, bool: BOOL.includes(name), sum: 0, pings: 0, byPlatform: {} };
    for (const r of s.features) {
      const v = { sum: num(r[name]), pings: num(r.pings) };
      t.byPlatform[r.platform as Platform] = v;
      t.sum += v.sum;
      t.pings += v.pings;
    }
    return t;
  });
}

// An enum's values with their pings, most first.
export function enumTotals(s: Stats, group: string, blob: string) {
  const by = new Map<string, number>();
  for (const r of s.groups[`${group}:${blob}`] ?? []) by.set(String(r.value ?? ""), (by.get(String(r.value ?? "")) ?? 0) + num(r.pings));
  return [...by].map(([value, pings]) => ({ value, pings })).sort((a, b) => b.pings - a.pings);
}

export function enumNames(s: Stats, group: string): string[] {
  return (s.layout.find((g) => g.group === group)?.points ?? []).flatMap((p) => p.blobs);
}

// An average per ping, or a share for a boolean.
export const rate = (t: { sum: number; pings: number }) => (t.pings ? t.sum / t.pings : 0);
