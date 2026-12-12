// A per-browser cooldown for the token field, after the one in lumine's private album. It only
// deters guessing by hand; the server's pause on a wrong token (lib/favorites-store.ts) slows scripts.
const STORAGE_KEY = 'astra.favorites-lockout'
/** Misses in a row before the field locks. */
const LOCKOUT_THRESHOLD = 3
const BASE_LOCKOUT_MS = 30_000
const MAX_LOCKOUT_MS = 5 * 60_000

type LockoutRecord = {
  failedAttempts: number
  /** Lockouts so far; each one doubles the next, up to the cap. */
  lockoutCount: number
  /** Epoch milliseconds; 0 when not locked. */
  lockedUntil: number
  durationMs: number
}

export type TokenLockout = { lockedUntil: number; durationMs: number }

const EMPTY: LockoutRecord = {
  failedAttempts: 0,
  lockoutCount: 0,
  lockedUntil: 0,
  durationMs: 0,
}

const listeners = new Set<() => void>()
let cachedRaw: string | null = null
let cachedLockout: TokenLockout | null = null

function readRaw(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

function readRecord(raw = readRaw()): LockoutRecord {
  if (!raw) {
    return EMPTY
  }
  try {
    return { ...EMPTY, ...(JSON.parse(raw) as Partial<LockoutRecord>) }
  } catch {
    return EMPTY
  }
}

function writeRecord(record: LockoutRecord | null) {
  try {
    if (record) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(record))
    } else {
      localStorage.removeItem(STORAGE_KEY)
    }
  } catch {
    // Storage may be unavailable.
  }
  listeners.forEach((listener) => listener())
}

export function subscribeLockout(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

/** The lockout in force now, or null. */
export function getLockout(): TokenLockout | null {
  const raw = readRaw()
  // useSyncExternalStore needs the same object back until the stored value changes, or the
  // lockout runs out while it stays the same.
  if (raw !== cachedRaw) {
    const { lockedUntil, durationMs } = readRecord(raw)
    cachedRaw = raw
    cachedLockout =
      lockedUntil > Date.now() ? { lockedUntil, durationMs } : null
  } else if (cachedLockout && cachedLockout.lockedUntil <= Date.now()) {
    cachedLockout = null
  }
  return cachedLockout
}

export function getLockoutOnServer(): TokenLockout | null {
  return null
}

export function recordFailedToken() {
  const record = readRecord()
  const failedAttempts = record.failedAttempts + 1
  if (failedAttempts < LOCKOUT_THRESHOLD) {
    writeRecord({ ...record, failedAttempts })
    return
  }
  const durationMs = Math.min(
    BASE_LOCKOUT_MS * 2 ** record.lockoutCount,
    MAX_LOCKOUT_MS,
  )
  writeRecord({
    failedAttempts: 0,
    lockoutCount: record.lockoutCount + 1,
    lockedUntil: Date.now() + durationMs,
    durationMs,
  })
}

/** Ends a finished lockout but keeps its count, so the next one is longer. */
export function endLockout() {
  writeRecord({ ...readRecord(), lockedUntil: 0, durationMs: 0 })
}

export function clearLockout() {
  writeRecord(null)
}
