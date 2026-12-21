<script setup lang="ts">
import type { Stats } from "../../api";
import AnalyticsPanel from "../../components/AnalyticsPanel.vue";
import DataCard from "../../components/DataCard.vue";
import StatTile from "../../components/StatTile.vue";
import { n, PANE } from "../../labels";
import { groupTotals, rate } from "../../stats";

function data(s: Stats) {
  const totals = groupTotals(s, "settings");
  const get = (name: string) => totals.find((t) => t.name === name) ?? { sum: 0, pings: 0 };
  const opens = get("opens");
  const panes = Object.keys(PANE).map((id) => {
    const o = get(`panes.${id}`);
    const c = get(`changes.${id}`);
    return { id, label: PANE[id], opened: rate(o), changed: rate(c), opens: o.sum, changes: c.sum, perOpen: o.sum ? c.sum / o.sum : 0 };
  });
  const maxOpened = Math.max(0, ...panes.map((p) => p.opened));
  const maxChanged = Math.max(0, ...panes.map((p) => p.changed));
  const neverChanged = panes.filter((p) => p.opens > 0 && p.changes === 0);
  return { opens, panes: panes.sort((a, b) => b.opened - a.opened), maxOpened, maxChanged, neverChanged };
}

// A cell's tint: stronger for more, never quite empty when there's any.
const tint = (v: number, max: number) => (max && v ? `color-mix(in oklab, var(--ui-primary) ${8 + Math.round((72 * v) / max)}%, transparent)` : "transparent");
</script>

<template>
  <AnalyticsPanel title="Settings usage" description="How often each pane is opened and changed, a day per install.">
    <template #default="{ stats }">
      <template v-for="d in [data(stats)]" :key="stats.days">
        <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <StatTile icon="i-lucide-settings" label="Settings opened a day" :value="n(rate(d.opens), 2)" hint="Per install" />
          <StatTile icon="i-lucide-mouse-pointer-click" label="Changes a day" :value="n(d.panes.reduce((a, p) => a + p.changed, 0), 2)" hint="Per install, all panes" />
          <StatTile icon="i-lucide-eye-off" label="Opened, never changed" :value="String(d.neverChanged.length)" :hint="d.neverChanged.map((p) => p.label).join(', ') || 'Every opened pane had a change'" />
        </div>
        <DataCard
          title="Panes"
          description="Darker is more. Changes per open: how often a visit ends in a change."
          :columns="[
            { accessorKey: 'label', header: 'Pane' },
            { accessorKey: 'opens', header: 'Opened' },
            { accessorKey: 'changes', header: 'Changed' },
            { accessorKey: 'perOpen', header: 'Changes per open', cell: ({ row }: any) => n(row.original.perOpen, 2) },
          ]"
          :rows="d.panes"
        >
          <div class="overflow-x-auto">
            <table class="w-full text-sm border-separate border-spacing-1">
              <thead>
                <tr class="text-xs text-muted">
                  <th class="text-left font-normal px-2">Pane</th>
                  <th class="font-normal px-2">Opened a day</th>
                  <th class="font-normal px-2">Changed a day</th>
                  <th class="font-normal px-2">Changes per open</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="p in d.panes" :key="p.id">
                  <td class="px-2 py-1.5 text-default">{{ p.label }}</td>
                  <td class="px-2 py-1.5 rounded-md text-center tabular-nums" :style="{ background: tint(p.opened, d.maxOpened) }">{{ n(p.opened, 3) }}</td>
                  <td class="px-2 py-1.5 rounded-md text-center tabular-nums" :style="{ background: tint(p.changed, d.maxChanged) }">{{ n(p.changed, 3) }}</td>
                  <td class="px-2 py-1.5 rounded-md text-center tabular-nums" :style="{ background: tint(p.perOpen, 1) }">
                    <span v-if="p.opens">{{ n(p.perOpen, 2) }}</span><span v-else class="text-dimmed">–</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </DataCard>
      </template>
    </template>
  </AnalyticsPanel>
</template>
