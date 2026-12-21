<script setup lang="ts">
import type { NavigationMenuItem } from "@nuxt/ui";
import { computed, ref } from "vue";
import { useRoute } from "vue-router";
import { api } from "./api";
import { ANALYTICS } from "./router";

const route = useRoute();
const version = ref("");
api<{ commit: string | null; bundle_sha256: string | null }>("version")
  .then((v) => (version.value = v.commit ? `${v.commit.slice(0, 7)} · ${String(v.bundle_sha256).slice(0, 12)}` : "local build"))
  .catch(() => {});

// Moving between analytics views keeps the period and filters.
const keep = computed(() => (String(route.name ?? "") === "reports" ? {} : route.query));
const items = computed<NavigationMenuItem[][]>(() => [
  [
    { label: "Reports", icon: "i-lucide-inbox", to: { name: "reports" }, active: route.name === "reports" },
    {
      label: "Analytics",
      icon: "i-lucide-chart-line",
      type: "trigger",
      defaultOpen: true,
      active: String(route.path).startsWith("/analytics"),
      children: ANALYTICS.map((a) => ({ label: a.label, icon: a.icon, to: { name: a.name, query: keep.value } })),
    },
  ],
]);
</script>

<template>
  <UApp :tooltip="{ delayDuration: 200 }">
    <UDashboardGroup unit="rem" storage="local">
      <UDashboardSidebar collapsible resizable :default-size="15" :ui="{ footer: 'lg:border-t lg:border-default' }">
        <template #header="{ collapsed }">
          <div class="flex items-center gap-2 px-1 min-w-0">
            <UIcon name="i-lucide-compass" class="size-5 text-primary shrink-0" />
            <span v-if="!collapsed" class="font-semibold truncate">Compass reports</span>
          </div>
        </template>
        <template #default="{ collapsed }">
          <UNavigationMenu :collapsed="collapsed" :items="items[0]" orientation="vertical" tooltip popover />
        </template>
        <template #footer="{ collapsed }">
          <div class="flex items-center gap-2 w-full" :class="collapsed ? 'flex-col' : ''">
            <UColorModeButton />
            <UTooltip v-if="version" text="Deployed commit and bundle SHA-256 (README, Verifying a build)">
              <span v-if="!collapsed" class="text-xs font-mono text-dimmed truncate">{{ version }}</span>
            </UTooltip>
          </div>
        </template>
      </UDashboardSidebar>
      <RouterView />
    </UDashboardGroup>
  </UApp>
</template>
