<script setup lang="ts">
import type { Stats } from "../../api";
import AnalyticsPanel from "../../components/AnalyticsPanel.vue";
import BarList, { type Bar } from "../../components/BarList.vue";
import DataCard from "../../components/DataCard.vue";
import { n, PLATFORM, PLATFORM_COLOR } from "../../labels";
import { compareVersions, dailySeries, num } from "../../stats";
import { PLATFORMS, type Platform } from "../../api";

// Below this many pings a version's rate is noise: shown, never flagged.
const MIN_PINGS = 20;

function versions(s: Stats) {
  const rows = s.versions
    .map((v) => ({
      platform: String(v.platform) as Platform,
      version: String(v.version),
      channel: String(v.channel),
      pings: num(v.pings),
      crashes: num(v.crashes),
    }))
    .map((v) => ({ ...v, rate: v.pings ? (100 * v.crashes) / v.pings : 0 }))
    .sort((a, b) => PLATFORMS.indexOf(a.platform) - PLATFORMS.indexOf(b.platform) || compareVersions(b.version, a.version));
  // A version worse than the one before it on its platform, whatever the
  // channel (a beta against the stable it follows).
  return rows.map((v) => {
    const prev = rows.find((o) => o.platform === v.platform && compareVersions(o.version, v.version) < 0 && o.pings >= MIN_PINGS);
    const worse = !!prev && v.pings >= MIN_PINGS && prev.pings >= MIN_PINGS && v.rate > prev.rate * 1.5 && v.crashes >= 3;
    return { ...v, prev, worse };
  });
}

function bars(s: Stats): Bar[] {
  return versions(s).map((v) => ({
    label: `${PLATFORM[v.platform] ?? v.platform} ${v.version} · ${v.channel}`,
    value: v.rate,
    display: n(v.rate, 2),
    color: v.worse ? "var(--ui-error)" : PLATFORM_COLOR[v.platform],
    hint: `${n(v.crashes)} crashes in ${n(v.pings)} pings` + (v.prev ? ` · ${v.prev.version} had ${n(v.prev.rate, 2)}` : ""),
    badge: v.worse ? { label: "Worse than " + v.prev!.version, color: "error" } : v.pings < MIN_PINGS ? { label: "Few pings", color: "neutral" } : undefined,
  }));
}

function crashRate(s: Stats) {
  return dailySeries(s).map((d) => ({
    label: new Date(d.day + "T00:00:00Z").toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" }),
    rate: d.pings ? (100 * d.crashes) / d.pings : 0,
  }));
}
</script>

<template>
  <AnalyticsPanel title="Stability" description="Crashes per 100 pings. A version is flagged when it's 1.5× worse than the one before it on its platform.">
    <template #default="{ stats }">
      <DataCard title="Crashes per 100 pings, a day">
        <UChart
          type="line"
          curve="monotone"
          points
          :height="220"
          :data="crashRate(stats)"
          index="label"
          :categories="[{ key: 'rate', label: 'Crashes per 100 pings', color: 'var(--ui-error)' }]"
          :format="(v: number) => n(v, 2)"
        />
      </DataCard>
      <DataCard
        title="By version"
        description="Newest first on each platform. Hover a bar for its crashes and the version before."
        :columns="[
          { accessorKey: 'platform', header: 'Platform' },
          { accessorKey: 'version', header: 'Version' },
          { accessorKey: 'channel', header: 'Channel' },
          { accessorKey: 'pings', header: 'Pings' },
          { accessorKey: 'crashes', header: 'Crashes' },
          { accessorKey: 'rate', header: 'Per 100 pings', cell: ({ row }: any) => n(row.original.rate, 2) },
        ]"
        :rows="versions(stats)"
      >
        <BarList :bars="bars(stats)" empty="No versions in this period." />
      </DataCard>
    </template>
  </AnalyticsPanel>
</template>
