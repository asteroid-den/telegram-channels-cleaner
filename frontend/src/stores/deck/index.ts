import { defineStore } from 'pinia'
import { computed, ref, toRaw } from 'vue'

import { api, ApiError, unwrap } from '@/api/client'
import type { Channel, ChannelsResponse, Decision, DeckCounts } from '@/api/types'
import { DECISIONS } from '@/utils/decisions'

import { useAdminsStore } from '../admins'
import { useSyncStore } from '../sync'
import { useUiStore } from '../ui'
import { usePrefetch } from './prefetch'
import { useRewind } from './rewind'
import type { DecisionExtra, HistoryEntry } from './types'
import { useDeckView } from './view'
import { useWrites } from './writes'

export type { DecisionExtra, HistoryEntry } from './types'

/**
 * A decision not answered by then is taken back: one hanging request would otherwise hold every write after it, and
 * the reloads waiting for them.
 */
const WRITE_TIMEOUT_MS = 15_000

/**
 * The deck: the undecided chats, the trail of decisions made, and the decisions themselves (made, changed, taken
 * back). Its parts live next to it: which deck and in what order (view), rewinding (rewind), the writes' order
 * (writes), the next cards' info (prefetch).
 */
export const useDeckStore = defineStore('deck', () => {
  const ui = useUiStore()

  const sync = useSyncStore()
  const admins = useAdminsStore()

  const queue = ref<Channel[]>([])
  /** Decided channels in the order decided — the progress bar, card by card. */
  const trail = ref<Channel[]>([])
  const history = ref<HistoryEntry[]>([])
  const counts = ref<DeckCounts>({
    total: 0,
    kind_totals: { channel: 0, supergroup: 0 },
    role_totals: { member: { channel: 0, supergroup: 0 }, managed: { channel: 0, supergroup: 0 } },
    archive_totals: { all: 0, active: 0, archived: 0 },
    undecided: 0,
    pending: 0,
    pending_other: 0,
    by_decision: {
      keep: 0,
      unsubscribe: 0,
      mute: 0,
      archive: 0,
      transfer: 0,
      delete: 0,
      free_link: 0,
    },
    trail: '',
  })
  const loaded = ref(false)
  const loading = ref(false)
  /** Set right after undo so the card can animate back in from where it left. */
  const returning = ref<HistoryEntry | null>(null)
  const { cursor, items, rewinding, advance, stepBack, stepForward, jumpTo, toEnd, bringToTop } =
    useRewind(trail, queue, returning)
  /** A card is flying away or back on screen: an undo waits until it has landed. */
  const moving = ref(false)

  /** "+1" chips on their way to the progress bar; the bar waits for them to land. */
  const chipsInFlight = ref(0)
  /** Bumped when a chip lands, so the progress counter can pulse. */
  const landed = ref(0)
  /** Timestamps of this session's decisions, for the ETA. */
  const stamps = ref<number[]>([])

  const current = computed(() => items.value[0] ?? null)
  const decided = computed(() => counts.value.total - counts.value.undecided)

  /** Remaining time at the user's own pace (median gap between the last decisions), minutes. */
  const eta = computed(() => {
    const s = stamps.value
    if (s.length < 4) return null
    const gaps = s
      .slice(-11)
      .map((ts, i, arr) => (i ? ts - arr[i - 1]! : 0))
      .slice(1)
      .sort((a, b) => a - b)
    const median = Math.min(gaps[Math.floor(gaps.length / 2)]!, 30_000)
    return Math.round((median * counts.value.undecided) / 60_000)
  })
  const position = computed(() =>
    Math.min(counts.value.total - counts.value.undecided + 1, counts.value.total),
  )

  const writes = useWrites()
  /** The undo history and the rewind position belong to the deck that was on screen. */
  function leave() {
    history.value = []
    returning.value = null
  }
  const view = useDeckView(() => load(), leave)
  const { kind, role, prefs } = view
  const prefetch = usePrefetch(items, () => [queue.value, trail.value])

  const report = (err: unknown) => ui.report(err)

  /** Set when the server turned a decision down because the queue is being applied (from another screen). */
  const applyRunning = ref(false)

  /** Unknown whether it went through: the deck as the server has it, rather than a guess either way. */
  function reloadAfter(err: unknown) {
    report(err)
    void load()
  }

  function onRefused(err: unknown) {
    if (err instanceof ApiError && err.type === 'apply_job_running') applyRunning.value = true
    report(err)
  }

  /** A decision to the server; its answer brings the deck's counts. */
  const putDecision = (id: number, body: DecisionExtra & { decision: Decision }) =>
    unwrap(
      api.PUT('/api/decisions/{channel_id}', {
        params: { path: { channel_id: id } },
        body,
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      }),
    )

  /** One write in its turn; the last answer of a burst brings the server's counts. */
  function write(send: () => Promise<{ counts: unknown }>) {
    return writes.write(send, {
      answered: (res) => (counts.value = res.counts as DeckCounts),
      // The last of a burst turned down: no answer brought the server's counts, and the local ones can't know
      // everything it does (a changed mute that was applied already is pending again)
      refused: () => void refreshCounts(),
    })
  }

  /** No answer in time: the decision may have reached the server after all, so what it holds is read back. */
  const timedOut = (err: unknown) => err instanceof ApiError && err.type === 'timeout'

  /** The deck as it is set up now; the counts in the answer spell out their enum keys (see types.ts). */
  async function readDeck() {
    const { archive, sort, reverse } = prefs.value
    const query = { kind: kind.value, role: role.value, archive, sort, reverse }
    return (await unwrap(api.GET('/api/channels', { params: { query } }))) as ChannelsResponse
  }

  /** The server's counts, the list itself left as it is. */
  async function refreshCounts() {
    const asked = writes.mark()
    try {
      const data = await readDeck()
      // A decision made meanwhile isn't in them; a reload brings its own
      if (!writes.stale(asked) && !writes.overtaken(asked) && !loading.value)
        counts.value = data.counts
    } catch {
      /* the next decision's answer brings them */
    }
  }

  /** Bumped by every `load()`: only the latest one's answer lands (a sort switched twice, a sync done meanwhile). */
  let loads = 0

  async function load() {
    const asked = writes.mark()
    const ticket = ++loads
    loading.value = true
    try {
      if (!loaded.value) await view.loadPrefs(() => !writes.stale(asked))
      // Decisions still on their way first: a list read before them would bring their cards back
      await writes.settled()
      const seen = writes.mark()
      const trailQuery = { kind: kind.value, role: role.value, archive: prefs.value.archive }
      const [data, decided] = await Promise.all([
        readDeck(),
        unwrap(api.GET('/api/decisions/trail', { params: { query: trailQuery } })),
      ])
      // the user switched again while this was loading (the deck, its order, or the account)
      if (writes.stale(asked) || ticket !== loads) return
      // A decision was made while it was read: the list may not have it, so read it again
      if (writes.overtaken(seen)) return await load()
      queue.value = data.items
      trail.value = decided.items
      cursor.value = null
      counts.value = data.counts
      sync.state = data.sync
      loaded.value = true
    } catch (err) {
      if (ticket === loads) report(err)
    } finally {
      if (ticket === loads) loading.value = false
    }
  }

  /** Moves the counts by a decision made (1) or taken back (-1), as the server will once it hears of it. */
  function tally(decision: Decision, sign: 1 | -1) {
    if (decision === 'skip') return
    const c = counts.value
    c.undecided -= sign
    c.by_decision[decision] += sign
    if (DECISIONS[decision].applied) c.pending += sign
  }

  /** The progress bar's letters, from the trail as it is now. */
  function retrace() {
    counts.value.trail = trail.value
      .map((c) => (c.decision ? (DECISIONS[c.decision].code ?? '') : ''))
      .join('')
  }

  /**
   * `channelId`: the card the swipe started on. By the time it has flown away the deck may have moved (a sync's
   * reload, an undo from the summary), and the decision must still go to that card, not to whichever is on top.
   */
  async function decide(decision: Decision, extra: DecisionExtra = {}, channelId?: number) {
    returning.value = null
    const id = channelId ?? current.value?.id
    if (id === undefined) return
    const decidedAt = trail.value.findIndex((c) => c.id === id)
    if (decidedAt >= 0) {
      // Rewound to it; it moved on in the trail meanwhile only if the deck was reloaded under the swipe
      if (cursor.value === null) return
      return revise(decidedAt, decision, extra, decidedAt === cursor.value)
    }
    const at = queue.value.findIndex((c) => c.id === id)
    if (at < 0) return // gone from the deck while it flew
    const [channel] = queue.value.splice(at, 1) as [Channel]
    if (decision === 'skip') queue.value.push(channel)
    else trail.value.push({ ...channel, decision, successor_id: extra.successor_id ?? null })
    const entry: HistoryEntry = { channel, decision }
    history.value.push(entry)
    tally(decision, 1)
    retrace()
    if (decision !== 'skip') stamps.value.push(Date.now())
    try {
      await write(() => putDecision(id, { decision, ...extra }))
    } catch (err) {
      // Taken out by what it is, not by position: later decisions may have come after it meanwhile
      history.value = history.value.filter((h) => toRaw(h) !== entry)
      if (timedOut(err)) return reloadAfter(err)
      queue.value = queue.value.filter((c) => c.id !== id)
      trail.value = trail.value.filter((c) => c.id !== id)
      queue.value.unshift(channel)
      tally(decision, -1)
      retrace()
      onRefused(err)
    }
  }

  /** Change a decision made earlier, in place; `moveOn`: to the next one, as for the card on top. */
  async function revise(
    index: number,
    decision: Decision,
    extra: DecisionExtra = {},
    moveOn = true,
  ) {
    const channel = trail.value[index]
    if (!channel) return
    const previous = channel.decision ?? 'keep'
    // While rewinding, "later" means "leave this one as it is".
    if (decision === 'skip' || decision === previous) return moveOn ? advance() : undefined
    trail.value[index] = { ...channel, decision, successor_id: extra.successor_id ?? null }
    tally(previous, -1)
    tally(decision, 1)
    retrace()
    const entry: HistoryEntry = { channel, decision, previous, index }
    history.value.push(entry)
    if (moveOn) advance()
    try {
      await write(() => putDecision(channel.id, { decision, ...extra }))
    } catch (err) {
      history.value = history.value.filter((h) => toRaw(h) !== entry)
      if (timedOut(err)) return reloadAfter(err)
      const at = trail.value.findIndex((c) => c.id === channel.id)
      if (at >= 0) {
        trail.value[at] = channel
        if (moveOn) cursor.value = at
      }
      tally(decision, -1)
      tally(previous, 1)
      retrace()
      onRefused(err)
    }
  }

  /**
   * Takes the last decision back. The card comes back at once, as a decision leaves at once: waiting for the
   * server first was a pause you could see on a phone. A refusal puts everything where it was.
   */
  async function undo() {
    // A card on its way out: its decision isn't in the history yet, and an undo now would take the one before
    if (moving.value) return
    const entry = history.value.pop()
    if (!entry) return
    const id = entry.channel.id
    const cursorBefore = cursor.value
    // A changed decision goes back to what it was, and the card comes back on top. Found by id: a reload since
    // may have changed the trail's order
    if (entry.previous !== undefined) {
      const previous = entry.previous
      const index = trail.value.findIndex((c) => c.id === id)
      const changed = trail.value[index]
      if (!changed) return
      trail.value[index] = { ...entry.channel, decision: previous }
      tally(entry.decision, -1)
      tally(previous, 1)
      retrace()
      cursor.value = index
      returning.value = entry
      try {
        // A transfer goes back to the same successor
        const successor = previous === 'transfer' ? entry.channel.successor_id : null
        await write(() =>
          putDecision(id, {
            decision: previous,
            ...(successor ? { successor_id: successor } : {}),
          }),
        )
      } catch (err) {
        if (timedOut(err)) return reloadAfter(err)
        const at = trail.value.findIndex((c) => c.id === id)
        if (at >= 0) trail.value[at] = changed
        tally(previous, -1)
        tally(entry.decision, 1)
        retrace()
        cursor.value = cursorBefore
        history.value.push(entry)
        onRefused(err)
      }
      return
    }
    const skippedAt = entry.decision === 'skip' ? queue.value.findIndex((c) => c.id === id) : -1
    const trailAt = entry.decision === 'skip' ? -1 : trail.value.findIndex((c) => c.id === id)
    // What a refusal puts back: the very items, decision and all
    const skipped = queue.value[skippedAt]
    const decided = trail.value[trailAt]
    if (skippedAt >= 0) queue.value.splice(skippedAt, 1)
    if (trailAt >= 0) trail.value = trail.value.filter((c) => c.id !== id)
    cursor.value = null
    queue.value.unshift({ ...entry.channel, decision: null })
    tally(entry.decision, -1)
    retrace()
    returning.value = entry
    try {
      await write(() =>
        unwrap(
          api.DELETE('/api/decisions/{channel_id}', {
            params: { path: { channel_id: id } },
            signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
          }),
        ),
      )
    } catch (err) {
      if (timedOut(err)) return reloadAfter(err)
      const back = queue.value.findIndex((c) => c.id === id)
      if (back >= 0) queue.value.splice(back, 1)
      if (skipped) queue.value.splice(skippedAt, 0, skipped)
      if (decided) trail.value.splice(trailAt, 0, decided)
      tally(entry.decision, 1)
      retrace()
      cursor.value = cursorBefore
      history.value.push(entry)
      onRefused(err)
    }
  }

  function forget(channelId: number) {
    history.value = history.value.filter((h) => h.channel.id !== channelId)
  }

  async function reset(only: Decision | null) {
    try {
      await unwrap(
        api.POST('/api/decisions/reset', { body: { only, kind: kind.value, role: role.value } }),
      )
      history.value = []
      await load()
    } catch (err) {
      report(err)
    }
  }

  /** Another account took over: nothing of the last one's deck stays, and no late answer lands in this one. */
  function clear() {
    writes.forget()
    queue.value = []
    trail.value = []
    cursor.value = null
    history.value = []
    loaded.value = false
    returning.value = null
    moving.value = false
    admins.clear()
    prefetch.forget()
  }

  return {
    kind,
    role,
    prefs,
    items,
    trail,
    cursor,
    rewinding,
    history,
    counts,
    loaded,
    loading,
    returning,
    moving,
    applyRunning,
    chipsInFlight,
    landed,
    current,
    decided,
    eta,
    position,
    load,
    settled: writes.settled,
    setKind: view.setKind,
    setRole: view.setRole,
    setArchive: view.setArchive,
    setPrefs: view.setPrefs,
    setSort: view.setSort,
    toggleReverse: view.toggleReverse,
    decide,
    undo,
    stepBack,
    stepForward,
    jumpTo,
    toEnd,
    bringToTop,
    forget,
    reset,
    clear,
  }
})
