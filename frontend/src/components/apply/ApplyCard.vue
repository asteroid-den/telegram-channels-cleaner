<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import type { ApplyItem } from '@/api/types'
import AppIcon from '@/components/AppIcon.vue'
import ChannelAvatar from '@/components/ChannelAvatar.vue'
import { useKindI18n } from '@/composables/useKindI18n'
import { useNarrow } from '@/composables/useNarrow'
import { applyLook, SOFT, TEXT } from '@/utils/decisions'
import { compactNumber } from '@/utils/format'

/** What the card's action row says: waiting its turn, under way, held up by Telegram, or over. */
export type Phase = 'waiting' | 'running' | 'flood' | 'done' | 'failed'

const props = defineProps<{
  item: ApplyItem
  phase: Phase
  /** seconds Telegram still wants us to wait (phase "flood") */
  floodLeft?: number | null
  /** why it failed, in words (phase "failed") */
  reason?: string
  /** further down the stack: only its bottom edge shows, in the chat's colour */
  edge?: boolean
}>()

const { locale } = useI18n()
const { t, tk } = useKindI18n(() => props.item.kind)
const narrow = useNarrow()

const look = computed(() => applyLook(props.item.decision))
/** Compact figures ("18,7 тыс.") take the plural form of a round number, as on the deck's card. */
const membersWord = computed(() => {
  const n = props.item.members_count ?? 0
  return tk('deck.subscribers', n >= 1000 ? 1000 : n)
})
const row = computed(() => {
  switch (props.phase) {
    case 'flood':
      return { cls: SOFT.warn, icon: 'clock' as const }
    case 'failed':
      return { cls: SOFT.danger, icon: 'alert' as const }
    case 'waiting':
      return { cls: `bg-surface-3 ${TEXT[look.value.tone]}`, icon: look.value.icon }
    default:
      return { cls: SOFT[look.value.tone], icon: 'check' as const }
  }
})
</script>

<template>
  <div
    class="apply-card relative overflow-hidden rounded-[18px] border border-border-2 bg-surface-2 shadow-card"
  >
    <div class="h-1 bg-gradient-to-r from-ch to-ch2" />
    <div v-if="edge" class="absolute inset-x-0 bottom-0 h-[5px] bg-ch" />
    <span
      class="stamp absolute top-3 right-4 z-[3] inline-flex items-center gap-1.5 rounded-full border-2 bg-bg/75 px-3 py-1.5 text-[13px] font-bold tracking-[0.06em] uppercase"
      :class="[
        phase === 'failed' ? 'border-danger text-danger' : 'border-success text-success',
        phase === 'done' || phase === 'failed' ? 'on' : '',
      ]"
      aria-hidden="true"
    >
      <AppIcon :name="phase === 'failed' ? 'x' : 'check'" :size="14" :stroke="3" />
      {{ t(phase === 'failed' ? 'apply.stamp.failed' : 'apply.stamp.done') }}
    </span>
    <div class="flex items-center gap-3.5 px-[18px] pt-4 pb-3">
      <ChannelAvatar
        :id="item.channel_id"
        :color-index="item.color_index"
        :title="item.title"
        :src="item.has_photo ? `/api/channels/${item.channel_id}/avatar` : null"
        :size="narrow ? 48 : 64"
        :rounded="narrow ? '12px' : '16px'"
      />
      <div class="min-w-0">
        <b
          class="block truncate text-[22px] leading-[1.15] font-bold tracking-[-0.01em] max-md:text-[18px]"
          >{{ item.title }}</b
        >
        <small class="block truncate text-[12.5px] text-faint">
          <template v-if="item.username">@{{ item.username }}</template>
          <template v-if="item.username && item.members_count !== null"> · </template>
          <template v-if="item.members_count !== null"
            >{{ compactNumber(item.members_count, locale) }} {{ membersWord }}</template
          >
        </small>
      </div>
    </div>
    <div
      data-act
      class="mx-[18px] mb-[18px] flex items-center gap-2.5 rounded-xl px-3.5 py-3 text-[15px] font-semibold transition-colors duration-200"
      :class="row.cls"
      aria-live="polite"
    >
      <span
        v-if="phase === 'running'"
        class="h-4 w-4 shrink-0 animate-spin rounded-full border-[2.5px] border-current/30 border-t-current"
      />
      <AppIcon v-else :name="row.icon" :size="15" :stroke="2.5" class="shrink-0" />
      <span class="min-w-0 truncate">
        <template v-if="phase === 'waiting'">{{ t(look.label) }}</template>
        <template v-else-if="phase === 'running'">{{ t(`apply.doing.${item.decision}`) }}</template>
        <template v-else-if="phase === 'flood'">{{ t('apply.floodCard') }}</template>
        <template v-else-if="phase === 'done'">{{ t('apply.doneRow') }}</template>
        <template v-else>{{ t('apply.failedRow', { reason }) }}</template>
      </span>
      <span
        v-if="phase === 'flood' && floodLeft !== null"
        class="ml-auto pl-2 font-mono text-[12.5px] font-medium whitespace-nowrap text-muted"
        >{{ t('apply.secondsShort', { n: floodLeft }) }}</span
      >
      <span
        v-else-if="item.successor_name && phase !== 'failed'"
        class="ml-auto truncate pl-2 font-mono text-[12.5px] font-medium whitespace-nowrap text-muted"
        >→ {{ item.successor_name }}</span
      >
    </div>
  </div>
</template>

<style scoped>
.stamp {
  transform: rotate(-14deg) scale(1.6);
  opacity: 0;
  transition:
    transform 0.22s cubic-bezier(0.2, 1.6, 0.4, 1),
    opacity 0.15s;
}
.stamp.on {
  transform: rotate(-14deg) scale(1);
  opacity: 1;
}
@media (prefers-reduced-motion: reduce) {
  .stamp {
    transition: opacity 0.15s;
    transform: rotate(-14deg);
  }
}
</style>
