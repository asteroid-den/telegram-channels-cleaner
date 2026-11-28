import { reactive } from 'vue'

import { companion, css, hexToRgb, ink, normalize, sampleImage, type Rgb } from '@/utils/color'
import { userpicColors } from '@/utils/format'

/** A chat's colours as CSS variables, for an element of its own (with the `tinted` class). */
export type Tint = Record<'--ch' | '--ch2' | '--ch-ink-dark' | '--ch-ink-light', string>

function tintOf(base: Rgb): Tint {
  return {
    '--ch': css(base),
    '--ch2': css(companion(base)),
    '--ch-ink-dark': css(ink(base, [22, 24, 30])),
    '--ch-ink-light': css(ink(base, [255, 255, 255])),
  }
}

/**
 * Each chat's colour, as the deck takes it for its current card: sampled from the avatar, or Telegram's colour of the
 * chat without one. The palette colour comes at once, a photo's replaces it once sampled.
 */
export function useTints() {
  const tints = reactive(new Map<number, Tint>())

  return function tint(chat: {
    channel_id: number
    color_index: number
    has_photo: boolean
  }): Tint {
    const known = tints.get(chat.channel_id)
    if (known) return known
    const fallback = tintOf(normalize(hexToRgb(userpicColors(chat.color_index)[0])))
    tints.set(chat.channel_id, fallback)
    if (chat.has_photo)
      void sampleImage(`/api/channels/${chat.channel_id}/avatar`).then((rgb) => {
        if (rgb) tints.set(chat.channel_id, tintOf(normalize(rgb)))
      })
    return fallback
  }
}
