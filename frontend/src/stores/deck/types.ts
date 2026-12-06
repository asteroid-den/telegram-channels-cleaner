import type { Channel, Decision } from '@/api/types'

/** What a decision may carry besides itself: who gets the chat on a transfer. */
export interface DecisionExtra {
  successor_id?: number
}

export interface HistoryEntry {
  channel: Channel
  decision: Decision
  /** Set when an earlier decision was changed while rewinding: what it was before. */
  previous?: Decision
  /** Position of that decision in the trail. */
  index?: number
}
