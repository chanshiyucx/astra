import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  applyDelta,
  mergeData,
  NO_DATA,
  NO_STATS,
  recordListening,
  splitBatch,
  statsDeltaSchema,
} from './model.ts'
import { currentStreak, formatDuration, summarizeYear } from './summary.ts'

const at = (day: number, hour = 21) => new Date(2026, 11, day, hour, 10)

describe('recordListening', () => {
  it('credits the day, the hour and the lesson', () => {
    let data = recordListening(NO_DATA, 'l1', 4000, at(12))
    data = recordListening(data, 'l1', 6000, at(12))
    data = recordListening(data, 'l2', 1000, at(12, 8))
    assert.deepEqual(data.days['2026-12-12'], {
      ms: 11000,
      hours: { 21: 10000, 8: 1000 },
    })
    assert.deepEqual(data.lessons.l1, { ms: 10000 })
  })

  it('ignores stretches without any audio', () => {
    assert.equal(recordListening(NO_DATA, 'l1', 0, at(1)), NO_DATA)
  })
})

describe('applyDelta', () => {
  it('deduplicates across long offline retries and compacts sequential uploads', () => {
    const data = recordListening(NO_DATA, 'a', 5000, at(1))
    const stream = crypto.randomUUID()
    const first = { id: stream + ':1', ...data }
    const legacy = { id: 'old', ...data }
    let stats = applyDelta(applyDelta(NO_STATS, legacy), first)
    for (let i = 2; i <= 105; i++)
      stats = applyDelta(stats, { id: stream + ':' + i, ...data })
    assert.equal(applyDelta(stats, first), stats)
    assert.equal(applyDelta(stats, legacy), stats)
    assert.equal(stats.applied.length, 2)
    assert.equal(stats.lessons.a.ms, 106 * 5000)
  })

  it('still recognizes an offline retry after 1000 other pages upload', () => {
    const data = recordListening(NO_DATA, 'a', 1000, at(1))
    const first = { id: crypto.randomUUID() + ':1', ...data }
    let stats = applyDelta(NO_STATS, first)
    for (let i = 0; i < 1000; i++)
      stats = applyDelta(stats, { id: crypto.randomUUID() + ':1', ...data })
    assert.equal(applyDelta(stats, first), stats)
  })

  it('counts an upload once when it is retried', () => {
    const delta = statsDeltaSchema.parse({
      id: 'a',
      ...recordListening(NO_DATA, 'l1', 60000, at(12)),
    })
    const once = applyDelta(NO_STATS, delta)
    assert.equal(applyDelta(once, delta), once)
    assert.equal(once.days['2026-12-12'].ms, 60000)
    assert.deepEqual(once.applied, ['a'])
  })

  it('splits a history too long for one upload', () => {
    const lessons = Object.fromEntries(
      Array.from({ length: 501 }, (_, i) => [`l${i}`, { ms: 1000 }]),
    )
    const delta = { id: 'a', days: {}, lessons }
    assert.equal(statsDeltaSchema.safeParse(delta).success, false)
    const [batch, rest] = splitBatch(delta)
    assert.ok(statsDeltaSchema.safeParse({ id: 'b', ...batch }).success)
    assert.deepEqual(mergeData(batch, rest).lessons, lessons)
  })
})

describe('summaries', () => {
  let data = NO_DATA
  for (const day of [1, 2, 3, 9, 10, 11]) {
    data = recordListening(data, 'l1', day * 60000, at(day))
  }

  it('counts the current streak through yesterday until today has listening', () => {
    assert.equal(currentStreak(data, at(11)), 3)
    assert.equal(currentStreak(data, at(12)), 3)
    assert.equal(currentStreak(data, at(13)), 0)
  })

  it('sums the year by day, month and hour', () => {
    const year = summarizeYear(data, 2026, at(12))
    assert.equal(year.days.length, 365)
    assert.equal(year.days[0].label, 'Thu, Jan 1')
    assert.equal(year.days.at(-1)?.label, 'Thu, Dec 31')
    assert.equal(year.activeDays, 6)
    assert.equal(year.longest, 3)
    assert.equal(year.totalMs, 36 * 60000)
    assert.equal(year.months[11], 36 * 60000)
    assert.equal(year.hours[21], 36 * 60000)
    assert.equal(year.days.at(-1)?.future, true)
  })

  it('formats short listening sessions, minutes and hours', () => {
    assert.equal(formatDuration(0), '0 min')
    assert.equal(formatDuration(350), '1 sec')
    assert.equal(formatDuration(59999), '59 sec')
    assert.equal(formatDuration(3600000), '1 hr')
    assert.equal(formatDuration(25 * 60000), '25 min')
    assert.equal(formatDuration(125 * 60000), '2 hr 5 min')
  })
})
