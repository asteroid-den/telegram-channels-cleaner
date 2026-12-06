<script setup lang="ts">
import { useKindI18n } from '@/composables/useKindI18n'

/**
 * The space left and right of the card, clickable: the same as swiping toward it. A cursor glow follows the pointer,
 * and `preview` leans the card that way while the pointer is over a zone. `labels`: what each says on hover (i18n
 * keys, from useDeckKeys).
 */
defineProps<{ labels: Record<'keep' | 'unsubscribe', string> }>()
const emit = defineEmits<{
  act: [decision: 'keep' | 'unsubscribe']
  preview: [decision: 'keep' | 'unsubscribe' | null]
}>()

const { t } = useKindI18n()

const ZONES = [
  { id: 'unsubscribe', cls: 'zone-l left-0', hint: 'right-9' },
  { id: 'keep', cls: 'zone-r right-0', hint: 'left-9' },
] as const

function zoneMove(e: PointerEvent) {
  const el = e.currentTarget as HTMLElement
  const r = el.getBoundingClientRect()
  el.style.setProperty('--mx', `${e.clientX - r.left}px`)
  el.style.setProperty('--my', `${e.clientY - r.top}px`)
}
</script>

<template>
  <button
    v-for="z in ZONES"
    :key="z.id"
    tabindex="-1"
    aria-hidden="true"
    class="zone absolute inset-y-0 w-[calc(50%-260px)] max-md:hidden"
    :class="z.cls"
    @pointermove="zoneMove"
    @pointerenter="emit('preview', z.id)"
    @pointerleave="emit('preview', null)"
    @click="emit('act', z.id)"
  >
    <span class="zone-hint" :class="z.hint">
      <kbd v-if="z.id === 'unsubscribe'">←</kbd>{{ t(labels[z.id])
      }}<kbd v-if="z.id === 'keep'">→</kbd>
    </span>
  </button>
</template>

<style scoped>
/* The glow is not clipped by the zone: it runs on under the card, which covers it. */
.zone {
  --glow-r: 420px;
  cursor: pointer;
}
.zone::before {
  content: '';
  position: absolute;
  /* The layer reaches a glow radius past the zone, so the gradient fades out instead of being cut
     by a horizontal line at the top and bottom of the zone. */
  inset: calc(-1 * var(--glow-r)) 0;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.2s;
  background: radial-gradient(
    var(--glow-r) circle at calc(var(--mx, 50%) + var(--glow-shift, 0px))
      calc(var(--my, 50%) + var(--glow-r)),
    var(--zone-color),
    transparent 70%
  );
}
.zone-l::before {
  right: -320px;
}
.zone-r::before {
  /* this layer starts 320px left of the zone, so the cursor point shifts by as much */
  left: -320px;
  --glow-shift: 320px;
}
.zone-l {
  --zone-color: color-mix(in srgb, var(--danger) 20%, transparent);
}
.zone-r {
  --zone-color: color-mix(in srgb, var(--success) 18%, transparent);
}
.zone:hover::before {
  opacity: 1;
}
/* A click zone, not a control to tab to: a click after using the keys must not leave a focus ring on it */
.zone:focus-visible {
  outline: none;
}
.zone-hint {
  position: absolute;
  top: 42%;
  display: flex;
  align-items: center;
  gap: 0.6rem;
  font-family: var(--font-display);
  font-size: 16px;
  font-weight: 600;
  opacity: 0;
  transition:
    opacity 0.2s,
    translate 0.25s;
}
.zone-l .zone-hint {
  color: var(--danger);
  translate: 10px 0;
}
.zone-r .zone-hint {
  color: var(--success);
  translate: -10px 0;
}
.zone:hover .zone-hint {
  opacity: 1;
  translate: 0 0;
}
.zone-hint kbd {
  font-family: var(--font-mono);
  font-size: 11px;
  border: 1px solid currentColor;
  border-radius: 5px;
  padding: 0 0.35rem;
  opacity: 0.7;
}
</style>
