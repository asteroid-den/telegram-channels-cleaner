import { describe, expect, it } from 'vitest'

import type { Channel } from '@/api/types'

import { useDeckKeys } from './useDeckKeys'

const card = (role: Channel['role'], username: string | null = 'chat') =>
  ({ id: 1, title: 'chat', role, username }) as unknown as Channel

function keysFor(channel: Channel) {
  const { keys, shortLabel, zoneLabel } = useDeckKeys(() => channel)
  const leave = keys.value.find((k) => k.id === 'unsubscribe')!
  return {
    ids: keys.value.map((k) => k.id),
    leave: leave.label,
    short: shortLabel.value.unsubscribe,
    zone: zoneLabel('unsubscribe'),
  }
}

describe('useDeckKeys', () => {
  it('unsubscribes a member, without freeing a link', () => {
    const k = keysFor(card('member'))
    expect(k.ids).toEqual(['unsubscribe', 'skip', 'mute', 'archive', 'keep'])
    expect([k.leave, k.short, k.zone]).toEqual([
      'actions.unsubscribe',
      'actions.unsubscribeShort',
      'deck.zoneLeave',
    ])
  })

  it('leaves as an admin, on the key, the round button and the zone', () => {
    const k = keysFor(card('admin'))
    expect(k.ids).not.toContain('free_link')
    expect([k.leave, k.short, k.zone]).toEqual(['actions.leave', 'actions.leave', 'actions.leave'])
  })

  it('hands over as the owner, and frees a public link third', () => {
    const k = keysFor(card('owner'))
    expect(k.ids).toEqual(['unsubscribe', 'skip', 'free_link', 'mute', 'archive', 'keep'])
    expect([k.leave, k.short, k.zone]).toEqual([
      'actions.transfer',
      'actions.transferShort',
      'deck.zoneTransfer',
    ])
  })

  it('has no link to free on a private chat the user owns', () => {
    const k = keysFor(card('owner', null))
    expect(k.ids).toEqual(['unsubscribe', 'skip', 'mute', 'archive', 'keep'])
  })

  it('keeps on the right, whoever the user is there', () => {
    for (const role of ['member', 'admin', 'owner'] as const) {
      expect(useDeckKeys(() => card(role)).zoneLabel('keep')).toBe('deck.zoneKeep')
    }
  })
})
