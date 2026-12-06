import { ref } from 'vue'

import { api, unwrap } from '@/api/client'
import type { ArchiveFilter, ChatKind, Prefs, RoleFilter, SortMode } from '@/api/types'

const KIND_KEY = 'cc.kind'
const ROLE_KEY = 'cc.role'

function readRole(): RoleFilter {
  try {
    return localStorage.getItem(ROLE_KEY) === 'managed' ? 'managed' : 'member'
  } catch {
    return 'member'
  }
}

function readKind(): ChatKind {
  try {
    return localStorage.getItem(KIND_KEY) === 'supergroup' ? 'supergroup' : 'channel'
  } catch {
    return 'channel'
  }
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* not critical */
  }
}

/**
 * Which deck is on screen and in what order: the kind and the user's role (this browser's), the sort and the archive
 * filter (the account's, kept on the server). `reload`: read the deck again; `leave`: the undo history and the rewind
 * position belong to the deck that was on screen.
 */
export function useDeckView(reload: () => Promise<void>, leave: () => void) {
  const kind = ref<ChatKind>(readKind())
  const role = ref<RoleFilter>(readRole())
  const prefs = ref<Prefs>({ sort: 'dead', reverse: false, archive: 'all' })

  /** The account's prefs; `stillWanted`: false when the answer came for an account that is gone. */
  async function loadPrefs(stillWanted: () => boolean) {
    try {
      const loaded = await unwrap(api.GET('/api/prefs'))
      if (stillWanted()) prefs.value = loaded
    } catch {
      /* defaults are fine */
    }
  }

  async function savePrefs(next: Prefs) {
    prefs.value = next
    try {
      await unwrap(api.PUT('/api/prefs', { body: next }))
    } catch {
      /* not critical */
    }
    await reload()
  }

  async function setKind(next: ChatKind) {
    if (next === kind.value) return
    kind.value = next
    remember(KIND_KEY, next)
    leave()
    await reload()
  }

  async function setRole(next: RoleFilter) {
    if (next === role.value) return
    role.value = next
    remember(ROLE_KEY, next)
    leave()
    await reload()
  }

  /** Several prefs at once (the settings menu's reset); one reload. */
  async function setPrefs(next: Prefs) {
    if (next.archive !== prefs.value.archive) leave()
    await savePrefs(next)
  }

  const setSort = (sort: SortMode) => savePrefs({ ...prefs.value, sort })

  async function setArchive(archive: ArchiveFilter) {
    if (archive === prefs.value.archive) return
    leave()
    await savePrefs({ ...prefs.value, archive })
  }

  const toggleReverse = () => savePrefs({ ...prefs.value, reverse: !prefs.value.reverse })

  return {
    kind,
    role,
    prefs,
    loadPrefs,
    setKind,
    setRole,
    setPrefs,
    setSort,
    setArchive,
    toggleReverse,
  }
}
