import type { Favorites } from './favorites/model.ts'
import { readLocal, watchLocal, writeLocal } from './storage.ts'

// Keep the original key so returning readers do not have to sign in again.
const TOKEN_KEY = 'astra.favorites-token'

type Session = {
  id: number
  token: string
  // Reuse the response that verified the token instead of fetching twice.
  initialFavorites?: Favorites
}

let nextId = 0
let session: Session | null | undefined
const listeners = new Set<() => void>()

function readSession(): Session | null {
  const token = readLocal(TOKEN_KEY)
  return token ? { id: ++nextId, token } : null
}

export function getSession() {
  if (session === undefined) session = readSession()
  return session
}

function publish(next: Session | null) {
  session = next
  for (const notify of [...listeners]) notify()
}

/** The session still works in this tab when storage is disabled. */
export function startSession(token: string, initialFavorites?: Favorites) {
  writeLocal(TOKEN_KEY, token)
  publish({ id: ++nextId, token, initialFavorites })
}

export function expireSession(rejected: Session) {
  if (rejected !== session) return
  // Another tab may have signed in before its storage event arrives.
  if (readLocal(TOKEN_KEY) === rejected.token) writeLocal(TOKEN_KEY, null)
  publish(null)
}

let unwatchToken: (() => void) | null = null

export function subscribeSession(notify: () => void) {
  if (listeners.size === 0) {
    unwatchToken = watchLocal(TOKEN_KEY, () => {
      const next = readSession()
      if (next?.token !== session?.token) publish(next)
    })
  }
  listeners.add(notify)
  return () => {
    if (!listeners.delete(notify)) return
    if (listeners.size === 0) {
      unwatchToken?.()
      unwatchToken = null
    }
  }
}
