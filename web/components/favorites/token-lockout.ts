const STORAGE_KEY = 'astra.favorites-lockout'
const LOCKOUT_THRESHOLD = 3
const BASE_LOCKOUT_MS = 30_000
const MAX_LOCKOUT_MS = 5 * 60_000

type LockoutRecord = {
  failedAttempts: number
  lockoutCount: number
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

export function getLockout(): TokenLockout | null {
  const raw = readRaw()
  // useSyncExternalStore requires a stable snapshot.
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

export function scheduleLockoutEnd(lockedUntil: number, onExpire: () => void) {
  const expire = () => {
    const remaining = lockedUntil - Date.now()
    if (remaining > 0) {
      timer = window.setTimeout(expire, remaining)
      return
    }
    const record = readRecord()
    if (record.lockedUntil === lockedUntil) {
      writeRecord({ ...record, lockedUntil: 0, durationMs: 0 })
      onExpire()
    }
  }
  let timer = window.setTimeout(expire, Math.max(0, lockedUntil - Date.now()))
  return () => window.clearTimeout(timer)
}

export function clearLockout() {
  writeRecord(null)
}
