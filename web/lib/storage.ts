import { z } from 'zod'
import type { PersistStorage } from 'zustand/middleware'

/** A stored string, or null when it is missing or storage is denied. */
export function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** Stores `value`, or removes the key for null; a denied write is dropped. */
export function writeLocal(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // Storage may be disabled or full; callers keep working in memory.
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

const envelope = z.object({ version: z.int(), state: z.unknown() })

/** Keep Zustand usable when the browser denies storage or an old snapshot is corrupt. */
export function localSnapshot<T>(
  version: number,
  schema: z.ZodType<T>,
  {
    migrate,
    evictOnQuota,
  }: {
    migrate?: (state: unknown, version: number) => T
    evictOnQuota?: string
  } = {},
) {
  let readOnly = false
  return {
    getItem(key) {
      let raw: string | null = null
      try {
        raw = localStorage.getItem(key)
        readOnly = false
        if (raw === null) return null
        const saved = envelope.parse(JSON.parse(raw))
        if (saved.version > version) {
          // A downgraded tab must not overwrite data it cannot interpret.
          readOnly = true
          return null
        }
        const state =
          saved.version === version
            ? saved.state
            : migrate?.(saved.state, saved.version)
        return { state: schema.parse(state), version }
      } catch {
        // Never overwrite a snapshot we could not read.
        if (raw === null) readOnly = true
        else writeLocal(`${key}.invalid`, raw)
        return null
      }
    },
    setItem(key, value) {
      if (readOnly) return
      try {
        const raw = JSON.stringify(value)
        try {
          localStorage.setItem(key, raw)
        } catch (error) {
          if (
            !evictOnQuota ||
            !(error instanceof Error) ||
            error.name !== 'QuotaExceededError'
          )
            return
          // Free optional diagnostics before sacrificing unsent data.
          localStorage.removeItem(evictOnQuota)
          localStorage.setItem(key, raw)
        }
      } catch {
        /* Continue in memory. */
      }
    },
    removeItem(key) {
      if (!readOnly) writeLocal(key, null)
    },
  } satisfies PersistStorage<T>
}
