import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

import { api, subscribe, unwrap } from '@/api/client'
import type { ApplyItem, ApplyState } from '@/api/types'

const IDLE: ApplyState = {
  job_id: null,
  status: 'idle',
  total: 0,
  done: 0,
  failed: 0,
  current: null,
  flood_wait_until: null,
  items: [],
  held_transfers: 0,
  held_deletions: 0,
}

export const useApplyStore = defineStore('apply', () => {
  const state = ref<ApplyState>({ ...IDLE })
  const cancelling = ref(false)
  /** The job was just started here: the apply screen opens with the pack being torn (not on a reload or another device). */
  const introPending = ref(false)
  let stop: (() => void) | null = null

  const running = computed(() => state.value.status === 'running')
  const progress = computed(() =>
    state.value.total ? (state.value.done + state.value.failed) / state.value.total : 0,
  )

  function item(channelId: number): ApplyItem | undefined {
    return state.value.items.find((i) => i.channel_id === channelId)
  }

  function connect() {
    if (stop) return
    stop = subscribe('/api/apply/events', {
      snapshot: (s: ApplyState) => (state.value = s),
      started: (s: ApplyState) => (state.value = s),
      item_started: (e: { channel_id: number }) => {
        state.value.current = e.channel_id
        const it = item(e.channel_id)
        if (it) it.status = 'running'
      },
      item_done: (e: { channel_id: number; done: number; failed: number }) => {
        const it = item(e.channel_id)
        if (it) it.status = 'done'
        state.value.done = e.done
        state.value.failed = e.failed
      },
      item_failed: (
        e: Pick<ApplyItem, 'channel_id' | 'error' | 'error_code' | 'retry_after'> & {
          done: number
          failed: number
        },
      ) => {
        const it = item(e.channel_id)
        if (it) {
          it.status = 'failed'
          it.error = e.error
          it.error_code = e.error_code
          it.retry_after = e.retry_after
        }
        state.value.done = e.done
        state.value.failed = e.failed
      },
      flood_wait: (e: { until: number }) => (state.value.flood_wait_until = e.until),
      flood_wait_over: () => (state.value.flood_wait_until = null),
      finished: (s: ApplyState) => {
        state.value = s
        cancelling.value = false
      },
    })
  }

  /** The state once, without the event stream (which only the apply screen keeps open). */
  async function refresh() {
    try {
      state.value = await unwrap(api.GET('/api/apply/state'))
    } catch {
      /* the deck's own requests say what's wrong */
    }
  }

  function disconnect() {
    stop?.()
    stop = null
  }

  /**
   * `password`: the 2FA password for the transfers, sent once and kept nowhere here; without it they wait.
   * `confirmDeletions`: without it the deletions wait.
   */
  async function start(opts: { password?: string; confirmDeletions?: boolean } = {}) {
    cancelling.value = false
    state.value = await unwrap(
      api.POST('/api/apply', {
        body: {
          password: opts.password || null,
          confirm_deletions: opts.confirmDeletions ?? false,
        },
      }),
    )
    introPending.value = state.value.status === 'running'
  }

  async function cancel() {
    cancelling.value = true
    await unwrap(api.POST('/api/apply/cancel'))
  }

  return {
    state,
    cancelling,
    introPending,
    running,
    progress,
    connect,
    refresh,
    disconnect,
    start,
    cancel,
  }
})
