import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { formatHourRange, monthOf } from './summary.ts'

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
})
