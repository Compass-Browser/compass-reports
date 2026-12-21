<script setup lang="ts">
// A card holding a chart, with a switch to the same numbers as a table,
// for exact values and copying.
import type { TableColumn } from "@nuxt/ui";
import { ref } from "vue";

defineProps<{ title: string; description?: string; columns?: TableColumn<any>[]; rows?: Record<string, unknown>[] }>();
const asTable = ref(false);
</script>

<template>
  <UCard :ui="{ header: 'flex items-start justify-between gap-4', body: 'sm:p-4' }">
    <template #header>
      <div class="min-w-0">
        <h3 class="font-semibold text-highlighted">{{ title }}</h3>
        <p v-if="description" class="text-sm text-muted mt-0.5">{{ description }}</p>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        <slot name="actions" />
        <UButton
          v-if="columns && rows"
          :icon="asTable ? 'i-lucide-chart-column' : 'i-lucide-table'"
          :label="asTable ? 'Chart' : 'Table'"
          color="neutral"
          variant="ghost"
          size="xs"
          @click="asTable = !asTable"
        />
      </div>
    </template>
    <UTable v-if="asTable && columns && rows" :data="rows" :columns="columns" class="max-h-[480px]" sticky />
    <slot v-else />
  </UCard>
</template>
