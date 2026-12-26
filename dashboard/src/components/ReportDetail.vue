<script setup lang="ts">
// One report: what was sent, and the actions on it. Publishing makes a
// public GitHub issue from the title and body as edited here.
import { useToast } from "@nuxt/ui/composables";
import { computed, reactive, ref, watch } from "vue";
import { api, type Draft, type Report } from "../api";
import { PLATFORM } from "../labels";
import { kindBadge, when } from "../reports";

const props = defineProps<{ id: string }>();
const emit = defineEmits<{ close: []; changed: [deleted: boolean] }>();
const toast = useToast();

const report = ref<Report | null>(null);
const error = ref("");
const busy = ref(false);

const draft = reactive({ title: "", body: "", labels: "", screenshot: false, system: false });
const confirmDelete = ref(false);
const confirmPublish = ref(false);

const system = computed(() => (report.value?.system ? (JSON.parse(report.value.system) as Record<string, unknown>) : null));
const hasShot = computed(() => !!report.value?.file_key && report.value.type === "feedback");
const heading = computed(() => {
  const r = report.value;
  if (!r) return "";
  return r.type === "crash" ? `Crash in the ${r.kind} process` : r.kind === "bug" ? "Bug report" : "Idea";
});

async function load() {
  error.value = "";
  report.value = null;
  try {
    report.value = (await api<{ report: Report }>("reports/" + props.id)).report;
    draft.screenshot = false;
    draft.system = false;
    if (report.value.status !== "published") await redraft();
  } catch (e) {
    error.value = (e as Error).message;
  }
}
watch(() => props.id, load, { immediate: true });

async function redraft() {
  const q = new URLSearchParams({ screenshot: draft.screenshot ? "1" : "0", system: draft.system ? "1" : "0" });
  const d = await api<Draft>(`reports/${props.id}/draft?${q}`);
  Object.assign(draft, { title: d.title, body: d.body, labels: d.labels.join(", ") });
}

async function run(what: () => Promise<unknown>, done: string, deleted = false) {
  busy.value = true;
  try {
    await what();
    toast.add({ title: done, color: "success", icon: "i-lucide-check" });
    emit("changed", deleted);
    if (!deleted) await load();
  } catch (e) {
    toast.add({ title: "Failed", description: (e as Error).message, color: "error", icon: "i-lucide-circle-alert" });
  } finally {
    busy.value = false;
  }
}

const setStatus = (status: "new" | "dismissed") =>
  run(() => api(`reports/${props.id}/status`, { method: "POST", body: JSON.stringify({ status }) }), status === "new" ? "Back to new" : "Dismissed");
const remove = () => {
  confirmDelete.value = false;
  return run(() => api("reports/" + props.id, { method: "DELETE" }), "Deleted", true);
};
const publish = () => {
  confirmPublish.value = false;
  return run(
    () =>
      api(`reports/${props.id}/publish`, {
        method: "POST",
        body: JSON.stringify({
          title: draft.title,
          body: draft.body,
          screenshot: draft.screenshot,
          labels: draft.labels.split(",").map((s) => s.trim()).filter(Boolean),
        }),
      }),
    "Published to GitHub",
  );
};
</script>

