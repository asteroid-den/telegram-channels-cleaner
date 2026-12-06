import { watch, type Ref } from 'vue'

import { api, ApiError, unwrap } from '@/api/client'
import type { Channel } from '@/api/types'

const AHEAD = 8

/** Card info still to fetch: a refusal (full_error) is an answer too; rows cached before the pulse need it. */
function needsInfo(channel: Channel) {
  return !(channel.full_loaded && (channel.pulse || channel.full_error))
}

/**
 * The info of the next cards (full info, pulse), fetched before they come up. `lists`: where a card may sit; its
 * fetched copy replaces it there, keeping the decision the deck knows about.
 */
export function usePrefetch(items: Ref<Channel[]>, lists: () => Channel[][]) {
  const inflight = new Set<number>()

  // A flood wait pauses the whole prefetch: the next cards would only get the same answer, and Telegram lengthens
  // the wait for asking anyway. The cards show without their extras meanwhile.
  let pausedUntil = 0
  let resumeTimer: ReturnType<typeof setTimeout> | null = null
  let running = false
  let again = false

  /** Fetches one card's info; false when Telegram asked to wait, which holds for every card. */
  async function fetchOne(channel: Channel): Promise<boolean> {
    if (!needsInfo(channel) || inflight.has(channel.id)) return true
    inflight.add(channel.id)
    try {
      const full = await unwrap(
        api.GET('/api/channels/{channel_id}/full', {
          params: { path: { channel_id: channel.id } },
        }),
      )
      // Keep the decision the deck knows about: the server copy may be older.
      for (const list of lists()) {
        const idx = list.findIndex((c) => c.id === channel.id)
        if (idx >= 0) list[idx] = { ...full, decision: list[idx]!.decision }
      }
    } catch (err) {
      if (err instanceof ApiError && err.type === 'flood_wait') {
        pauseUntil(Date.now() + (err.retryAfter ?? 10) * 1000)
        return false
      }
      // Anything else (no connection…): asked again when the deck moves
    } finally {
      inflight.delete(channel.id)
    }
    return true
  }

  function pauseUntil(until: number) {
    pausedUntil = Math.max(pausedUntil, until)
    if (resumeTimer) clearTimeout(resumeTimer)
    resumeTimer = setTimeout(() => {
      resumeTimer = null
      void ahead()
    }, pausedUntil - Date.now())
  }

  async function ahead() {
    if (Date.now() < pausedUntil) return
    if (running) {
      again = true // the deck moved meanwhile: one more round once this one is done
      return
    }
    running = true
    try {
      do {
        again = false
        for (const channel of items.value.slice(0, AHEAD)) {
          // sequential: the backend serialises GetFullChannel anyway
          if (!(await fetchOne(channel))) return
        }
      } while (again)
    } finally {
      running = false
    }
  }

  watch(
    () => items.value.slice(0, AHEAD).map((c) => c.id),
    () => void ahead(),
  )

  /** Another account took over: its wait isn't this one's. */
  function forget() {
    pausedUntil = 0
    if (resumeTimer) clearTimeout(resumeTimer)
    resumeTimer = null
  }

  return { forget }
}
