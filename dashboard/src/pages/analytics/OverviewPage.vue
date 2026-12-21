<script setup lang="ts">
import type { Stats } from "../../api";
import AnalyticsPanel from "../../components/AnalyticsPanel.vue";
import DataCard from "../../components/DataCard.vue";
import StatTile from "../../components/StatTile.vue";
import { n, PLATFORM, PLATFORM_COLOR } from "../../labels";
import { compareVersions, dailySeries, num, platformsIn } from "../../stats";

function summary(s: Stats) {
  const series = dailySeries(s);
  const platforms = platformsIn(s.daily);
  const withPings = series.filter((d) => d.pings > 0);
  const pings = series.reduce((a, d) => a + d.pings, 0);
  const crashes = series.reduce((a, d) => a + d.crashes, 0);
  // Yesterday: today's pings are still coming in.
  const yesterday = series.at(-2)?.pings ?? 0;
  // The newest version each platform sent, and the share of pings on it.
  const newest = new Map<string, string>();
  for (const v of s.versions) {
    const cur = newest.get(String(v.platform));
    if (!cur || compareVersions(String(v.version), cur) > 0) newest.set(String(v.platform), String(v.version));
  }
  const versionPings = s.versions.reduce((a, v) => a + num(v.pings), 0);
  const onNewest = s.versions.filter((v) => newest.get(String(v.platform)) === String(v.version)).reduce((a, v) => a + num(v.pings), 0);
  return {
    series,
    platforms,
    avg: withPings.length ? pings / withPings.length : 0,
    yesterday,
    pings,
    crashes,
    crashRate: pings ? (100 * crashes) / pings : 0,
    newestShare: versionPings ? (100 * onNewest) / versionPings : 0,
    newest: newestHint(newest),
    quota: s.today.limit ? (100 * s.today.points) / s.today.limit : 0,
  };
}

// "20261221.0446 everywhere", or each platform's when they differ.
function newestHint(newest: Map<string, string>) {
  const versions = new Set(newest.values());
  if (!versions.size) return "No versions yet";
  if (versions.size === 1) return `${[...versions][0]} on ${newest.size === 1 ? PLATFORM[[...newest.keys()][0] as keyof typeof PLATFORM] : "every platform"}`;
  return [...newest].map(([p, v]) => `${PLATFORM[p as keyof typeof PLATFORM] ?? p} ${v}`).join(" · ");
}

const short = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
</script>

<template>
  <AnalyticsPanel title="Overview" description="Each ping is one install on one day with analytics on. Days can't be linked, so there are no unique users.">
    <template #default="{ stats }">
      <template v-for="m in [summary(stats)]" :key="stats.days">
        <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatTile icon="i-lucide-users" label="Active installs a day" :value="n(m.avg)" :hint="`Yesterday ${n(m.yesterday)} · ${n(m.pings)} pings in ${stats.days} days`" />
          <StatTile icon="i-lucide-bug" label="Crashes per 100 pings" :value="n(m.crashRate, 1)" :hint="`${n(m.crashes)} crashes reported by the pings`" />
          <StatTile icon="i-lucide-package-check" label="On the newest version" :value="`${n(m.newestShare, 0)}%`" :hint="m.newest" />
          <StatTile icon="i-lucide-gauge" label="Free plan today" :value="`${n(m.quota, 1)}%`" :hint="`${n(stats.today.points)} of ${n(stats.today.limit)} data points (${n(stats.today.pings)} pings)`">
            <UProgress :model-value="Math.min(100, m.quota)" :color="stats.today.warn ? 'warning' : 'primary'" size="sm" class="mt-1" />
            <template v-if="stats.today.warn" #badge><UBadge color="warning" variant="subtle" label="Over 70%" /></template>
          </StatTile>
        </div>

        <DataCard
          title="Pings a day"
          description="By platform; the last day is still filling up."
          :columns="[{ accessorKey: 'day', header: 'Day' }, ...m.platforms.map((p) => ({ accessorKey: p, header: PLATFORM[p] })), { accessorKey: 'crashes', header: 'Crashes' }]"
          :rows="[...m.series].reverse()"
        >
          <p v-if="!m.platforms.length" class="text-sm text-muted py-16 text-center">No pings in this period.</p>
          <UChart
            v-else
            type="area"
            stacked
            curve="monotone"
            :height="280"
            :data="m.series.map((d) => ({ ...d, label: short(d.day) }))"
            index="label"
            :categories="m.platforms.map((p) => ({ key: p, label: PLATFORM[p], color: PLATFORM_COLOR[p] }))"
            :format="(v: number) => n(v)"
          />
        </DataCard>

        <DataCard title="Crashes a day" description="Counted by the pings: crashes since the previous ping, whether or not a report was sent.">
          <UChart
            type="bar"
            :height="180"
            :data="m.series.map((d) => ({ ...d, label: short(d.day) }))"
            index="label"
            :categories="[{ key: 'crashes', label: 'Crashes', color: 'var(--ui-error)' }]"
            :format="(v: number) => n(v)"
          />
        </DataCard>
      </template>
    </template>
  </AnalyticsPanel>
</template>
