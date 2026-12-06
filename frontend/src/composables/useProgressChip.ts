import type { Decision } from '@/api/types'
import { useDeckStore } from '@/stores/deck'
import { strong } from '@/utils/decisions'

/**
 * A "+1" chip flies from the card that was decided to the progress bar's edge (`data-progress-edge`); the bar waits
 * for it to land before it moves.
 */
export function useProgressChip() {
  const deck = useDeckStore()
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)')

  function fly(decision: Decision, from: DOMRect) {
    // "later" doesn't move the deck forward, and neither does changing an earlier decision
    if (decision === 'skip' || deck.rewinding) return
    const target = document.querySelector('[data-progress-edge]')?.getBoundingClientRect()
    deck.chipsInFlight += 1
    const land = () => {
      deck.chipsInFlight = Math.max(0, deck.chipsInFlight - 1)
      deck.landed += 1
    }
    if (!target || reduceMotion.matches) return void setTimeout(land, 200)

    const chip = document.createElement('div')
    chip.className = `chip ${strong(decision)}`
    chip.textContent = '+1'
    chip.setAttribute('aria-hidden', 'true')
    document.body.appendChild(chip)
    const x0 = from.left + from.width / 2 - 18
    const y0 = from.top + 36
    const x1 = target.left + target.width / 2 - 18
    const y1 = target.top + target.height / 2 - 12
    const mx = (x0 + x1) / 2 + (decision === 'keep' ? 70 : -70)
    const my = Math.min(y0, y1) + 20
    chip.animate(
      [
        { transform: `translate(${x0}px, ${y0}px) scale(.6)`, opacity: 0 },
        { transform: `translate(${x0}px, ${y0 - 30}px) scale(1.1)`, opacity: 1, offset: 0.2 },
        { transform: `translate(${mx}px, ${my}px) scale(1)`, opacity: 1, offset: 0.6 },
        { transform: `translate(${x1}px, ${y1}px) scale(.5)`, opacity: 0.3 },
      ],
      { duration: 650, easing: 'cubic-bezier(.5,0,.4,1)' },
    ).onfinish = () => {
      chip.remove()
      land()
    }
  }

  return { fly }
}
