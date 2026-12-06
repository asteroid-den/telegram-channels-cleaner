<script setup lang="ts">
import AppIcon from '@/components/AppIcon.vue'
import { useKindI18n } from '@/composables/useKindI18n'
import { useDeckStore } from '@/stores/deck'
import { useSyncStore } from '@/stores/sync'

/** Nothing left to decide (or nothing to show with this filter): undo, review or the results from here. */
const emit = defineEmits<{ undo: [] }>()
const { t, tk } = useKindI18n()
const deck = useDeckStore()
const sync = useSyncStore()
</script>

<template>
  <section class="flex flex-1 flex-col items-center justify-center gap-5 text-center">
    <div
      class="flex h-16 w-16 items-center justify-center rounded-2xl bg-success-soft text-success"
    >
      <AppIcon name="check" :size="30" :stroke="2.5" />
    </div>
    <div>
      <h1 class="text-2xl font-bold">{{ t('deck.emptyTitle') }}</h1>
      <p class="mt-1 text-muted">
        {{
          deck.counts.total
            ? tk('deck.emptyText')
            : deck.prefs.archive !== 'all'
              ? t('deck.emptyFilter')
              : tk('deck.emptyNoChannels')
        }}
      </p>
      <p v-if="sync.state?.error" class="mt-3 text-sm text-danger">
        {{ t('sync.error', { msg: sync.state.error }) }}
      </p>
    </div>
    <div class="flex gap-2">
      <button v-if="deck.history.length" class="key" @click="emit('undo')">
        <kbd>⌫</kbd>{{ t('actions.undo') }}
      </button>
      <RouterLink v-if="deck.counts.pending" to="/review" class="key">
        {{ t('deck.applyCta', { n: deck.counts.pending }) }}<kbd>↵</kbd>
      </RouterLink>
      <RouterLink v-else to="/results" class="key">{{ t('account.results') }}</RouterLink>
    </div>
  </section>
</template>
