/** Where the writes stood when a read started: whether its answer still holds once it comes. */
export interface Mark {
  generation: number
  wrote: number
}

/**
 * Decisions and undos reach the server one at a time, in the order made: an undo can't overtake the decision it
 * takes back, and the last answer of a burst counts every decision in it. Meanwhile the deck moves locally.
 */
export function useWrites() {
  /**
   * Bumped by `forget()` (another account took over): an answer to a request made before it is the last account's,
   * and must not land in the deck of the new one.
   */
  let generation = 0
  let chain: Promise<unknown> = Promise.resolve()
  /** Writes on their way. */
  let writing = 0
  /** Writes started so far: a list read while one was sent is older than the deck on screen. */
  let wrote = 0

  /**
   * Sends after every write before it. `last`: called with the answer, or on a refusal, only for the last write of
   * a burst and still of this account; an earlier answer knows nothing of the writes queued behind it.
   */
  async function write<T>(
    send: () => Promise<T>,
    last: { answered: (res: T) => void; refused: () => void },
  ): Promise<T> {
    const asked = generation
    writing += 1
    wrote += 1
    const turn = chain.then(send)
    chain = turn.catch(() => undefined)
    try {
      const res = await turn
      if (writing === 1 && asked === generation) last.answered(res)
      return res
    } catch (err) {
      if (writing === 1 && asked === generation) last.refused()
      throw err
    } finally {
      writing -= 1
    }
  }

  /**
   * Once every write sent so far has its answer, those made while waiting included: a list read before then may not
   * have them (a reload, the review screen opened right after a swipe).
   */
  async function settled() {
    let waited: Promise<unknown>
    do {
      waited = chain
      await waited
    } while (waited !== chain)
  }

  const mark = (): Mark => ({ generation, wrote })
  /** Another account took over since: the answer is the last one's. */
  const stale = (m: Mark) => m.generation !== generation
  /** A write was made since (or is on its way): a list read meanwhile may not have it. */
  const overtaken = (m: Mark) => m.wrote !== wrote || writing > 0

  function forget() {
    generation += 1
  }

  return { write, settled, mark, stale, overtaken, forget }
}
