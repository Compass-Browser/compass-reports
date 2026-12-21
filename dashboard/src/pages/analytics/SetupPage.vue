<script setup lang="ts">
import type { Stats } from "../../api";
import AnalyticsPanel from "../../components/AnalyticsPanel.vue";
import BarList from "../../components/BarList.vue";
import DataCard from "../../components/DataCard.vue";
import { tableOf, toBars } from "../../fields";
import { field, n, PALETTE, value } from "../../labels";
import { enumNames, enumTotals, groupTotals, platformsIn } from "../../stats";

function data(s: Stats) {
  const totals = groupTotals(s, "states");
  const platforms = platformsIn(s.groups["states"] ?? []);
  const enums = enumNames(s, "states").map((name) => {
    const values = enumTotals(s, "states", name);
    const total = values.reduce((a, v) => a + v.pings, 0);
    return { name, total, values: values.map((v) => ({ ...v, label: value(v.value), share: total ? (100 * v.pings) / total : 0 })) };
  });
  return { flags: totals.filter((t) => t.bool), numbers: totals.filter((t) => !t.bool), enums, platforms };
}
</script>

<template>
  <AnalyticsPanel title="Setup" description="How installs are set up, from the pings that sent it (newer versions only).">
    <template #default="{ stats }">
      <template v-for="d in [data(stats)]" :key="stats.days">
        <div class="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <DataCard
            v-for="e in d.enums"
            :key="e.name"
            :title="field(e.name)"
            :columns="[{ accessorKey: 'label', header: 'Value' }, { accessorKey: 'pings', header: 'Pings' }, { accessorKey: 'share', header: 'Share', cell: ({ row }: any) => n(row.original.share, 1) + '%' }]"
            :rows="e.values"
          >
            <p v-if="!e.total" class="text-sm text-muted py-12 text-center">Not sent in this period.</p>
            <UChart v-else type="donut" :height="200" :thickness="22" :data="e.values" index="label" :categories="['pings']" :colors="PALETTE" :format="(v: number) => n((100 * v) / e.total, 1) + '%'">
              <template #center>
                <span class="text-lg font-semibold text-highlighted tabular-nums">{{ n(e.total) }}</span>
                <span class="text-xs text-muted">pings</span>
              </template>
            </UChart>
          </DataCard>
        </div>
        <div class="grid gap-4 lg:grid-cols-2">
          <DataCard title="Turned on" description="Share of installs." v-bind="tableOf(d.flags, d.platforms)">
            <BarList :bars="toBars(d.flags)" :max="100" />
          </DataCard>
          <DataCard title="Numbers" description="Average per install." v-bind="tableOf(d.numbers, d.platforms)">
            <BarList :bars="toBars(d.numbers)" />
          </DataCard>
        </div>
      </template>
    </template>
  </AnalyticsPanel>
</template>
