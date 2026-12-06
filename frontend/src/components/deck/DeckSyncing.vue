<script setup lang="ts">
import { useKindI18n } from '@/composables/useKindI18n'
import { useSyncStore } from '@/stores/sync'

/** The list being read from Telegram, before the deck has a card to show. */
const { t, tk } = useKindI18n()
const sync = useSyncStore()
</script>

<template>
  <section class="flex flex-1 flex-col items-center justify-center gap-4 text-center">
    <div class="font-mono text-6xl font-bold tabular-nums">{{ sync.state?.fetched ?? 0 }}</div>
    <div>
      <h1 class="text-lg font-semibold">{{ tk('sync.title') }}</h1>
      <p class="mt-1 text-muted">{{ t('sync.found', sync.state?.fetched ?? 0) }}</p>
    </div>
    <div class="skeleton h-1 w-64" />
    <p v-if="sync.state?.flood_wait" class="text-sm text-warn">
      {{ t('sync.floodWait', { s: sync.state.flood_wait }) }}
    </p>
  </section>
</template>
