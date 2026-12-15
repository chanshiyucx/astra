import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import {
  activeLockout,
  advanceLockoutRecord,
  BASE_LOCKOUT_MS,
  clearLockout,
  EMPTY_LOCKOUT,
  getLockout,
  LOCKOUT_THRESHOLD,
  MAX_LOCKOUT_MS,
  recordFailedToken,
  subscribeLockout,
} from './access-lockout.ts'

const key = 'astra.favorites-lockout'
const storage = new Map<string, string>()
const browser = new EventTarget()
Object.defineProperties(globalThis, {
  window: { configurable: true, value: browser },
  localStorage: {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  },
})

/** Writes as another tab would: storage changes, this tab's module does not. */
function writeFromOtherTab(record: typeof EMPTY_LOCKOUT, notify = false) {
  storage.set(key, JSON.stringify(record))
  if (notify)
    browser.dispatchEvent(Object.assign(new Event('storage'), { key }))
}

const locked = (now: number) => ({
  ...EMPTY_LOCKOUT,
  lockoutCount: 1,
  lockedUntil: now + BASE_LOCKOUT_MS,
  durationMs: BASE_LOCKOUT_MS,
})

describe('token lockout state transitions', () => {
  it('locks after reaching the failed-attempt threshold', () => {
    let record = EMPTY_LOCKOUT
    for (let i = 1; i < LOCKOUT_THRESHOLD; i++) {
      record = advanceLockoutRecord(record, 1000)
      assert.equal(record.failedAttempts, i)
      assert.equal(activeLockout(record, 1000), null)
    }

    record = advanceLockoutRecord(record, 1000)
    assert.equal(record.failedAttempts, 0)
    assert.equal(record.lockoutCount, 1)
    assert.deepEqual(activeLockout(record, 1000), {
      lockedUntil: 1000 + BASE_LOCKOUT_MS,
      durationMs: BASE_LOCKOUT_MS,
    })
    assert.equal(activeLockout(record, 1000 + BASE_LOCKOUT_MS), null)
  })

  it('doubles lockout duration on repeated lockouts up to the max cap', () => {
    const durations: number[] = []
    let record = EMPTY_LOCKOUT
    for (let round = 0; round < 6; round++) {
      for (let i = 0; i < LOCKOUT_THRESHOLD; i++) {
        record = advanceLockoutRecord(record, 10_000)
      }
      durations.push(record.durationMs)
    }

    assert.deepEqual(durations, [
      BASE_LOCKOUT_MS,
      BASE_LOCKOUT_MS * 2,
      BASE_LOCKOUT_MS * 4,
      BASE_LOCKOUT_MS * 8,
      MAX_LOCKOUT_MS,
      MAX_LOCKOUT_MS,
    ])
  })
})

describe('shared lockout store', () => {
  afterEach(() => {
    clearLockout()
    storage.clear()
  })

  it('rereads a lockout another tab stored while nothing was subscribed', () => {
    assert.equal(getLockout(), null)
    writeFromOtherTab(locked(Date.now()))
    const unsubscribe = subscribeLockout(() => {})
    try {
      assert.notEqual(getLockout(), null)
    } finally {
      unsubscribe()
    }
  })

  it('counts a failed attempt on top of the record another tab stored', () => {
    assert.equal(getLockout(), null)
    writeFromOtherTab({
      ...EMPTY_LOCKOUT,
      failedAttempts: LOCKOUT_THRESHOLD - 1,
    })
    recordFailedToken()
    assert.equal(getLockout()?.durationMs, BASE_LOCKOUT_MS)
  })

  it('keeps the same snapshot when a storage event changes nothing', () => {
    let notified = 0
    const unsubscribe = subscribeLockout(() => notified++)
    try {
      writeFromOtherTab(locked(Date.now()), true)
      const first = getLockout()
      assert.notEqual(first, null)
      writeFromOtherTab(JSON.parse(storage.get(key) ?? 'null'), true)
      assert.equal(getLockout(), first)
      assert.equal(notified, 2)
    } finally {
      unsubscribe()
    }
  })

  it('keeps counting in memory when the last saved record is still readable', (t) => {
    writeFromOtherTab({ ...EMPTY_LOCKOUT, failedAttempts: 1 })
    t.mock.method(localStorage, 'setItem', () => {
      throw new DOMException('Full', 'QuotaExceededError')
    })
    recordFailedToken()
    recordFailedToken()
    assert.equal(getLockout()?.durationMs, BASE_LOCKOUT_MS)
  })

  it('still locks out after repeated failures when storage is disabled', (t) => {
    t.mock.method(localStorage, 'setItem', () => {
      throw new Error('disabled')
    })
    for (let i = 0; i < LOCKOUT_THRESHOLD; i++) {
      recordFailedToken()
    }
    assert.equal(getLockout()?.durationMs, BASE_LOCKOUT_MS)
    assert.equal(storage.size, 0)
  })
})