<template>
  <UDashboardPanel id="report">
    <template #header>
      <UDashboardNavbar :title="heading" :toggle="false">
        <template #leading>
          <UButton icon="i-lucide-arrow-left" color="neutral" variant="ghost" class="lg:hidden" aria-label="Back" @click="emit('close')" />
        </template>
        <template #right>
          <template v-if="report">
            <UButton v-if="report.status === 'new'" label="Dismiss" icon="i-lucide-archive" color="neutral" variant="soft" :loading="busy" @click="setStatus('dismissed')" />
            <UButton v-if="report.status === 'dismissed'" label="Back to new" icon="i-lucide-undo-2" color="neutral" variant="soft" :loading="busy" @click="setStatus('new')" />
            <UButton v-if="report.issue_url" :to="report.issue_url" target="_blank" label="Issue" icon="i-lucide-external-link" color="neutral" variant="soft" />
            <UTooltip text="Delete for good">
              <UButton icon="i-lucide-trash-2" color="error" variant="ghost" aria-label="Delete" @click="confirmDelete = true" />
            </UTooltip>
          </template>
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" title="Couldn't load the report" :description="error" />
      <div v-else-if="!report" class="flex flex-col gap-3"><USkeleton class="h-6 w-1/2" /><USkeleton class="h-32" /><USkeleton class="h-48" /></div>
      <div v-else class="flex flex-col gap-6 max-w-3xl">
        <div class="flex flex-wrap items-center gap-2 text-sm text-muted">
          <UBadge v-bind="kindBadge(report)" variant="subtle" />
          <UBadge :label="report.status" variant="outline" :color="report.status === 'published' ? 'primary' : 'neutral'" />
          <span>{{ PLATFORM[report.platform] }} {{ report.os }}</span>
          <span>·</span>
          <span>Compass {{ report.version }} ({{ report.channel }})</span>
          <span>·</span>
          <span>{{ report.language }}</span>
          <span>·</span>
          <span>{{ when(report.created_at) }}</span>
        </div>

        <div v-if="report.text" class="whitespace-pre-wrap rounded-lg bg-elevated/50 p-4 text-highlighted">{{ report.text }}</div>
        <p v-else class="text-muted italic">No text.</p>

        <UAlert v-if="report.contact" icon="i-lucide-at-sign" color="neutral" variant="subtle" title="Contact the user typed" :description="report.contact" />

        <img v-if="hasShot" :src="`/admin/api/reports/${report.id}/file`" alt="Screenshot" class="rounded-lg border border-default max-w-full" />
        <!-- external: the Worker serves the file; as a route it goes to the list. -->
        <UAlert
          v-if="report.file_key && report.type === 'crash'"
          icon="i-lucide-file-archive"
          color="neutral"
          variant="outline"
          :title="`${report.file_type === 'application/json' ? 'Diagnostic' : 'Minidump'}, ${Math.round((report.file_size ?? 0) / 1024)} KB`"
          description="Symbolicate it locally with the release's symbols. It's never published."
          :actions="[{ label: 'Download', icon: 'i-lucide-download', to: `/admin/api/reports/${report.id}/file`, external: true, color: 'neutral', variant: 'soft' }]"
        />

        <UCard v-if="system" :ui="{ body: 'p-0 sm:p-0' }">
          <template #header><h3 class="font-semibold text-highlighted">System info</h3></template>
          <dl class="divide-y divide-default text-sm">
            <div v-for="(v, k) in system" :key="k" class="grid grid-cols-[minmax(0,12rem)_1fr] gap-4 px-4 py-2">
              <dt class="text-muted truncate">{{ k }}</dt>
              <dd class="text-highlighted break-all">{{ String(v) }}</dd>
            </div>
          </dl>
        </UCard>

        <UCard v-if="report.status !== 'published'">
          <template #header>
            <h3 class="font-semibold text-highlighted">Publish to GitHub</h3>
            <p class="text-sm text-muted">Review everything below: it becomes a public issue. The dump of a crash is never included.</p>
          </template>
          <div class="flex flex-col gap-4">
            <div class="flex flex-wrap gap-6">
              <UCheckbox v-model="draft.screenshot" :disabled="!hasShot" label="Include the screenshot" description="As a public link" @update:model-value="redraft" />
              <UCheckbox v-model="draft.system" :disabled="!report.system" label="Include system info" @update:model-value="redraft" />
            </div>
            <UFormField label="Title"><UInput v-model="draft.title" class="w-full" /></UFormField>
            <UFormField label="Body" hint="Markdown">
              <UTextarea v-model="draft.body" autoresize :rows="10" :maxrows="30" class="w-full" :ui="{ base: 'font-mono text-xs' }" />
            </UFormField>
            <UFormField label="Labels" hint="Comma-separated"><UInput v-model="draft.labels" class="w-full" /></UFormField>
            <div>
              <UButton label="Publish" icon="i-lucide-github" :disabled="!draft.title.trim()" :loading="busy" @click="confirmPublish = true" />
            </div>
          </div>
        </UCard>
      </div>

      <UModal v-model:open="confirmPublish" title="Create a public GitHub issue?" description="Anyone will be able to read its title and body.">
        <template #footer>
          <UButton label="Cancel" color="neutral" variant="ghost" @click="confirmPublish = false" />
          <UButton label="Publish" icon="i-lucide-github" @click="publish" />
        </template>
      </UModal>
      <UModal v-model:open="confirmDelete" title="Delete this report?" description="The report and its file are deleted for good.">
        <template #footer>
          <UButton label="Cancel" color="neutral" variant="ghost" @click="confirmDelete = false" />
          <UButton label="Delete" color="error" icon="i-lucide-trash-2" @click="remove" />
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>
