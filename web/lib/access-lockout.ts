import { z } from 'zod'
import { readLocal, watchLocal, writeLocal } from './storage.ts'

// Keep the original key so active lockouts survive across deploys.
const STORAGE_KEY = 'astra.favorites-lockout'
export const LOCKOUT_THRESHOLD = 3
export const BASE_LOCKOUT_MS = 30_000
export const MAX_LOCKOUT_MS = 5 * 60_000

type LockoutRecord = {
  failedAttempts: number
  lockoutCount: number
  lockedUntil: number
  durationMs: number
}

type TokenLockout = { lockedUntil: number; durationMs: number }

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
let unwatchLockout: (() => void) | null = null
// Set when storage may have changed since `cachedRaw` was read.
let stale = true
let cachedRaw: string | null = null
let cachedLockout: TokenLockout | null = null
// In-memory fallback so lockout still engages when the browser denies storage.
let unsaved: LockoutRecord | null = null

const lockoutRecordSchema = z
  .object({
    failedAttempts: z.number(),
    lockoutCount: z.number(),
    lockedUntil: z.number(),
    durationMs: z.number(),
  })
  .partial()

function parseRecord(raw: string | null): LockoutRecord {
  if (!raw) return EMPTY_LOCKOUT
  try {
    const parsed = lockoutRecordSchema.safeParse(JSON.parse(raw))
    return parsed.success ? { ...EMPTY_LOCKOUT, ...parsed.data } : EMPTY_LOCKOUT
  } catch {
    return EMPTY_LOCKOUT
  }
}

function readRecord(): LockoutRecord {
  return unsaved ?? parseRecord(readLocal(STORAGE_KEY))
}

function notify() {
  for (const listener of [...listeners]) listener()
}

function writeRecord(record: LockoutRecord | null) {
  const raw = record && JSON.stringify(record)
  unsaved = writeLocal(STORAGE_KEY, raw) ? null : record
  stale = false
  cachedRaw = raw
  cachedLockout = record && activeLockout(record, Date.now())
  notify()
}

function invalidate() {
  stale = true
  unsaved = null
  notify()
}

export function subscribeLockout(listener: () => void) {
  if (listeners.size === 0) {
    // Storage events were not watched while nothing was subscribed.
    stale = true
    unwatchLockout = watchLocal(STORAGE_KEY, invalidate)
  }
  listeners.add(listener)
  return () => {
    if (!listeners.delete(listener)) return
    if (listeners.size === 0) {
      unwatchLockout?.()
      unwatchLockout = null
    }
  }
}

/** A stable snapshot for useSyncExternalStore that reads storage only after it changed. */
export function getLockout(): TokenLockout | null {
  const now = Date.now()
  if (stale && !unsaved) {
    stale = false
    const raw = readLocal(STORAGE_KEY)
    if (raw !== cachedRaw) {
      cachedRaw = raw
      cachedLockout = activeLockout(parseRecord(raw), now)
      return cachedLockout
    }
  }
  if (cachedLockout && cachedLockout.lockedUntil <= now) cachedLockout = null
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
