<script setup lang="ts">
import { useElementSize, useMediaQuery, useNow } from '@vueuse/core'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'

import { api, unwrap } from '@/api/client'
import type { ApplyItem, ApplyItemStatus, Decision } from '@/api/types'
import AppIcon from '@/components/AppIcon.vue'
import ChannelAvatar from '@/components/ChannelAvatar.vue'
import ApplyCard, { type Phase } from '@/components/apply/ApplyCard.vue'
import ApplyStub from '@/components/apply/ApplyStub.vue'
import { useHotkeys } from '@/composables/useHotkeys'
import { useNarrow } from '@/composables/useNarrow'
import { useTints } from '@/composables/useTints'
import { useApplyStore } from '@/stores/apply'
import { useDeckStore } from '@/stores/deck'
import { applyLook, FILL, LEAVING, TEXT } from '@/utils/decisions'
import { actionErrorKind } from '@/utils/errors'
import { tear } from '@/utils/tear'

const { t } = useI18n()
const apply = useApplyStore()
const deck = useDeckStore()
const router = useRouter()
const now = useNow({ interval: 250 })
const narrow = useNarrow()
const reduce = useMediaQuery('(prefers-reduced-motion: reduce)')
const tint = useTints()

const state = computed(() => apply.state)
const finished = computed(() => ['finished', 'cancelled', 'error'].includes(state.value.status))
/** Counted once its card has left the stack, not while it still sits on top with its stamp. */
const processed = computed(() => state.value.done + state.value.failed - holding.size)
const floodLeft = computed(() =>
  state.value.flood_wait_until
    ? Math.max(0, Math.ceil(state.value.flood_wait_until - now.value.getTime() / 1000))
    : null,
)
const held = computed(() => state.value.held_transfers + state.value.held_deletions)

/** Why an item failed, in words; a too fresh session says how long Telegram wants to wait. */
function reason(item: ApplyItem): string {
  const wait = item.retry_after
  if (item.error_code === 'too_fresh' && wait) {
    const left =
      wait >= 3600
        ? t('time.hoursShort', { n: Math.ceil(wait / 3600) })
        : t('time.minutesShort', { n: Math.ceil(wait / 60) })
    return t('apply.tooFreshIn', { t: left })
  }
  return t(`review.errors.${item.error_code ?? actionErrorKind(item.error)}`)
}

// ---- the stack: what is left, top card in work. One that is done stays on top a moment, stamped, then leaves.

/** Cards drawn: behind the fifth nobody sees a thing. */
const DEPTH = 5
const STAMP_MS = 650
/** between two cards leaving, when the job got ahead of the screen */
const NEXT_MS = 300

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const holding = reactive(new Set<number>())
const shaking = ref<number | null>(null)
let releases = Promise.resolve()

function hold(item: ApplyItem) {
  const id = item.channel_id
  holding.add(id)
  if (item.status === 'failed' && !reduce.value) {
    shaking.value = null
    void nextTick(() => (shaking.value = id))
  }
  const since = performance.now()
  releases = releases.then(async () => {
    await introDone
    await wait(Math.max(0, Math.max(since, introEndedAt) + STAMP_MS - performance.now()))
    holding.delete(id)
    await wait(NEXT_MS)
  })
}

// Only what changes while the screen is open is played out; a snapshot (a reload, another device) is shown as it is
const seen = new Map<number, ApplyItemStatus>()
watch(
  () => state.value.items.map((i) => i.status),
  () => {
    for (const item of state.value.items) {
      const before = seen.get(item.channel_id)
      seen.set(item.channel_id, item.status)
      if (before && before !== item.status && (item.status === 'done' || item.status === 'failed'))
        hold(item)
    }
  },
  { immediate: true },
)

const stack = computed(() =>
  state.value.items.filter(
    (i) => i.status === 'queued' || i.status === 'running' || holding.has(i.channel_id),
  ),
)
const shown = computed(() => stack.value.slice(0, DEPTH))
/** Cards never got to: not the one done a moment ago that is still held on top with its stamp. */
const untouched = computed(() => stack.value.filter((i) => !holding.has(i.channel_id)).length)
/** Stopped (or broken off) with cards still in the stack: they stay, dimmed. */
const stopped = computed(() => finished.value && untouched.value > 0)

function phaseOf(item: ApplyItem, k: number): Phase {
  if (intro.on) return 'waiting'
  if (holding.has(item.channel_id)) return item.status === 'failed' ? 'failed' : 'done'
  if (item.status === 'running' && k === 0) return floodLeft.value !== null ? 'flood' : 'running'
  return 'waiting'
}

