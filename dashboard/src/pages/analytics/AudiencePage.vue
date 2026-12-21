<script setup lang="ts">
import type { Platform, Stats } from "../../api";
import AnalyticsPanel from "../../components/AnalyticsPanel.vue";
import BarList from "../../components/BarList.vue";
import DataCard from "../../components/DataCard.vue";
import { channel, CHANNEL_COLOR, n, PLATFORM, PLATFORM_COLOR } from "../../labels";
import { compareVersions, num } from "../../stats";

const LANGUAGES = new Intl.DisplayNames(undefined, { type: "language" });
const language = (code: string) => {
  try {
    return LANGUAGES.of(code) ?? code;
  } catch {
    return code || "Unknown";
  }
};

function data(s: Stats) {
  const byPlatform = new Map<Platform, number>();
  const byChannel = new Map<string, number>();
  for (const v of s.versions) {
    byPlatform.set(v.platform as Platform, (byPlatform.get(v.platform as Platform) ?? 0) + num(v.pings));
    byChannel.set(String(v.channel), (byChannel.get(String(v.channel)) ?? 0) + num(v.pings));
  }
  const total = [...byPlatform.values()].reduce((a, b) => a + b, 0);
  const langTotal = s.languages.reduce((a, l) => a + num(l.pings), 0);
  return {
    total,
    platforms: [...byPlatform].sort((a, b) => b[1] - a[1]).map(([p, pings]) => ({ label: PLATFORM[p] ?? p, pings, color: PLATFORM_COLOR[p] })),
    channels: [...byChannel].sort((a, b) => b[1] - a[1]).map(([c, pings]) => ({ label: channel(c), pings, color: CHANNEL_COLOR[c] ?? "#64748b" })),
    versions: [...s.versions]
      .sort((a, b) => num(b.pings) - num(a.pings) || compareVersions(String(b.version), String(a.version)))
      .slice(0, 15)
      .map((v) => ({
        label: `${PLATFORM[v.platform as Platform] ?? v.platform} ${v.version} · ${v.channel}`,
        value: num(v.pings),
        display: n(v.pings),
        color: PLATFORM_COLOR[v.platform as Platform],
      })),
    languages: s.languages.map((l) => ({
      label: language(String(l.language)),
      value: num(l.pings),
      display: langTotal ? `${n((100 * num(l.pings)) / langTotal, 1)}%` : "–",
      hint: `${String(l.language)} · ${n(l.pings)} pings`,
    })),
  };
}
</script>

<template>
  <AnalyticsPanel title="Audience" description="Where the pings come from. Shares are of pings, not of people.">
    <template #default="{ stats }">
      <template v-for="d in [data(stats)]" :key="stats.days">
        <div class="grid gap-4 lg:grid-cols-2">
          <DataCard title="Platforms" :columns="[{ accessorKey: 'label', header: 'Platform' }, { accessorKey: 'pings', header: 'Pings' }]" :rows="d.platforms">
            <p v-if="!d.total" class="text-sm text-muted py-12 text-center">No pings in this period.</p>
            <UChart v-else type="donut" :height="220" :data="d.platforms" index="label" :categories="['pings']" :colors="d.platforms.map((p) => p.color)" :format="(v: number) => n(v)">
              <template #center>
                <span class="text-lg font-semibold text-highlighted tabular-nums">{{ n(d.total) }}</span>
                <span class="text-xs text-muted">pings</span>
              </template>
            </UChart>
          </DataCard>
          <DataCard title="Channels" :columns="[{ accessorKey: 'label', header: 'Channel' }, { accessorKey: 'pings', header: 'Pings' }]" :rows="d.channels">
            <p v-if="!d.total" class="text-sm text-muted py-12 text-center">No pings in this period.</p>
            <UChart v-else type="donut" :height="220" :data="d.channels" index="label" :categories="['pings']" :colors="d.channels.map((c) => c.color)" :format="(v: number) => n(v)">
              <template #center>
                <span class="text-lg font-semibold text-highlighted tabular-nums">{{ d.channels.length }}</span>
                <span class="text-xs text-muted">channels</span>
              </template>
            </UChart>
          </DataCard>
        </div>
        <div class="grid gap-4 lg:grid-cols-2">
          <DataCard title="Versions" description="The 15 with the most pings.">
            <BarList :bars="d.versions" />
          </DataCard>
          <DataCard title="Languages" description="The browser's language.">
            <BarList :bars="d.languages" />
          </DataCard>
        </div>
      </template>
    </template>
  </AnalyticsPanel>
</template>
