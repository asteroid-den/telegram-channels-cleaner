import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h } from 'vue'

import BaseDialog from './BaseDialog.vue'

let opener: HTMLButtonElement

beforeEach(() => {
  // jsdom lays nothing out: every element counts as shown
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
  opener = document.createElement('button')
  document.body.append(opener)
  opener.focus()
})

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

function dialog(props: Record<string, unknown> = {}, inert = false) {
  return mount(BaseDialog, {
    props,
    attachTo: document.body,
    slots: {
      default: () =>
        h('div', { role: 'dialog' }, [
          h('div', { inert: inert || undefined }, [h('button', { id: 'under' }, 'under')]),
          h('button', { id: 'first' }, 'first'),
          h('input', { id: 'middle' }),
          h('button', { id: 'last' }, 'last'),
        ]),
    },
  })
}

const focused = () => document.activeElement?.id
const tab = (shiftKey = false) =>
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true }),
  )

describe('BaseDialog', () => {
  it('takes focus in on opening and gives it back on closing', async () => {
    const wrapper = dialog()
    await flushPromises()
    expect(focused()).toBe('under')
    wrapper.unmount()
    expect(document.activeElement).toBe(opener)
  })

  it('goes round inside with Tab, both ways', async () => {
    dialog({}, true)
    await flushPromises()
    expect(focused()).toBe('first') // the part set aside is skipped
    document.getElementById('last')!.focus()
    tab()
    expect(focused()).toBe('first')
    tab(true)
    expect(focused()).toBe('last')
  })

  it('focuses what it is told to', async () => {
    dialog({ initialFocus: () => document.getElementById('middle') })
    await flushPromises()
    expect(focused()).toBe('middle')
  })

  it('closes on Esc and a click outside, unless it must not', async () => {
    const wrapper = dialog()
    await flushPromises()
    await wrapper.trigger('keydown', { key: 'Escape' })
    await wrapper.trigger('pointerdown')
    expect(wrapper.emitted('close')).toHaveLength(2)

    await wrapper.setProps({ dismissible: false })
    await wrapper.trigger('keydown', { key: 'Escape' })
    await wrapper.trigger('pointerdown')
    expect(wrapper.emitted('close')).toHaveLength(2)
  })
})