/** Straight down, as the deck on a phone: the cards behind show only their bottom edges. */
function poseOf(k: number): string {
  if (intro.on || k === 0) return 'none'
  const d = Math.min(k, 4)
  return `translateY(${d * 10}px) scale(${1 - d * 0.035})`
}

function slotStyle(item: ApplyItem, k: number) {
  const dimmed = stopped.value && !holding.has(item.channel_id)
  return {
    ...tint(item),
    transform: poseOf(k),
    zIndex: 20 - k,
    // behind = darker, not see-through: a translucent card would show the ones behind it through itself
    filter: dimmed
      ? 'saturate(.35) brightness(.6)'
      : k
        ? `brightness(${1 - Math.min(k, 4) * 0.13})`
        : '',
  }
}

/**
 * Set by the card on top, never cleared: the one flying off calls its ref with null after the new top has set itself,
 * which measured nothing and let the list below slide under the stack once no more cards came in behind.
 */
const topCard = ref<HTMLElement | null>(null)
const { height: topHeight } = useElementSize(topCard, undefined, { box: 'border-box' })
const stageEl = ref<HTMLElement | null>(null)

const stageHeight = computed(() => {
  if (intro.on) return introHeight.value
  if (!stack.value.length) return finished.value ? 110 : 0
  return topHeight.value + 10 * Math.min(stack.value.length - 1, 4) + 4
})

function onEnter(el: Element, done: () => void) {
  ;(el as HTMLElement).animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 }).onfinish = done
}

/** A done card goes the way its swipe went (leaving: left, the rest: up); a failed one to the "failed" pile. */
function onLeave(el: Element, done: () => void) {
  const node = el as HTMLElement
  const item = state.value.items.find((i) => i.channel_id === Number(node.dataset.id))
  const from = node.style.transform || 'none'
  // over the card that is now on top, whichever way it goes
  node.style.zIndex = '30'
  let to: string
  if (reduce.value) to = from
  else if (item?.status === 'failed')
    to = narrow.value
      ? 'translate(0, 160px) scale(.3)'
      : 'translate(330px, -10px) rotate(8deg) scale(.22)'
  else if (item && LEAVING.has(item.decision)) to = 'translate(-135%, 30px) rotate(-16deg)'
  else to = 'translate(0, -120%) scale(.88)'
  node.animate(
    [
      { transform: from, opacity: 1 },
      { transform: to, opacity: 0 },
    ],
    {
      duration: reduce.value ? 200 : 500,
      easing: 'cubic-bezier(.45,0,.75,.4)',
      fill: 'forwards',
    },
  ).onfinish = done
}

// ---- the intro: a job started here opens with the pack as the deck showed it, its bottoms torn off at once

const intro = reactive({ on: false, perf: false, torn: new Set<number>() })
if (apply.introPending) {
  apply.introPending = false
  // decided before the first paint, so the cards start squared up rather than spread
  intro.on = !reduce.value && stack.value.length > 0
}
const introItems = ref(intro.on ? shown.value.slice() : [])
const stubs: HTMLElement[] = []
const introHeight = ref(0)
/** the room for the stubs is there from the start: nothing slides out from under them */
const instant = ref(intro.on)
let introDone = Promise.resolve()
let introEndedAt = 0

async function runIntro() {
  await nextTick()
  const stage = stageEl.value
  if (!stage) return
  const cards = [...stage.querySelectorAll<HTMLElement>('[data-slot]')]
  const tops = cards.map((c) => c.offsetHeight - 1)
  // one height for the pad: a stub with a chart would peek out under one without
  const tall = Math.max(...stubs.map((el) => el.offsetHeight))
  stubs.forEach((el, i) => {
    el.style.height = `${tall}px`
    el.style.transform = `translateY(${tops[i] ?? 0}px)`
  })
  introHeight.value = (tops[0] ?? 0) + tall + 24
  await nextTick()
  requestAnimationFrame(() => (instant.value = false))
  await wait(220)
  intro.perf = true
  await wait(200)
  await tear(
    stubs.map((el, i) => ({ el, top: tops[i] ?? 0 })),
    stage.offsetWidth,
    (i) => intro.torn.add(i),
  )
  intro.on = false
  intro.perf = false
  intro.torn.clear()
  await wait(350)
  introEndedAt = performance.now()
}

onMounted(() => {
  apply.connect()
  if (intro.on) introDone = runIntro()
})

