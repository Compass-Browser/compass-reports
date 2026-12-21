<script setup lang="ts">
defineProps<{ label: string; value: string; hint?: string; icon: string; color?: "primary" | "error" | "warning" | "success" | "neutral" }>();
</script>

<template>
  <UPageCard :icon="icon" :title="label" variant="subtle" :ui="{ container: 'gap-y-1.5', leading: 'p-2 rounded-full bg-primary/10 ring ring-inset ring-primary/25', title: 'font-normal text-muted text-xs uppercase' }">
    <div class="flex items-baseline gap-2">
      <span class="text-2xl font-semibold text-highlighted tabular-nums">{{ value }}</span>
      <slot name="badge" />
    </div>
    <p v-if="hint" class="text-xs text-muted">{{ hint }}</p>
    <slot />
  </UPageCard>
</template>
