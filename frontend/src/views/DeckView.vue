<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from 'vue'
import { useRouter } from 'vue-router'

import type { ChatAdmin, Decision } from '@/api/types'
import AppIcon from '@/components/AppIcon.vue'
import DeckProgress from '@/components/DeckProgress.vue'
import DeckSearch from '@/components/DeckSearch.vue'
import DeckEmpty from '@/components/deck/DeckEmpty.vue'
import DeckKeys from '@/components/deck/DeckKeys.vue'
import DeckSyncing from '@/components/deck/DeckSyncing.vue'
import DeckZones from '@/components/deck/DeckZones.vue'
import SuccessorPicker from '@/components/SuccessorPicker.vue'
import SwipeDeck from '@/components/SwipeDeck.vue'
import { useChannelColor } from '@/composables/useChannelColor'
import { useDeckKeys } from '@/composables/useDeckKeys'
import { useHotkeys } from '@/composables/useHotkeys'
import { useKindI18n } from '@/composables/useKindI18n'
import { useNarrow } from '@/composables/useNarrow'
import { useProgressChip } from '@/composables/useProgressChip'
import { useAdminsStore } from '@/stores/admins'
import { useApplyStore } from '@/stores/apply'
import { useConnectionStore } from '@/stores/connection'
import { type DecisionExtra, useDeckStore } from '@/stores/deck'
import { useSyncStore } from '@/stores/sync'
import { useUiStore } from '@/stores/ui'

const { t } = useKindI18n()
const deck = useDeckStore()
const sync = useSyncStore()
const admins = useAdminsStore()
const apply = useApplyStore()
const router = useRouter()
const swiper = useTemplateRef<InstanceType<typeof SwipeDeck>>('swiper')
const narrow = useNarrow()
const connection = useConnectionStore()
const ui = useUiStore()
// What the card on top can be told, and what each action is called there: worked out once, handed to the keys and zones
const { owned, canFreeLink, keys, shortLabel, zoneLabel } = useDeckKeys(() => deck.current)
const zoneLabels = computed(() => ({
  unsubscribe: zoneLabel('unsubscribe'),
  keep: zoneLabel('keep'),
}))
const chip = useProgressChip()

useChannelColor(computed(() => deck.current))

onMounted(async () => {
  sync.watchEvents(() => void deck.load())
  deck.applyRunning = false
  // The apply store hears its events only on the apply screen: ask once whether a job is running (a reload during
  // it, another tab, a phone), or every swipe here would be turned down
  await Promise.all([deck.load(), apply.refresh()])
  if (apply.running) void router.push('/apply')
})
onBeforeUnmount(() => {
  sync.unwatch()
  // The watch below stops with the deck: a card left in flight would otherwise hold the undo until the next swipe
  deck.moving = false
})

// Started from another screen meanwhile: the server turns decisions down until it's done
watch(
  () => deck.applyRunning,
  (running) => running && void router.push('/apply'),
)

// An undo from the summary waits for a card in flight too
watch(
  () => !!swiper.value?.busy,
  (busy) => (deck.moving = busy),
)

const pressed = ref<string | null>(null)

function flash(key: string) {
  pressed.value = key
  setTimeout(() => (pressed.value = pressed.value === key ? null : pressed.value), 140)
}

function act(decision: Decision) {
  // Nobody to tell it to: the card stays where it is until the server is back
  if (!deck.current || connection.offline) return
  flash(decision)
  swiper.value?.fling(decision)
}

async function undo() {
  if (swiper.value?.busy || connection.offline) return
  flash('undo')
  await deck.undo()
}

function review() {
  if (deck.counts.pending > 0) void router.push('/review')
}

// Its admins show on the card, and are ready when the picker opens
watch(
  () => deck.current,
  (channel) => {
    if (channel?.role === 'owner') void admins.load(channel.id)
  },
  { immediate: true },
)

const picking = ref(false)
const { searching } = storeToRefs(ui)
// What the next decision carries: the successor picked for a transfer
let extra: DecisionExtra = {}

function onPick() {
  if (!deck.current) return
  void admins.load(deck.current.id)
  picking.value = true
}
function picked(decision: Decision, with_: DecisionExtra = {}) {
  picking.value = false
  extra = with_
  flash(decision === 'skip' ? 'skip' : 'unsubscribe')
  if (!swiper.value?.fling(decision, true)) extra = {}
}
const pickedAdmin = (admin: ChatAdmin) => picked('transfer', { successor_id: admin.id })
function onDecide(decision: Decision, channelId: number) {
  const carried = extra
  extra = {}
  void deck.decide(decision, carried, channelId)
}

useHotkeys(
  {
    ArrowLeft: () => act('unsubscribe'),
    ArrowRight: () => act('keep'),
    ArrowDown: () => act('skip'),
    m: () => act('mute'),
    a: () => act('archive'),
    l: () => canFreeLink.value && act('free_link'),
    // the chat itself, in the Telegram app
    o: () => deck.current && window.location.assign(deck.current.telegram_url),
    // Find a card by name and put it on top; Ctrl+K is what the browser would use for its own search otherwise
    'mod+k': () => (searching.value = !swiper.value?.busy),
    'mod+z': () => void undo(),
    Backspace: () => void undo(),
    Enter: review,
    // Ctrl+←/→ walk through the deck one card at a time, back into decisions already made.
    'mod+ArrowLeft': () => !swiper.value?.busy && deck.stepBack(),
    'mod+ArrowRight': () => !swiper.value?.busy && deck.stepForward(),
  },
  { repeat: ['mod+ArrowLeft', 'mod+ArrowRight'] },
)

