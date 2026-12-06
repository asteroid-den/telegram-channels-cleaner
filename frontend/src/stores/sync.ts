import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

import { api, subscribe, unwrap } from '@/api/client'
import type { SyncState } from '@/api/types'

import { useUiStore } from './ui'

/** Reading the list of chats from Telegram: its progress, and asking for a fresh one. */
export const useSyncStore = defineStore('sync', () => {
  const ui = useUiStore()

  const state = ref<SyncState | null>(null)
  const running = computed(() => state.value?.running ?? false)

  let stop: (() => void) | null = null

  /** Its events while the deck is on screen; `onDone`: the list changed, the deck reads it again. */
  function watchEvents(onDone: () => void) {
    if (stop) return
    const update = (s: SyncState) => (state.value = s)
    stop = subscribe('/api/channels/sync/events', {
      snapshot: update,
      progress: update,
      flood_wait: update,
      error: update,
      done: (s: SyncState) => {
        update(s)
        onDone()
      },
    })
  }

  function unwatch() {
    stop?.()
    stop = null
  }

  async function resync() {
    try {
      state.value = await unwrap(api.POST('/api/channels/sync'))
    } catch (err) {
      ui.report(err)
    }
  }

  return { state, running, watchEvents, unwatch, resync }
})
