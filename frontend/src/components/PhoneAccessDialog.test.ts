import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { i18n } from '@/i18n'

import PhoneAccessDialog from './PhoneAccessDialog.vue'

const STATE = {
  ok: true,
  available: true,
  unavailable_reason: null,
  enabled: true,
  url: 'http://192.168.1.2:8765',
  open_qr: null,
  error: null,
  pairing: null,
  devices: [],
}

class SilentEventSource {
  addEventListener() {}
  close() {}
}

let qrAsked = 0

beforeEach(() => {
  vi.useFakeTimers()
  setActivePinia(createPinia())
  qrAsked = 0
  vi.stubGlobal('EventSource', SilentEventSource)
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => {
      if (new URL(request.url).pathname === '/api/network/pairing' && request.method === 'POST') {
        qrAsked += 1
        const body = { ok: false, type: 'internal_error', message: 'Boom' }
        return Promise.resolve(new Response(JSON.stringify(body), { status: 500 }))
      }
      return Promise.resolve(new Response(JSON.stringify(STATE)))
    }),
  )
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('PhoneAccessDialog', () => {
  it('asks for a new QR every few seconds after a failure, not in a loop', async () => {
    const wrapper = mount(PhoneAccessDialog, { global: { plugins: [i18n] } })
    await flushPromises()
    await vi.advanceTimersByTimeAsync(100)
    expect(qrAsked).toBe(1)
    await vi.advanceTimersByTimeAsync(3000)
    expect(qrAsked).toBe(1)
    await vi.advanceTimersByTimeAsync(3000)
    expect(qrAsked).toBe(2)
    wrapper.unmount()
  })

  it('lets the phone in by the code typed in, the fourth digit sending it', async () => {
    const waiting = {
      ...STATE,
      pairing: {
        url: 'http://192.168.1.2:8765/pair/abcdefgh',
        qr: 'x',
        expires_at: new Date(Date.now() + 120_000).toISOString(),
        request: { name: 'Pixel 8 · Firefox', ip: '192.168.1.41' },
      },
    }
    const sent: unknown[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        if (new URL(request.url).pathname === '/api/network/pairing/approve') {
          sent.push(await request.json())
          const body = { ok: false, type: 'pairing_code_wrong', message: 'No', attempts_left: 2 }
          return new Response(JSON.stringify(body), { status: 400 })
        }
        return new Response(JSON.stringify(waiting))
      }),
    )
    const wrapper = mount(PhoneAccessDialog, { global: { plugins: [i18n] } })
    await flushPromises()
    // Nothing to click "yes" on
    expect(wrapper.find('[role="alertdialog"] .btn.primary').exists()).toBe(false)
    const input = wrapper.get('input[inputmode="numeric"]')

    await input.setValue('47a1')
    expect(sent).toEqual([])
    await input.setValue('47185')
    await flushPromises()

    expect(sent).toEqual([{ code: '4718' }])
    expect(wrapper.findAll('.cell.bad').map((c) => c.text())).toEqual(['4', '7', '1', '8'])
    expect(wrapper.get('[role="alert"]').text()).toContain('2')
    // The next digit starts over
    await input.setValue('1')
    expect(wrapper.find('.cell.bad').exists()).toBe(false)
    wrapper.unmount()
  })
})
