<script setup lang="ts">
// Feedback and crash reports: the list (filters in the query) and the one
// the route names.
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { api, PLATFORMS, type ReportSummary } from "../api";
import ReportDetail from "../components/ReportDetail.vue";
import { PLATFORM } from "../labels";
import { kindBadge, when } from "../reports";

const PAGE = 50;
const route = useRoute();
const router = useRouter();
const id = computed(() => (typeof route.params.id === "string" && route.params.id) || "");

const q = (k: string, fallback = "") => computed({
  get: () => (typeof route.query[k] === "string" ? (route.query[k] as string) : fallback),
  set: (v: string) => router.replace({ query: { ...route.query, [k]: v === fallback ? undefined : v } }),
});
const type = q("type", "all");
const status = q("status", "new");
const platform = q("platform", "all");

const typeItems = [
  { label: "All", value: "all" },
  { label: "Feedback", value: "feedback" },
  { label: "Crashes", value: "crash" },
];
const statusItems = [
  { label: "New", value: "new" },
  { label: "Published", value: "published" },
  { label: "Dismissed", value: "dismissed" },
  { label: "Any status", value: "any" },
];
const platformItems = [{ label: "All platforms", value: "all" }, ...PLATFORMS.map((p) => ({ label: PLATFORM[p], value: p }))];

const reports = ref<ReportSummary[]>([]);
const loading = ref(false);
const more = ref(false);
const error = ref("");

async function load(append = false) {
  const params = new URLSearchParams();
  if (type.value !== "all") params.set("type", type.value);
  if (status.value !== "any") params.set("status", status.value);
  if (platform.value !== "all") params.set("platform", platform.value);
  if (append && reports.value.length) params.set("before", String(reports.value.at(-1)!.created_at));
  loading.value = true;
  error.value = "";
  try {
    const r = await api<{ reports: ReportSummary[] }>("reports?" + params);
    reports.value = append ? [...reports.value, ...r.reports] : r.reports;
    more.value = r.reports.length === PAGE;
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    loading.value = false;
  }
}
watch([type, status, platform], () => load(), { immediate: true });

const open = (r: ReportSummary) => router.push({ name: "reports", params: { id: r.id }, query: route.query });
const close = () => router.push({ name: "reports", query: route.query });
async function changed(deleted: boolean) {
  await load();
  if (deleted) close();
}
</script>

<template>
  <UDashboardPanel id="reports-list" :default-size="28" :min-size="22" :max-size="40" resizable :class="id ? 'hidden lg:flex' : ''">
    <template #header>
      <UDashboardNavbar title="Reports">
        <template #leading><UDashboardSidebarCollapse /></template>
        <template #trailing><UBadge :label="String(reports.length) + (more ? '+' : '')" variant="subtle" /></template>
        <template #right>
          <UButton icon="i-lucide-refresh-cw" color="neutral" variant="ghost" :loading="loading" aria-label="Reload" @click="load()" />
        </template>
      </UDashboardNavbar>
      <UDashboardToolbar>
        <UTabs v-model="type" :items="typeItems" :content="false" size="xs" />
      </UDashboardToolbar>
      <div class="flex gap-2 px-4 py-2 border-b border-default">
        <USelect v-model="status" :items="statusItems" size="sm" class="flex-1" />
        <USelect v-model="platform" :items="platformItems" size="sm" class="flex-1" />
      </div>
    </template>
    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" title="Couldn't load the reports" :description="error" />
      <div v-else-if="loading && !reports.length" class="flex flex-col gap-2">
        <USkeleton v-for="i in 6" :key="i" class="h-20" />
      </div>
      <UEmpty v-else-if="!reports.length" icon="i-lucide-inbox" title="Nothing here" description="No reports match these filters." />
      <div v-else class="flex flex-col -mx-4 sm:-mx-6 -my-4 sm:-my-6 divide-y divide-default">
        <button
          v-for="r in reports"
          :key="r.id"
          type="button"
          class="text-left px-4 sm:px-6 py-3 border-l-2 transition-colors cursor-pointer"
          :class="r.id === id ? 'border-primary bg-primary/10' : 'border-transparent hover:bg-elevated/50'"
          @click="open(r)"
        >
          <div class="flex items-center gap-1.5 mb-1">
            <UBadge v-bind="kindBadge(r)" size="sm" variant="subtle" />
            <UBadge v-if="r.status !== 'new'" :label="r.status" size="sm" variant="outline" :color="r.status === 'published' ? 'primary' : 'neutral'" />
            <UIcon v-if="r.has_file" :name="r.type === 'crash' ? 'i-lucide-file-archive' : 'i-lucide-image'" class="size-3.5 text-muted" />
            <span class="ms-auto text-xs text-muted">{{ when(r.created_at, true) }}</span>
          </div>
          <p class="text-sm truncate" :class="r.text ? 'text-highlighted' : 'text-muted italic'">{{ r.text || "No text" }}</p>
          <p class="text-xs text-muted truncate">{{ PLATFORM[r.platform] }} {{ r.os }} · {{ r.version }} {{ r.channel }}</p>
        </button>
        <div v-if="more" class="p-3 flex justify-center">
          <UButton label="Older" color="neutral" variant="soft" :loading="loading" @click="load(true)" />
        </div>
      </div>
    </template>
  </UDashboardPanel>

  <ReportDetail v-if="id" :id="id" @close="close" @changed="changed" />
  <UDashboardPanel v-else id="reports-empty" class="hidden lg:flex">
    <template #body>
      <UEmpty icon="i-lucide-mail-open" title="Choose a report" description="Read it, then dismiss it or publish it to GitHub." class="m-auto" />
    </template>
  </UDashboardPanel>
</template>
