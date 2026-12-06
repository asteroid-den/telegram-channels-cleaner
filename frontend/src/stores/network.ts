import { defineStore } from 'pinia'
import { ref } from 'vue'

import { type Answer, api, ApiError, subscribe, unwrap } from '@/api/client'
import type { NetworkState } from '@/api/types'

/** The app is open on the computer it runs on: only there can phones be paired (the API says computer_only). */
export const onComputer = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)

/**
 * In a browser from the network (a phone), the app opens only once that browser is paired. Not answering is no
 * answer: a paired phone that lost the computer for a moment (a network hiccup, the app restarting) asks again a few
 * times before it settles for the pairing screen, which would only confuse it.
 */
export async function paired(tries = 5): Promise<boolean> {
  if (onComputer) return true
  for (let attempt = 1; ; attempt += 1) {
    try {
      return (await unwrap(api.GET('/api/pairing'))).status === 'paired'
    } catch (err) {
      // The server answered (401 and the like): that is the answer
      if (err instanceof ApiError || attempt >= tries) return false
      await new Promise((resolve) => setTimeout(resolve, 1500))
    }
  }
}

/** Phone access as the computer manages it: the network toggle, the pairing QR and the paired devices. */
export const useNetworkStore = defineStore('network', () => {
  const state = ref<NetworkState | null>(null)
  let unsubscribe: (() => void) | null = null

  const set = (next: NetworkState) => (state.value = next)
  const call = async (request: Promise<Answer<NetworkState>>) => set(await unwrap(request))

  /** Live while the dialog is open: a phone's request to pair comes in through it. */
  function connect() {
    if (unsubscribe) return
    unsubscribe = subscribe('/api/network/events', {
      snapshot: (data: NetworkState) => set(data),
      state: (data: NetworkState) => set(data),
    })
  }

  function disconnect() {
    unsubscribe?.()
    unsubscribe = null
  }

  return {
    state,
    connect,
    disconnect,
    load: () => call(api.GET('/api/network')),
    setEnabled: (enabled: boolean) => call(api.PUT('/api/network', { body: { enabled } })),
    newPairing: () => call(api.POST('/api/network/pairing')),
    cancelPairing: () => call(api.DELETE('/api/network/pairing')),
    approve: (code: string) => call(api.POST('/api/network/pairing/approve', { body: { code } })),
    reject: () => call(api.POST('/api/network/pairing/reject')),
    rename: (id: number, name: string) =>
      call(
        api.PATCH('/api/network/devices/{device_id}', {
          params: { path: { device_id: id } },
          body: { name },
        }),
      ),
    forget: (id: number) =>
      call(api.DELETE('/api/network/devices/{device_id}', { params: { path: { device_id: id } } })),
  }
})
