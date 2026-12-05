<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, useTemplateRef } from 'vue'

/**
 * What every modal shares: the dimmed page behind it, Esc and a click outside to close, and the keyboard kept inside
 * (Tab goes round the dialog, not on to the page under it). Focus goes in on opening and back where it was on closing.
 * The panel itself (`role="dialog"`) is the slot's: one dialog may switch between panels.
 */
const props = withDefaults(
  defineProps<{
    /** `top`: under the top of the screen, as a search box; `center` otherwise. */
    placement?: 'center' | 'top'
    /** False while the dialog waits for an answer it must not lose: Esc and a click outside do nothing. */
    dismissible?: boolean
    /** What to focus on opening; else the first field or button, else the dialog itself. */
    initialFocus?: () => HTMLElement | null | undefined
  }>(),
  { placement: 'center', dismissible: true, initialFocus: undefined },
)
const emit = defineEmits<{ close: [] }>()

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

const root = useTemplateRef<HTMLElement>('root')
// Before the slot's own onMounted can move focus: where to come back to
const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null

/** What Tab can reach: shown, and not in a part of the dialog set aside (`inert`, as under a prompt over it). */
function focusables(): HTMLElement[] {
  if (!root.value) return []
  return [...root.value.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !el.closest('[inert]') && el.getClientRects().length > 0,
  )
}

/**
 * Into the dialog, unless focus is on something in it already (a field the slot focused itself). Called again by a
 * dialog whose panel came in later or changed: what had focus may be gone with the panel before.
 */
function focusIn() {
  const el = root.value
  const at = document.activeElement
  if (!el || (at !== el && el.contains(at))) return
  const target = props.initialFocus?.() ?? focusables()[0] ?? el
  target.focus({ preventScroll: true })
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    e.preventDefault()
    if (props.dismissible) emit('close')
    return
  }
  if (e.key !== 'Tab') return
  const list = focusables()
  const first = list[0]
  const last = list.at(-1)
  const at = document.activeElement
  if (!first || !last) {
    e.preventDefault()
    return
  }
  // Round and round inside: from the last on to the first, from the first back to the last
  if (e.shiftKey && (at === first || !list.includes(at as HTMLElement))) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && (at === last || !list.includes(at as HTMLElement))) {
    e.preventDefault()
    first.focus()
  }
}

onMounted(() => void nextTick(focusIn))
onBeforeUnmount(() => {
  // Back to what opened it, if that is still on the page (a menu item may be gone with its menu)
  if (opener?.isConnected) opener.focus({ preventScroll: true })
})

defineExpose({ focusIn })
</script>

<template>
  <div
    ref="root"
    data-hotkeys-off
    tabindex="-1"
    class="fixed inset-0 flex justify-center outline-none"
    :class="
      placement === 'top'
        ? 'z-40 bg-bg/50 px-4 pt-[18vh]'
        : 'z-50 items-center bg-bg/70 p-4 backdrop-blur-[2px]'
    "
    @keydown="onKey"
    @pointerdown.self="dismissible && emit('close')"
  >
    <!-- data-hotkeys-off: while open, the deck's own keys stay quiet -->
    <slot />
  </div>
</template>