// Once the job is over: Enter goes on, Esc back to the channels.
useHotkeys({
  Enter: () => finished.value && void router.push(next.value),
  Escape: () => finished.value && void router.push('/'),
})
onBeforeUnmount(() => {
  apply.disconnect()
  deck.clear() // the deck must be reloaded after channels were left
})

// ---- header and progress

const title = computed(() =>
  state.value.status === 'finished'
    ? t('apply.finished')
    : finished.value
      ? t('apply.cancelled')
      : t('apply.title'),
)

/** A rough wait: Telegram's pause between actions (1.5–3 s) plus the action itself. */
const SECONDS_PER_ITEM = 2.6

const subtitle = computed(() => {
  const s = state.value
  if (finished.value) {
    const left = untouched.value
    return [
      t('apply.summary', { done: s.done, total: s.total }),
      s.failed ? t('apply.summaryFailed', { n: s.failed }) : '',
      left ? t('apply.summaryLeft', { n: left }) : '',
    ]
      .filter(Boolean)
      .join(' · ')
  }
  if (floodLeft.value !== null) return t('apply.floodTitle')
  const seconds = Math.max(1, Math.round((s.total - processed.value) * SECONDS_PER_ITEM))
  return t('apply.eta', {
    t:
      seconds < 90
        ? t('apply.secondsShort', { n: seconds })
        : t('time.minutesShort', { n: Math.ceil(seconds / 60) }),
  })
})

function segment(item: ApplyItem): string {
  if (holding.has(item.channel_id)) return 'animate-pulse bg-text'
  switch (item.status) {
    case 'done':
      return FILL[applyLook(item.decision).tone]
    case 'failed':
      return 'ring-[1.5px] ring-danger ring-inset'
    case 'running':
      return finished.value ? 'bg-surface-3' : 'animate-pulse bg-text'
    default:
      return finished.value ? 'bg-surface-3 ring-1 ring-border-2 ring-inset' : 'bg-surface-3'
  }
}
const segGap = computed(() => (state.value.total > 150 ? 0 : state.value.total > 40 ? 1 : 2))

// ---- under the stack: the failed pile, the last few done, then the summary

const failedItems = computed(() =>
  state.value.items.filter((i) => i.status === 'failed' && !holding.has(i.channel_id)),
)
const recent = computed(() =>
  state.value.items
    .filter((i) => (i.status === 'done' || i.status === 'failed') && !holding.has(i.channel_id))
    .slice(narrow.value ? -2 : -3)
    .reverse(),
)

/** What got done, by action; "keep" and "later" here both only put a mute or archive back. */
const groups = computed(() => {
  const by = new Map<Decision, ApplyItem[]>()
  for (const item of state.value.items) {
    if (item.status !== 'done') continue
    const key = item.decision === 'skip' ? 'keep' : item.decision
    by.set(key, [...(by.get(key) ?? []), item])
  }
  return [...by].map(([decision, items]) => ({ decision, items, look: applyLook(decision) }))
})

const next = computed(() => (stopped.value ? '/review' : '/results'))

const retrying = ref(false)
async function retryFailed() {
  retrying.value = true
  try {
    await unwrap(api.POST('/api/decisions/retry-failed'))
    await router.push('/review')
  } finally {
    retrying.value = false
  }
}

const avatarUrl = (item: ApplyItem) =>
  item.has_photo ? `/api/channels/${item.channel_id}/avatar` : null
</script>

