<script setup lang="ts">
// One analytics view: its navbar, the period and filters, and the body
// once the stats are in (with a skeleton before and the error if any).
import { computed } from "vue";
import { CHANNELS, PLATFORMS, type Stats } from "../api";
import { PLATFORM } from "../labels";
import { PERIODS, useStats } from "../stats";

defineProps<{ title: string; description?: string }>();
defineSlots<{ default(props: { stats: Stats }): any }>();

const { stats, error, loading, reload, days, platform, channel } = useStats();
const ALL = "all";
const periodItems = PERIODS.map((d) => ({ label: `${d} days`, value: d }));
const platformItems = [{ label: "All platforms", value: ALL }, ...PLATFORMS.map((p) => ({ label: PLATFORM[p], value: p }))];
const channelItems = [
  { label: "All channels", value: ALL },
  ...CHANNELS.map((c) => ({ label: c[0].toUpperCase() + c.slice(1), value: c })),
];
const platformModel = computed({ get: () => platform.value ?? ALL, set: (v: string) => (platform.value = v === ALL ? undefined : (v as any)) });
const channelModel = computed({ get: () => channel.value ?? ALL, set: (v: string) => (channel.value = v === ALL ? undefined : v) });
</script>

<template>
  <UDashboardPanel :id="'analytics-' + title">
    <template #header>
      <UDashboardNavbar :title="title">
        <template #leading><UDashboardSidebarCollapse /></template>
        <template #right>
          <UButton icon="i-lucide-refresh-cw" color="neutral" variant="ghost" :loading="loading" aria-label="Reload" @click="reload" />
        </template>
      </UDashboardNavbar>
      <UDashboardToolbar>
        <template #left>
          <UTabs v-model="days" :items="periodItems" :content="false" size="xs" class="w-auto" />
          <USelect v-model="platformModel" :items="platformItems" size="sm" class="w-40" icon="i-lucide-monitor-smartphone" />
          <USelect v-model="channelModel" :items="channelItems" size="sm" class="w-36" icon="i-lucide-git-branch" />
        </template>
        <template #right>
          <span v-if="description" class="hidden md:block text-xs text-muted max-w-md text-right">{{ description }}</span>
        </template>
      </UDashboardToolbar>
    </template>
    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" icon="i-lucide-circle-alert" title="Analytics unavailable" :description="error" />
      <div v-else-if="!stats" class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <USkeleton v-for="i in 4" :key="i" class="h-28" />
        <USkeleton class="h-80 sm:col-span-2 xl:col-span-4" />
      </div>
      <div v-else class="flex flex-col gap-4 transition-opacity" :class="loading ? 'opacity-60' : ''">
        <slot :stats="stats" />
      </div>
    </template>
  </UDashboardPanel>
</template>
