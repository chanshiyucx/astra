import type { Favorites } from './favorites/model.ts'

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
  try {
    const token = localStorage.getItem(TOKEN_KEY)
    return token ? { id: ++nextId, token } : null
  } catch {
    return null
  }
}

export function getSession() {
  if (session === undefined) session = readSession()
  return session
}

function publish(next: Session | null) {
  session = next
  listeners.forEach((notify) => notify())
}

export function startSession(token: string, initialFavorites: Favorites) {
  try {
    localStorage.setItem(TOKEN_KEY, token)
  } catch {
    // The session still works in this tab when storage is disabled.
  }
  publish({ id: ++nextId, token, initialFavorites })
}

export function expireSession(rejected: Session) {
  if (rejected !== session) return
  try {
    // Another tab may have signed in before its storage event arrives.
    if (localStorage.getItem(TOKEN_KEY) === rejected.token) {
      localStorage.removeItem(TOKEN_KEY)
    }
  } catch {
    // Clear the in-memory session even when storage is disabled.
  }
  publish(null)
}

export function subscribeSession(notify: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key !== null && event.key !== TOKEN_KEY) return
    const next = readSession()
    if (next?.token !== session?.token) publish(next)
  }
  listeners.add(notify)
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(notify)
    window.removeEventListener('storage', onStorage)
  }
}