<template>
  <section class="flex flex-1 flex-col items-center px-4 pt-6 pb-12">
    <div class="w-full max-w-3xl">
      <div class="flex items-end justify-between gap-4">
        <div class="min-w-0">
          <h1 class="font-display text-3xl font-semibold tracking-tight max-md:text-[26px]">
            {{ title }}
          </h1>
          <p class="mt-1 min-h-5 text-[13.5px] text-muted" aria-live="polite">{{ subtitle }}</p>
        </div>
        <div class="font-mono text-3xl font-bold whitespace-nowrap tabular-nums max-md:text-2xl">
          <b :key="processed" class="inline-block" :class="processed ? 'bump' : ''">{{
            processed
          }}</b><span class="font-medium text-faint">/{{ state.total }}</span>
        </div>
      </div>

      <div class="mt-3.5 flex h-1.5 w-full" :style="{ gap: `${segGap}px` }">
        <i
          v-for="item in state.items"
          :key="item.channel_id"
          class="min-w-0 flex-1 rounded-[3px] transition-colors duration-300"
          :class="segment(item)"
        />
      </div>

      <p
        v-if="state.status === 'error'"
        class="mt-4 rounded-xl bg-danger-soft px-4 py-2.5 text-sm text-danger"
      >
        {{ t('apply.error') }}
      </p>
    </div>

    <!-- the stack -->
    <div
      ref="stageEl"
      class="stage relative mt-8 w-[400px] max-md:w-full max-md:max-w-[360px]"
      :class="instant ? 'instant' : ''"
      :style="{ height: `${stageHeight}px` }"
    >
      <div v-if="intro.on">
        <div
          v-for="(item, k) in introItems"
          :key="item.channel_id"
          :ref="(el) => el && (stubs[k] = el as HTMLElement)"
          class="stub tinted absolute top-0 left-0 w-full"
          :class="intro.perf ? 'perf' : ''"
          :style="{ ...tint(item), zIndex: 20 - k }"
          aria-hidden="true"
        >
          <span class="perf-line" />
          <ApplyStub :item="item" />
        </div>
      </div>
      <TransitionGroup tag="div" :css="false" @enter="onEnter" @leave="onLeave">
        <div
          v-for="(item, k) in shown"
          :key="item.channel_id"
          :ref="(el) => k === 0 && el && (topCard = el as HTMLElement)"
          data-slot
          :data-id="item.channel_id"
          class="slot tinted absolute top-0 left-0 w-full origin-bottom"
          :class="{
            cut: intro.on,
            square: intro.on && !intro.torn.has(k),
            notched: intro.perf && !intro.torn.has(k),
            shake: shaking === item.channel_id,
          }"
          :style="slotStyle(item, k)"
        >
          <ApplyCard
            :item="item"
            :phase="phaseOf(item, k)"
            :flood-left="floodLeft"
            :reason="item.status === 'failed' ? reason(item) : ''"
            :edge="k > 0 && !intro.on"
            :class="k > 0 ? 'behind' : ''"
          />
        </div>
      </TransitionGroup>

      <Transition
        enter-from-class="opacity-0 scale-95"
        enter-active-class="transition duration-400 delay-200"
      >
        <div
          v-if="finished && !stack.length"
          class="absolute inset-x-0 top-5 flex h-[70px] items-center justify-center rounded-[18px] border-[1.5px] border-dashed border-border-2 text-[13px] text-faint"
        >
          {{ t('apply.cleared') }}
        </div>
      </Transition>

      <!-- the failed pile: beside the stack on a computer, under it on a phone -->
      <Transition
        enter-from-class="opacity-0 translate-y-1.5"
        enter-active-class="transition duration-300"
      >
        <div
          v-if="!finished && failedItems.length && !narrow"
          class="absolute top-6 left-[calc(100%+28px)] w-[168px]"
        >
          <div class="pile">
            <div class="relative h-[34px] w-[34px] shrink-0">
              <ChannelAvatar
                v-for="(item, i) in failedItems.slice(-2)"
                :id="item.channel_id"
                :key="item.channel_id"
                :color-index="item.color_index"
                :title="item.title"
                :src="avatarUrl(item)"
                :size="34"
                rounded="10px"
                class="!absolute inset-0"
                :class="i ? '-translate-x-1 translate-y-0.5 -rotate-5' : 'rotate-6'"
              />
            </div>
            <div class="min-w-0">
              <b class="block text-[13px] text-danger">{{
                t('apply.pile', { n: failedItems.length })
              }}</b>
              <small class="block truncate text-faint">{{ failedItems.at(-1)?.title }}</small>
            </div>
          </div>
        </div>
      </Transition>
    </div>

    <div v-if="!finished && failedItems.length && narrow" class="pile mt-3.5">
      <b class="text-[13px] text-danger">{{ t('apply.pile', { n: failedItems.length }) }}</b>
      <small class="min-w-0 truncate text-faint">{{ failedItems.at(-1)?.title }}</small>
    </div>

    <!-- just now -->
    <div v-if="!finished" class="mt-6 w-full max-w-[460px]">
      <div class="mb-1.5 text-[11px] tracking-[0.08em] text-faint uppercase">
        {{ t('apply.recent') }}
      </div>
      <TransitionGroup
        tag="div"
        enter-from-class="opacity-0 -translate-y-2"
        enter-active-class="transition duration-300 ease-out"
      >
        <div
          v-for="item in recent"
          :key="item.channel_id"
          class="flex items-center gap-2.5 border-t border-dashed border-border py-[7px]"
        >
          <ChannelAvatar
            :id="item.channel_id"
            :color-index="item.color_index"
            :title="item.title"
            :src="avatarUrl(item)"
            :size="24"
            rounded="7px"
          />
          <span class="min-w-0 flex-1 truncate text-[13.5px]">{{ item.title }}</span>
          <span
            class="inline-flex min-w-0 items-center gap-1.5 text-[12.5px] font-semibold"
            :class="item.status === 'failed' ? 'text-danger' : TEXT[applyLook(item.decision).tone]"
          >
            <AppIcon :name="item.status === 'failed' ? 'x' : 'check'" :size="11" :stroke="3" />
            <span class="truncate">{{
              item.status === 'failed'
                ? reason(item)
                : t(`apply.did.${item.decision}`) +
                  (item.successor_name ? ` → ${item.successor_name}` : '')
            }}</span>
          </span>
        </div>
      </TransitionGroup>
    </div>

    <!-- the summary -->
    <div
      v-if="finished && (groups.length || failedItems.length || stopped)"
      class="mt-5 w-full max-w-[460px] overflow-hidden rounded-[14px] border border-border-2 bg-surface"
    >
      <div
        v-for="(group, i) in groups"
        :key="group.decision"
        class="summary-row flex items-center gap-3 border-t border-border px-4 py-3 first:border-t-0"
        :style="{ animationDelay: `${150 + i * 80}ms` }"
      >
        <span
          class="flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] text-white"
          :class="FILL[group.look.tone]"
          ><AppIcon :name="group.look.icon" :size="13" :stroke="3"
        /></span>
        <span class="min-w-0 flex-1 text-[14.5px] font-medium">{{
          t(`apply.groups.${group.decision}`)
        }}</span>
        <span class="flex items-center max-md:hidden">
          <ChannelAvatar
            v-for="item in group.items.slice(0, 5)"
            :id="item.channel_id"
            :key="item.channel_id"
            :color-index="item.color_index"
            :title="item.title"
            :src="avatarUrl(item)"
            :size="26"
            rounded="8px"
            class="-ml-2 ring-2 ring-surface first:ml-0"
          />
          <span
            v-if="group.items.length > 5"
            class="ml-1.5 font-mono text-[12px] font-semibold text-faint"
            >+{{ group.items.length - 5 }}</span
          >
        </span>
        <b class="w-9 text-right font-mono text-[18px]">{{ group.items.length }}</b>
      </div>
      <div
        v-for="(item, i) in failedItems"
        :key="item.channel_id"
        class="summary-row flex items-center gap-3 border-t border-border bg-danger-soft px-4 py-3 first:border-t-0"
        :style="{ animationDelay: `${150 + (groups.length + i) * 80}ms` }"
        :title="item.error ?? ''"
      >
        <span
          class="flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-danger-strong text-white"
          ><AppIcon name="x" :size="13" :stroke="3"
        /></span>
        <span class="min-w-0 flex-1 text-[14.5px] font-medium">
          {{ item.title
          }}<template v-if="item.successor_name"> → {{ item.successor_name }}</template>
          <small class="block truncate text-[12px] font-normal text-danger">{{
            reason(item)
          }}</small>
        </span>
      </div>
      <div
        v-if="failedItems.length"
        class="summary-row flex justify-end border-t border-border px-4 py-2.5"
        :style="{ animationDelay: `${150 + (groups.length + failedItems.length) * 80}ms` }"
      >
        <button class="key !py-1.5 text-[12.5px]" :disabled="retrying" @click="retryFailed">
          <AppIcon name="refresh" :size="14" />{{ t('results.retryFailed') }}
        </button>
      </div>
      <div
        v-if="stopped"
        class="summary-row flex items-center gap-3 border-t border-border px-4 py-3 first:border-t-0"
      >
        <span
          class="flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-surface-3 text-muted"
          ><AppIcon name="clock" :size="13" :stroke="2.5"
        /></span>
        <span class="min-w-0 flex-1 text-[14.5px] font-medium">
          {{ t('apply.left', { n: untouched }) }}
          <small class="block text-[12px] font-normal text-faint">{{ t('apply.leftHint') }}</small>
        </span>
      </div>
    </div>

    <div
      v-if="finished && held"
      class="mt-5 w-full max-w-[460px] rounded-xl bg-warn-soft px-4 py-3 text-sm text-warn"
    >
      <p v-if="state.held_transfers">{{ t('apply.heldTransfers', { n: state.held_transfers }) }}</p>
      <p v-if="state.held_deletions">{{ t('apply.heldDeletions', { n: state.held_deletions }) }}</p>
      <RouterLink to="/review" class="mt-1 inline-block font-medium underline">
        {{ t('apply.backToReview') }}
      </RouterLink>
    </div>

    <div class="mt-6 flex gap-2.5 max-md:w-full max-md:max-w-[460px] max-md:flex-col">
      <button
        v-if="apply.running"
        class="key justify-center max-md:py-3"
        :disabled="apply.cancelling"
        @click="apply.cancel()"
      >
        {{ apply.cancelling ? t('apply.cancelling') : t('apply.cancel') }}
      </button>
      <template v-else-if="finished">
        <RouterLink to="/" class="key justify-center max-md:py-3">
          <AppIcon name="arrowLeft" :size="16" />{{ t('results.backToDeck') }}<kbd>Esc</kbd>
        </RouterLink>
        <RouterLink
          :to="next"
          class="flex items-center justify-center gap-2 rounded-[10px] bg-text px-4 py-2.5 text-[13px] font-semibold text-bg max-md:py-3"
        >
          {{ stopped ? t('apply.backToReview') : t('apply.seeResults')
          }}<AppIcon name="arrowRight" :size="16" />
          <kbd class="font-mono text-[11px] font-medium opacity-70">↵</kbd>
        </RouterLink>
      </template>
    </div>
  </section>
