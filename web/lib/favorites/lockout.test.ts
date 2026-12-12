import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  activeLockout,
  advanceLockoutRecord,
  BASE_LOCKOUT_MS,
  EMPTY_LOCKOUT,
  LOCKOUT_THRESHOLD,
  MAX_LOCKOUT_MS,
} from './lockout.ts'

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
