import { computed, ref, type Ref } from 'vue'

import type { Channel } from '@/api/types'

import type { HistoryEntry } from './types'

/**
 * Walking back through decisions already made (the progress bar's loupe, Ctrl+←/→, a card found by search): the
 * trail's card at the cursor goes on top, and the deck shows the rest of the trail after it, then the undecided.
 */
export function useRewind(
  trail: Ref<Channel[]>,
  queue: Ref<Channel[]>,
  returning: Ref<HistoryEntry | null>,
) {
  /** Which decision of the trail is on top of the deck; null = at the end. */
  const cursor = ref<number | null>(null)
  /** What the deck shows: the rest of the trail from the cursor on, then the undecided. */
  const items = computed(() =>
    cursor.value === null ? queue.value : [...trail.value.slice(cursor.value), ...queue.value],
  )
  const rewinding = computed(() => cursor.value !== null)

  /** On to the next decided card, or back to the undecided after the last one. */
  function advance() {
    if (cursor.value === null) return
    cursor.value = cursor.value + 1 < trail.value.length ? cursor.value + 1 : null
  }

  /** One card back (Ctrl+←): the previous decision comes back on top. */
  function stepBack() {
    const target = (cursor.value ?? trail.value.length) - 1
    const channel = trail.value[target]
    if (!channel) return
    cursor.value = target
    returning.value = { channel, decision: channel.decision ?? 'keep' }
  }

  /** One card forward (Ctrl+→), back to the undecided after the last one. */
  function stepForward() {
    returning.value = null
    advance()
  }

  function jumpTo(index: number) {
    returning.value = null
    cursor.value = index >= 0 && index < trail.value.length ? index : null
  }

  function toEnd() {
    returning.value = null
    cursor.value = null
  }

  /** A card found by search goes on top: a decided one is rewound to, an undecided one jumps the queue. */
  function bringToTop(channelId: number) {
    const decided = trail.value.findIndex((c) => c.id === channelId)
    if (decided >= 0) return jumpTo(decided)
    const index = queue.value.findIndex((c) => c.id === channelId)
    if (index < 0) return
    toEnd()
    const [channel] = queue.value.splice(index, 1)
    queue.value.unshift(channel!)
  }

  return { cursor, items, rewinding, advance, stepBack, stepForward, jumpTo, toEnd, bringToTop }
}
