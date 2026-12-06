import { computed } from 'vue'

import type { Channel, Decision } from '@/api/types'

export interface DeckKey {
  id: Decision
  kbd: string
  shortcut: string
  label: string
  cls?: string
  kbdAfter?: boolean
}

/**
 * The deck's actions for the card on top, and what they are called: the left one leaves, which means handing the
 * chat over for its owner, leaving for an admin, unsubscribing for everyone else.
 */
export function useDeckKeys(card: () => Channel | null) {
  /** A chat the user owns: leaving it means choosing what becomes of it first. */
  const owned = computed(() => card()?.role === 'owner')
  const admin = computed(() => card()?.role === 'admin')
  const canFreeLink = computed(() => owned.value && !!card()?.username)

  const leaveLabel = computed(() =>
    owned.value ? 'actions.transfer' : admin.value ? 'actions.leave' : 'actions.unsubscribe',
  )

  const keys = computed<DeckKey[]>(() => [
    {
      id: 'unsubscribe',
      kbd: '←',
      shortcut: 'ArrowLeft',
      label: leaveLabel.value,
      cls: 'text-danger',
    },
    { id: 'skip', kbd: '↓', shortcut: 'ArrowDown', label: 'actions.skip' },
    ...(canFreeLink.value
      ? [{ id: 'free_link' as const, kbd: 'L', shortcut: 'L', label: 'actions.freeLink' }]
      : []),
    { id: 'mute', kbd: 'M', shortcut: 'M', label: 'actions.mute' },
    { id: 'archive', kbd: 'A', shortcut: 'A', label: 'actions.archive' },
    {
      id: 'keep',
      kbd: '→',
      shortcut: 'ArrowRight',
      label: 'actions.keep',
      cls: 'text-success',
      kbdAfter: true,
    },
  ])

  /** The short label under a phone's round button. */
  const shortLabel = computed<Partial<Record<Decision, string>>>(() => ({
    unsubscribe: owned.value
      ? 'actions.transferShort'
      : admin.value
        ? 'actions.leave'
        : 'actions.unsubscribeShort',
    skip: 'actions.skip',
    free_link: 'actions.freeLinkShort',
    mute: 'actions.muteShort',
    archive: 'actions.archiveShort',
    keep: 'actions.keep',
  }))

  /** What a side zone says on hover. */
  const zoneLabel = (id: 'keep' | 'unsubscribe') =>
    id === 'keep'
      ? 'deck.zoneKeep'
      : owned.value
        ? 'deck.zoneTransfer'
        : admin.value
          ? 'actions.leave'
          : 'deck.zoneLeave'

  return { owned, canFreeLink, keys, shortLabel, zoneLabel }
}
