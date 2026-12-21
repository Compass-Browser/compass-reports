<script setup lang="ts">
// Horizontal bars, one row each, scaled to the largest value: rankings,
// shares and averages read better this way than as a chart's columns.
import { computed } from "vue";

export interface Bar {
  label: string;
  value: number;
  display: string;
  hint?: string;
  color?: string;
  badge?: { label: string; color: "error" | "warning" | "success" | "neutral" | "primary" };
}
const props = defineProps<{ bars: Bar[]; max?: number; empty?: string }>();
const top = computed(() => props.max ?? Math.max(0, ...props.bars.map((b) => b.value)));
</script>

<template>
  <p v-if="!bars.length" class="text-sm text-muted py-6 text-center">{{ empty ?? "Nothing in this period." }}</p>
  <ul v-else class="flex flex-col gap-1.5">
    <li v-for="b in bars" :key="b.label" class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-sm">
      <div class="relative h-7 rounded-md overflow-hidden bg-elevated/60">
        <div
          class="absolute inset-y-0 left-0 rounded-md transition-[width] duration-500"
          :style="{ width: top ? `${Math.max(0.5, (100 * b.value) / top)}%` : '0', background: b.color ?? 'var(--ui-primary)', opacity: 0.28 }"
        />
        <UTooltip :text="b.hint" :disabled="!b.hint">
          <span class="relative flex items-center gap-2 h-full px-2.5 truncate text-default">
            {{ b.label }}
            <UBadge v-if="b.badge" :label="b.badge.label" :color="b.badge.color" variant="subtle" size="sm" />
          </span>
        </UTooltip>
      </div>
      <span class="tabular-nums font-medium text-highlighted min-w-16 text-right">{{ b.display }}</span>
    </li>
  </ul>
</template>
