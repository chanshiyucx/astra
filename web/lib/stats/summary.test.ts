import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  durationParts,
  formatDuration,
  formatHourRange,
  monthOf,
} from './summary.ts'

describe('stats summary formatting', () => {
  it('reads the zero-based month of a day key', () => {
    assert.equal(monthOf('2026-01-31'), 0)
    assert.equal(monthOf('2026-12-01'), 11)
  })

  it('formats an hour of the day as a range', () => {
    assert.equal(formatHourRange(0), '00:00–01:00')
    assert.equal(formatHourRange(9), '09:00–10:00')
    assert.equal(formatHourRange(23), '23:00–24:00')
  })

  it('splits and formats durations consistently', () => {
    assert.deepEqual(durationParts(0), [{ value: 0, unit: 'min' }])
    assert.deepEqual(durationParts(500), [{ value: 1, unit: 'sec' }])
    assert.deepEqual(durationParts(45_000), [{ value: 45, unit: 'sec' }])
    assert.deepEqual(durationParts(90 * 60_000), [
      { value: 1, unit: 'hr' },
      { value: 30, unit: 'min' },
    ])
    assert.deepEqual(durationParts(120 * 60_000), [{ value: 2, unit: 'hr' }])
    assert.equal(formatDuration(90 * 60_000), '1 hr 30 min')
    assert.equal(formatDuration(120 * 60_000), '2 hr')
  })
})
