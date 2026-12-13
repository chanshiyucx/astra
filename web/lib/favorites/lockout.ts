import { z } from 'zod'
import { readLocal, watchLocal, writeLocal } from '../storage.ts'

const STORAGE_KEY = 'astra.favorites-lockout'
export const LOCKOUT_THRESHOLD = 3
export const BASE_LOCKOUT_MS = 30_000
export const MAX_LOCKOUT_MS = 5 * 60_000

export type LockoutRecord = {
  failedAttempts: number
  lockoutCount: number
  lockedUntil: number
  durationMs: number
}

export type TokenLockout = { lockedUntil: number; durationMs: number }

export const EMPTY_LOCKOUT: LockoutRecord = {
  failedAttempts: 0,
  lockoutCount: 0,
  lockedUntil: 0,
  durationMs: 0,
}

export function advanceLockoutRecord(
  record: LockoutRecord,
  now: number,
): LockoutRecord {
  const failedAttempts = record.failedAttempts + 1
  if (failedAttempts < LOCKOUT_THRESHOLD) {
    return { ...record, failedAttempts }
  }
  const durationMs = Math.min(
    BASE_LOCKOUT_MS * 2 ** record.lockoutCount,
    MAX_LOCKOUT_MS,
  )
  return {
    failedAttempts: 0,
    lockoutCount: record.lockoutCount + 1,
    lockedUntil: now + durationMs,
    durationMs,
  }
}

export function activeLockout(
  record: LockoutRecord,
  now: number,
): TokenLockout | null {
  return record.lockedUntil > now
    ? { lockedUntil: record.lockedUntil, durationMs: record.durationMs }
    : null
}

const listeners = new Set<() => void>()
let cachedRaw: string | null = null
let cachedLockout: TokenLockout | null = null

const lockoutRecordSchema = z
  .object({
    failedAttempts: z.number(),
    lockoutCount: z.number(),
    lockedUntil: z.number(),
    durationMs: z.number(),
  })
  .partial()

function readRecord(raw = readLocal(STORAGE_KEY)): LockoutRecord {
  if (!raw) return EMPTY_LOCKOUT
  try {
    const parsed = lockoutRecordSchema.safeParse(JSON.parse(raw))
    return parsed.success ? { ...EMPTY_LOCKOUT, ...parsed.data } : EMPTY_LOCKOUT
  } catch {
    return EMPTY_LOCKOUT
  }
}

function writeRecord(record: LockoutRecord | null) {
  writeLocal(STORAGE_KEY, record && JSON.stringify(record))
  listeners.forEach((listener) => listener())
}

export function subscribeLockout(listener: () => void) {
  listeners.add(listener)
  const unwatch = watchLocal(STORAGE_KEY, listener)
  return () => {
    listeners.delete(listener)
    unwatch()
  }
}

export function getLockout(): TokenLockout | null {
  const raw = readLocal(STORAGE_KEY)
  const now = Date.now()
  // useSyncExternalStore requires a stable snapshot.
  if (raw !== cachedRaw) {
    cachedRaw = raw
    cachedLockout = activeLockout(readRecord(raw), now)
  } else if (cachedLockout && cachedLockout.lockedUntil <= now) {
    cachedLockout = null
  }
  return cachedLockout
}

export function getLockoutOnServer(): TokenLockout | null {
  return null
}

export function recordFailedToken() {
  writeRecord(advanceLockoutRecord(readRecord(), Date.now()))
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
