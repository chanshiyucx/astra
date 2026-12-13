import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  advancePass,
  applyDelta,
  heardSentences,
  mergeData,
  mergeIntervals,
  NO_DATA,
  NO_STATS,
  recordListening,
  splitBatch,
  statsDeltaSchema,
  statsSchema,
  type Interval,
} from './model.ts'
import { currentStreak, formatDuration, summarizeYear } from './summary.ts'

const at = (day: number, hour = 21) => new Date(2026, 11, day, hour, 10)

describe('mergeIntervals', () => {
  it('joins overlapping and nearly touching stretches', () => {
    assert.deepEqual(
      mergeIntervals([
        [5000, 9000],
        [0, 2000],
        [2100, 3000],
        [8000, 12000],
      ]),
      [
        [0, 3000],
        [5000, 12000],
      ],
    )
  })
})

describe('recordListening', () => {
  it('credits the day, the hour and the lesson', () => {
    let data = recordListening(NO_DATA, 'l1', [0, 4000], at(12))
    data = recordListening(data, 'l1', [4000, 10000], at(12))
    data = recordListening(data, 'l2', [0, 1000], at(12, 8))
    assert.deepEqual(data.days['2026-12-12'], {
      ms: 11000,
      hours: { 21: 10000, 8: 1000 },
    })
    assert.deepEqual(data.lessons.l1, {
      ms: 10000,
      heard: [[0, 10000]],
      passes: 0,
    })
  })

  it('ignores stretches that did not move forward', () => {
    assert.equal(recordListening(NO_DATA, 'l1', [5000, 5000], at(1)), NO_DATA)
  })
})

describe('applyDelta', () => {
  it('deduplicates across long offline retries and compacts sequential uploads', () => {
    const data = recordListening(NO_DATA, 'a', [0, 5000], at(1))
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
    const data = recordListening(NO_DATA, 'a', [0, 1000], at(1))
    const first = { id: crypto.randomUUID() + ':1', ...data }
    let stats = applyDelta(NO_STATS, first)
    for (let i = 0; i < 1000; i++)
      stats = applyDelta(stats, { id: crypto.randomUUID() + ':1', ...data })
    assert.equal(applyDelta(stats, first), stats)
  })

  it('counts an upload once when it is retried', () => {
    const delta = statsDeltaSchema.parse({
      id: 'a',
      ...recordListening(NO_DATA, 'l1', [0, 60000], at(12)),
    })
    const once = applyDelta(NO_STATS, delta)
    assert.equal(applyDelta(once, delta), once)
    assert.equal(once.days['2026-12-12'].ms, 60000)
    assert.deepEqual(once.applied, ['a'])
  })

  it('keeps the stored file readable however many stretches build up', () => {
    const scattered = (first: number): Interval[] =>
      Array.from({ length: 1500 }, (_, i) => [
        (first + i) * 1000,
        (first + i) * 1000 + 100,
      ])
    let stats = NO_STATS
    for (const [id, first] of [
      ['a', 0],
      ['b', 1500],
    ] as const) {
      const delta = statsDeltaSchema.parse({
        id,
        days: {},
        lessons: { l1: { ms: 150000, heard: scattered(first), passes: 0 } },
      })
      stats = applyDelta(stats, delta)
    }
    assert.equal(stats.lessons.l1.heard.length, 3000)
    assert.ok(statsSchema.safeParse(stats).success)
  })

  it('refuses an upload with too many stretches for one lesson', () => {
    const heard: Interval[] = Array.from({ length: 2001 }, (_, i) => [
      i * 1000,
      i * 1000 + 100,
    ])
    const delta = {
      id: 'a',
      days: {},
      lessons: { l1: { ms: 1, heard, passes: 0 } },
    }
    assert.equal(statsDeltaSchema.safeParse(delta).success, false)
    const [batch, rest] = splitBatch(delta)
    assert.ok(statsDeltaSchema.safeParse({ id: 'b', ...batch }).success)
    assert.deepEqual(mergeData(batch, rest).lessons, delta.lessons)
  })
})

describe('heardSentences', () => {
  it('handles sparse intervals and overlapping or reordered sentence spans', () => {
    assert.equal(
      heardSentences(
        [
          [0, 500],
          [1200, 1600],
          [2100, 2300],
        ],
        [
          { start: 1200, end: 1800 },
          { start: 0, end: 1000 },
          { start: 0, end: 1600 },
          { start: 2000, end: 2500 },
          { start: 0, end: 0 },
        ],
      ),
      3,
    )
  })
  it('counts sentences heard at least halfway', () => {
    const spans = [
      { start: 0, end: 1000 },
      { start: 1000, end: 2000 },
      { start: 2000, end: 3000 },
    ]
    assert.equal(heardSentences([[0, 1600]], spans), 2)
    assert.equal(heardSentences([[0, 1400]], spans), 1)
  })
})

describe('advancePass', () => {
  it('completes a pass at the end once most of the lesson was heard', () => {
    let pass = advancePass([], [0, 50000], 100000)
    assert.equal(pass.done, false)
    pass = advancePass(pass.current, [60000, 100000], 100000)
    assert.deepEqual(pass, { current: [], done: true })
  })

  it('does not count jumping to the end', () => {
    assert.equal(advancePass([], [95000, 100000], 100000).done, false)
  })
})

describe('summaries', () => {
  let data = NO_DATA
  for (const day of [1, 2, 3, 9, 10, 11]) {
    data = recordListening(data, 'l1', [0, day * 60000], at(day))
  }

  it('counts the current streak through yesterday until today has listening', () => {
    assert.equal(currentStreak(data, at(11)), 3)
    assert.equal(currentStreak(data, at(12)), 3)
    assert.equal(currentStreak(data, at(13)), 0)
  })

  it('sums the year by day, month and hour', () => {
    const year = summarizeYear(data, 2026, at(12))
    assert.equal(year.days.length, 365)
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