</template>

<style scoped>
@property --nr {
  syntax: '<length>';
  inherits: false;
  initial-value: 0px;
}

.stage {
  transition: height 0.5s cubic-bezier(0.3, 0.7, 0.3, 1);
}
.stage.instant {
  transition: none;
}

.slot {
  transition:
    transform 0.45s cubic-bezier(0.3, 0.7, 0.3, 1),
    filter 0.4s,
    --nr 0.18s;
}
.slot :deep(.behind [data-act]) {
  visibility: hidden;
}
.shake {
  animation: shake 0.45s;
}
@keyframes shake {
  20% {
    translate: -9px 0;
  }
  40% {
    translate: 8px 0;
  }
  60% {
    translate: -6px 0;
  }
  80% {
    translate: 4px 0;
  }
}

/*
 * The tear. Notches are cut, not painted: half of each in the card, half in its stub, and what lies under shows
 * through. The card keeps its mask until the stubs are gone, so its notches close rather than vanish.
 */
.slot.cut {
  mask:
    radial-gradient(circle at 0 100%, #0000 var(--nr), #000 calc(var(--nr) + 0.5px)) 0 0 / 51% 100%
      no-repeat,
    radial-gradient(circle at 100% 100%, #0000 var(--nr), #000 calc(var(--nr) + 0.5px)) 100% 0 / 51%
      100% no-repeat;
}
.slot.cut :deep(.apply-card) {
  transition: border-radius 0.25s;
}
.slot.square :deep(.apply-card) {
  border-bottom-left-radius: 0;
  border-bottom-right-radius: 0;
  border-bottom-color: transparent;
  /* its shadow would fall on its own stub as a dark band along the seam */
  box-shadow: none;
}
.slot.notched {
  --nr: 12px;
}
.stub {
  transform-origin: 0 0;
  background: var(--surface-2);
  border: 1px solid var(--border-2);
  border-top: 0;
  border-radius: 0 0 18px 18px;
  box-shadow: var(--shadow);
  mask:
    radial-gradient(circle at 0 0, #0000 var(--nr), #000 calc(var(--nr) + 0.5px)) 0 0 / 51% 100%
      no-repeat,
    radial-gradient(circle at 100% 0, #0000 var(--nr), #000 calc(var(--nr) + 0.5px)) 100% 0 / 51%
      100% no-repeat;
  transition: --nr 0.18s;
}
.stub.perf {
  --nr: 12px;
}
.perf-line {
  position: absolute;
  top: 0;
  right: 14px;
  left: 14px;
  border-top: 2px dashed color-mix(in srgb, var(--text) 22%, transparent);
  opacity: 0;
  transition: opacity 0.18s;
}
.stub.perf .perf-line {
  opacity: 1;
}

.pile {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border: 1px dashed color-mix(in srgb, var(--danger) 45%, transparent);
  border-radius: 14px;
  font-size: 12.5px;
}

.bump {
  animation: bump 0.35s;
}
@keyframes bump {
  40% {
    transform: translateY(-4px) scale(1.12);
    color: var(--success);
  }
}

.summary-row {
  animation: rise 0.4s both;
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .shake,
  .bump,
  .summary-row {
    animation: none;
  }
}
</style>
