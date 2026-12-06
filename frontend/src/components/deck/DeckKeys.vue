<script setup lang="ts">
import type { Decision } from '@/api/types'
import AppIcon, { type IconName } from '@/components/AppIcon.vue'
import type { DeckKey } from '@/composables/useDeckKeys'
import { useKindI18n } from '@/composables/useKindI18n'
import { useNarrow } from '@/composables/useNarrow'
import { DECISIONS } from '@/utils/decisions'

/**
 * The deck's actions under the card: keycaps with their shortcuts on a computer, round buttons under the thumb on a
 * phone (an icon each, a short label under it). `keys` and `shortLabel` come from useDeckKeys for the card on top;
 * `pressed`: the one whose key was just hit, shown pushed in.
 */
defineProps<{
  keys: DeckKey[]
  shortLabel: Partial<Record<Decision, string>>
  pressed: string | null
  offline: boolean
}>()
const emit = defineEmits<{ act: [decision: Decision]; search: [] }>()

const { t } = useKindI18n()
const narrow = useNarrow()
const modKey = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'

const roundIcon = (decision: Decision): IconName =>
  // "later" points where the card goes, as the key does
  decision === 'skip' ? 'arrowDown' : DECISIONS[decision].icon
</script>

<template>
  <div
    v-if="narrow"
    class="relative z-10 flex w-full justify-center px-2 pt-4 pb-[calc(14px+env(safe-area-inset-bottom))] transition-opacity"
    :class="[offline ? 'pointer-events-none opacity-35' : '', keys.length > 5 ? 'six' : 'gap-2.5']"
  >
    <button
      v-for="k in keys"
      :key="k.id"
      class="round"
      :class="[k.cls, pressed === k.id ? 'pressed' : '']"
      @click="emit('act', k.id)"
    >
      <span class="disc"><AppIcon :name="roundIcon(k.id)" :size="20" :stroke="2" /></span>
      <span class="text-xs text-muted">{{ t(shortLabel[k.id]!) }}</span>
    </button>
  </div>
  <div
    v-else
    class="relative z-10 flex flex-wrap justify-center gap-2 pt-4 pb-7 transition-opacity"
    :class="offline ? 'pointer-events-none opacity-35' : ''"
  >
    <button
      v-for="k in keys"
      :key="k.id"
      class="key"
      :class="[k.cls, pressed === k.id ? 'pressed' : '']"
      :aria-keyshortcuts="k.shortcut"
      @click="emit('act', k.id)"
    >
      <kbd v-if="!k.kbdAfter">{{ k.kbd }}</kbd>{{ t(k.label)
      }}<kbd v-if="k.kbdAfter">{{ k.kbd }}</kbd>
    </button>
    <button class="key ml-3 text-muted" aria-keyshortcuts="Control+K" @click="emit('search')">
      <kbd>{{ modKey }} K</kbd>{{ t('search.key') }}
    </button>
  </div>
</template>

<style scoped>
.round {
  display: flex;
  width: 52px;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
/* Six of them (a chat you own) share the width: each label gets its whole column, the discs shrink to fit */
.six {
  gap: 4px;
}
.six .round {
  width: auto;
  max-width: 68px;
  min-width: 0;
  flex: 1 1 0;
}
.six .round > span:last-child {
  font-size: 11px;
}
.round .disc {
  display: flex;
  width: min(52px, 100%);
  aspect-ratio: 1;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
  border: 1px solid var(--border-2);
  background: var(--surface);
  color: var(--muted);
  transition: transform 0.12s;
}
.round.text-danger .disc {
  color: var(--danger);
  border-color: color-mix(in srgb, var(--danger) 35%, transparent);
}
.round.text-success .disc {
  color: var(--success);
  border-color: color-mix(in srgb, var(--success) 35%, transparent);
}
.round:active .disc,
.round.pressed .disc {
  transform: scale(0.9);
}
</style>
