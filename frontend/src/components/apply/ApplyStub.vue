<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import type { ApplyItem } from '@/api/types'
import PulseChart from '@/components/PulseChart.vue'
import { useKindI18n } from '@/composables/useKindI18n'
import { ageShort, compactNumber } from '@/utils/format'
import { verdictOf } from '@/utils/verdict'

/** The bottom of the deck's card, torn off the apply screen's card when the job starts: what the decision rested on. */
const props = defineProps<{ item: ApplyItem }>()
const { locale } = useI18n()
const { t, tk } = useKindI18n(() => props.item.kind)

const verdict = computed(() => verdictOf(props.item))
const rate = computed(() =>
  new Intl.NumberFormat(locale.value, { maximumFractionDigits: 1 }).format(
    props.item.pulse?.per_week ?? 0,
  ),
)
const showChart = computed(
  () =>
    !!props.item.pulse &&
    (verdict.value?.kind === 'rate' || (verdict.value?.kind === 'since' && !verdict.value.silent)),
)
const plural = (n: number) => (n >= 1000 ? 1000 : n)
</script>

<template>
  <div class="px-[22px] pt-4 pb-5 max-md:px-[18px]">
    <template v-if="verdict">
      <div
        class="font-display text-[46px] leading-none font-semibold tracking-[-0.02em] whitespace-nowrap text-ch-ink max-md:text-[34px]"
      >
        <template v-if="verdict.kind === 'rate'">{{ rate }}</template>
        <template v-else-if="verdict.kind === 'since'">{{ ageShort(verdict.at, locale) }}</template>
        <template v-else>0</template>
      </div>
      <div class="mt-1.5 text-[13px] text-muted">
        {{
          verdict.kind === 'rate'
            ? tk('deck.verdict.rate')
            : verdict.kind === 'never'
              ? tk('deck.verdict.never')
              : verdict.silent
                ? tk('deck.verdict.silent')
                : tk('deck.verdict.since')
        }}
      </div>
    </template>
    <div v-if="showChart && item.pulse" class="mt-4 text-ch">
      <PulseChart :weeks="item.pulse.weeks" :height="40" />
    </div>
    <div class="mt-3.5 flex gap-[18px] text-[12.5px] whitespace-nowrap text-faint max-md:gap-3">
      <span v-if="item.members_count !== null"
        ><b class="mr-1 font-mono text-[14px] font-semibold text-text">{{
          compactNumber(item.members_count, locale)
        }}</b
        >{{ tk('deck.subscribers', plural(item.members_count)) }}</span
      >
      <span
        ><b class="mr-1 font-mono text-[14px] font-semibold text-text">{{
          compactNumber(item.unread_count, locale)
        }}</b
        >{{ t('deck.unreadLong', plural(item.unread_count)) }}</span
      >
    </div>
  </div>
</template>
