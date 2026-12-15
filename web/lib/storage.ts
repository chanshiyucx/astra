/** A stored string, or null when it is missing or storage is denied. */
export function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** Stores `value`, or removes the key for null; returns false if storage is unavailable. */
export function writeLocal(key: string, value: string | null): boolean {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
    return true
  } catch {
    return false
  }
}

/** Every stored key, or none when storage is denied. */
export function localKeys(): string[] {
  try {
    return Array.from(
      { length: localStorage.length },
      (_, i) => localStorage.key(i) ?? '',
    )
  } catch {
    return []
  }
}

const storageWatchers = new Map<string, Set<() => void>>()

function handleStorageEvent(event: StorageEvent) {
  if (event.key === null) {
    for (const callbacks of storageWatchers.values()) {
      for (const onChange of [...callbacks]) onChange()
    }
    return
  }
  const callbacks = storageWatchers.get(event.key)
  if (!callbacks) return
  for (const onChange of [...callbacks]) onChange()
}

/** Calls `onChange` when another tab changes `key` or clears storage. */
export function watchLocal(key: string, onChange: () => void): () => void {
  if (storageWatchers.size === 0) {
    window.addEventListener('storage', handleStorageEvent)
  }
  let callbacks = storageWatchers.get(key)
  if (!callbacks) {
    callbacks = new Set()
    storageWatchers.set(key, callbacks)
  }
  callbacks.add(onChange)
  let active = true
  return () => {
    if (!active) return
    active = false
    callbacks.delete(onChange)
    if (callbacks.size === 0 && storageWatchers.get(key) === callbacks) {
      storageWatchers.delete(key)
      if (storageWatchers.size === 0) {
        window.removeEventListener('storage', handleStorageEvent)
      }
    }
  }
}
