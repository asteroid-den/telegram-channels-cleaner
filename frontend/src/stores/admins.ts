import { defineStore } from 'pinia'
import { ref } from 'vue'

import { api, unwrap } from '@/api/client'
import type { ChatAdmin } from '@/api/types'

/**
 * Who could take over each chat the user owns: loaded when its card comes up, `null` when it failed. A failure is
 * asked again the next time (the card comes up again, the picker opens): it may have been only the connection.
 */
export const useAdminsStore = defineStore('admins', () => {
  const byChat = ref<Record<number, ChatAdmin[] | null>>({})
  const asking = new Set<number>()

  async function load(channelId: number) {
    if (byChat.value[channelId] || asking.has(channelId)) return
    asking.add(channelId)
    try {
      const res = await unwrap(
        api.GET('/api/channels/{channel_id}/admins', {
          params: { path: { channel_id: channelId } },
        }),
      )
      byChat.value[channelId] = res.items
    } catch {
      byChat.value[channelId] = null
    } finally {
      asking.delete(channelId)
    }
  }

  /** Another account took over: these were the last one's chats. */
  function clear() {
    byChat.value = {}
  }

  return { byChat, load, clear }
})
