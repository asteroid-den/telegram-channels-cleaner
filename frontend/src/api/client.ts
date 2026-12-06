import createClient from 'openapi-fetch'

import { i18n } from '@/i18n'

import type { paths } from './schema'
import type { ErrorBody } from './types'

/** An answer of the API's error shape: {ok: false, type, message, ...fields}. */
export class ApiError extends Error {
  readonly status: number
  /** What the UI acts on: flood_wait, apply_job_running, invalid_code… (TYPE of the backend's error class) */
  readonly type: string
  readonly retryAfter: number | null
  /** A wrong pairing code: tries left before the link is spent. */
  readonly attemptsLeft: number | null

  constructor(
    status: number,
    type: string,
    message: string,
    retryAfter: number | null = null,
    attemptsLeft: number | null = null,
  ) {
    super(message)
    this.status = status
    this.type = type
    this.retryAfter = retryAfter
    this.attemptsLeft = attemptsLeft
  }
}

/** Any request gives up after this long: an answer that never comes (a sleeping computer, a dropped Wi-Fi) must not
 * hold a button or a poll forever. Telegram's slowest steps (a login's first connect) stay well inside it. */
export const TIMEOUT_MS = 30_000

/** The API's own paths, bodies and answers (`schema.d.ts`): `unwrap(api.GET('/api/prefs'))`. A request may pass
 * `signal: AbortSignal.timeout(ms)` for a shorter limit; either way running out is an ApiError of type `timeout`
 * (the request may still have reached the server). */
export const api = createClient<paths>({
  // Absolute: a Request outside a browser (tests) has no page to resolve `/api/…` against
  baseUrl: globalThis.location?.origin ?? '',
  // `fetch` read at call time, so tests can stub it
  fetch: (request) =>
    fetch(
      new Request(request, {
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(TIMEOUT_MS)]),
      }),
    ),
})

/** What openapi-fetch answers with: the body on success, the error body otherwise. */
export interface Answer<D> {
  data?: D
  error?: unknown
  response: Response
}

/** The answer's body, or an ApiError for an error answer or a timeout. */
export async function unwrap<D>(pending: Promise<Answer<D>>): Promise<D> {
  let answer: Answer<D>
  try {
    answer = await pending
  } catch (err) {
    // By name: a DOMException of another realm (tests) is neither `instanceof DOMException` nor of Error here
    if ((err as { name?: unknown } | null)?.name === 'TimeoutError')
      throw new ApiError(0, 'timeout', 'No answer in time')
    throw err
  }
  const { data, error, response } = answer
  if (response.ok) return data as D
  // The API always answers in its error shape; anything else (a proxy, a crash before the app) still becomes an
  // ApiError the views know how to show. openapi-fetch hands over a body that isn't JSON as text.
  const err = typeof error === 'object' ? (error as Partial<ErrorBody> | null) : null
  const text = typeof error === 'string' ? error.trim() : ''
  // A phone asked for what only the computer does: say so in the user's language, wherever it's shown
  const message =
    err?.type === 'computer_only'
      ? i18n.global.t('phone.computerOnly')
      : (err?.message ?? (text || response.statusText))
  throw new ApiError(
    response.status,
    err?.type ?? 'http_error',
    err?.reason ? `${message}: ${err.reason}` : message,
    err?.retry_after ?? null,
    err?.attempts_left ?? null,
  )
}

export type SseHandlers = Record<string, (data: never) => void>

interface Stream {
  /** When it last said anything, pings included: quiet for long, it died on the way or the server is gone. */
  heard: number
  reopen: () => void
}

/** The event streams open now, each able to start over: after a phone's sleep any of them may be dead. */
const streams = new Set<Stream>()

/** When the quietest open stream last said anything (now, with none open). */
export function lastHeard(): number {
  let at = Date.now()
  for (const stream of streams) at = Math.min(at, stream.heard)
  return at
}

/** Opens anew the streams quiet for longer than `ms` (all of them with 0): the server answers, they don't. */
export function reopenStreams(ms = 0) {
  const now = Date.now()
  for (const stream of streams) if (now - stream.heard >= ms) stream.reopen()
}

/** Marks every stream as just heard: the server was found there by other means. */
export function heardNow() {
  for (const stream of streams) stream.heard = Date.now()
}

export function subscribe(url: string, handlers: SseHandlers): () => void {
  let source: EventSource
  const stream: Stream = { heard: Date.now(), reopen: () => (source.close(), open()) }

  function open() {
    stream.heard = Date.now()
    source = new EventSource(url)
    // The server pings every 3 s even when nothing happens
    source.addEventListener('ping', () => (stream.heard = Date.now()))
    // This phone was disconnected on the computer: back to the pairing screen at once
    source.addEventListener('revoked', () => {
      close()
      location.replace('/pair')
    })
    for (const [event, handler] of Object.entries(handlers)) {
      source.addEventListener(event, (e) => {
        // A server's "error" event shares its name with the browser's own one (a failed reconnect), which has no
        // data
        if (!(e instanceof MessageEvent)) return
        stream.heard = Date.now()
        handler(JSON.parse(e.data as string) as never)
      })
    }
  }

  function close() {
    source.close()
    streams.delete(stream)
  }

  open()
  streams.add(stream)
  return close
}
