<script setup lang="ts">
import { ref } from "vue";
import type { Stats } from "../../api";
import AnalyticsPanel from "../../components/AnalyticsPanel.vue";
import BarList from "../../components/BarList.vue";
import DataCard from "../../components/DataCard.vue";
import { tableOf, toBars } from "../../fields";
import { featureTotals, groupTotals, platformsIn } from "../../stats";

const sort = ref<"value" | "name">("value");
const sortItems = [
  { label: "Most used", value: "value" },
  { label: "A–Z", value: "name" },
];

function data(s: Stats) {
  const all = [...featureTotals(s), ...groupTotals(s, "uses")];
  const counts = all.filter((t) => !t.bool && !["spaces", "profiles", "boosts"].includes(t.name));
  const sizes = all.filter((t) => ["spaces", "profiles", "boosts"].includes(t.name));
  const flags = all.filter((t) => t.bool);
  const platforms = platformsIn(s.features);
  return { counts, sizes, flags, platforms };
}
</script>

<template>
  <AnalyticsPanel title="Features" description="Uses: the average a day per install. Hover a bar for each platform.">
    <template #default="{ stats }">
      <template v-for="d in [data(stats)]" :key="stats.days">
        <DataCard title="Used a day, per install" v-bind="tableOf(d.counts, d.platforms)">
          <template #actions>
            <UTabs v-model="sort" :items="sortItems" :content="false" size="xs" variant="link" />
          </template>
          <BarList :bars="toBars(d.counts, sort)" />
        </DataCard>
        <div class="grid gap-4 lg:grid-cols-2">
          <DataCard title="Turned on" description="Share of installs." v-bind="tableOf(d.flags, d.platforms)">
            <BarList :bars="toBars(d.flags, sort)" :max="100" />
          </DataCard>
          <DataCard title="How much they have" description="Average per install." v-bind="tableOf(d.sizes, d.platforms)">
            <BarList :bars="toBars(d.sizes, sort)" />
          </DataCard>
        </div>
      </template>
    </template>
  </AnalyticsPanel>
</template>