/** A side zone under the pointer leans the card toward it, unless one is in flight. */
function preview(decision: 'keep' | 'unsubscribe' | null) {
  if (swiper.value && (decision === null || !swiper.value.busy)) swiper.value.preview = decision
}

const showSync = computed(() => sync.running && deck.items.length === 0)
const empty = computed(() => deck.loaded && !sync.running && deck.items.length === 0)
</script>

<template>
  <!-- overflow-y-clip: the cursor glow of the side zones runs past the zone, but not past the page -->
  <div class="flex flex-1 flex-col overflow-x-clip overflow-y-clip">
    <div
      v-if="deck.loaded && !showSync"
      class="relative z-20 flex justify-center px-6 pt-4 max-md:px-4 max-md:pt-2.5"
    >
      <div class="w-full max-w-[760px]">
        <DeckProgress>
          <!-- A phone has no Backspace: undo is a small button by the bar, there when needed, never in the way -->
          <template v-if="narrow" #end>
            <button
              class="flex h-[30px] w-[30px] items-center justify-center rounded-lg border border-border-2 text-muted transition-opacity disabled:opacity-35"
              :aria-label="t('actions.undo')"
              :disabled="!deck.history.length || connection.offline"
              @click="undo"
            >
              <AppIcon name="undo" :size="15" />
            </button>
          </template>
        </DeckProgress>
      </div>
    </div>

    <DeckSyncing v-if="showSync" />
    <DeckEmpty v-else-if="empty" @undo="undo" />

    <section
      v-else-if="deck.loaded"
      class="glow relative flex min-h-0 flex-1 flex-col items-center"
    >
      <h1 class="sr-only">{{ t('app.name') }}</h1>
      <p class="sr-only" aria-live="polite">
        <template v-if="deck.current">
          {{ deck.current.title }} ·
          {{ t('deck.position', { pos: deck.position, total: deck.counts.total }) }}
        </template>
      </p>

      <!-- While the server is away nothing can be decided: no swipe, no buttons -->
      <div
        class="relative w-full flex-1 pt-8 transition-opacity max-md:flex max-md:flex-col max-md:justify-center max-md:pt-3"
        :class="connection.offline ? 'pointer-events-none opacity-60' : ''"
      >
        <p
          v-if="deck.rewinding && deck.cursor !== null"
          class="absolute top-2 left-1/2 z-10 -translate-x-1/2 text-[12.5px] whitespace-nowrap text-muted"
        >
          {{ t('deck.rewinding', { n: deck.cursor + 1, total: deck.trail.length }) }}
          <span class="text-faint max-md:hidden">· Ctrl ← / →</span>
        </p>
        <!-- clickable side zones: the same as swiping toward them -->
        <DeckZones :labels="zoneLabels" @act="act" @preview="preview" />

        <!-- On a phone: the width less the margins, and a height that leaves no hollow in the card (the rest is air
             around it); the next card peeks out below -->
        <div
          class="relative mx-auto h-[min(540px,calc(100vh-220px))] min-h-[420px] w-[460px] max-md:h-[min(500px,calc(100dvh-290px))] max-md:min-h-[340px] max-md:w-[calc(100vw-48px)]"
        >
          <SwipeDeck
            ref="swiper"
            :items="deck.items"
            :returning="deck.returning"
            :pick-on-left="owned"
            @decide="onDecide"
            @flinging="chip.fly"
            @pick="onPick"
          />
        </div>
      </div>

      <DeckKeys
        :keys="keys"
        :short-label="shortLabel"
        :pressed="pressed"
        :offline="connection.offline"
        @act="act"
        @search="searching = true"
      />
      <!-- like "back to top" on a long page: back to where the undecided channels start -->
      <Transition
        enter-from-class="opacity-0 translate-y-2"
        leave-to-class="opacity-0 translate-y-2"
        enter-active-class="transition duration-200 ease-out"
        leave-active-class="transition duration-150"
      >
        <button
          v-if="deck.rewinding"
          class="fixed right-6 bottom-6 z-20 flex max-md:right-1/2 max-md:bottom-[112px] max-md:translate-x-1/2 items-center gap-2 rounded-full bg-text px-4 py-2.5 text-[13px] font-semibold text-bg shadow-card"
          @click="deck.toEnd()"
        >
          {{ t('deck.toEnd', { n: deck.counts.undecided }) }}
          <AppIcon name="arrowRight" :size="15" />
        </button>
      </Transition>
    </section>

    <div v-else class="flex flex-1 items-center justify-center">
      <div class="h-8 w-8 animate-spin rounded-full border-2 border-border border-t-text" />
    </div>

    <DeckSearch v-if="searching" @close="searching = false" />
    <SuccessorPicker
      v-if="picking && deck.current"
      :channel="deck.current"
      :admins="admins.byChat[deck.current.id]"
      @transfer="pickedAdmin"
      @leave="picked('unsubscribe')"
      @delete="picked('delete')"
      @later="picked('skip')"
      @cancel="picking = false"
    />
  </div>
</template>

<style scoped>
.glow::before {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: radial-gradient(
    50% 45% at 50% 38%,
    rgb(var(--ch) / var(--glow-strength)),
    transparent 70%
  );
}
</style>
