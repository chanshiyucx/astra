import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Sentence } from './schema.ts'
import { buildSpans, buildTimeline, formatTime, indexAt } from './timeline.ts'

const sentence = (
  id: number,
  start: number | null,
  end: number | null,
  words: { start: number | null; end: number | null }[],
): Sentence => ({
  id,
  paragraphId: 0,
  start,
  end,
  text: `s${id}`,
  words: words.map((w, i) => ({
    text: `w${i}`,
    charStart: i * 2,
    charEnd: i * 2 + 1,
    start: w.start,
    end: w.end,
  })),
})

describe('timeline helpers', () => {
  it('builds a start-sorted timeline skipping untimed words', () => {
    const timeline = buildTimeline([
      sentence(1, 500, 1500, [
        { start: null, end: null },
        { start: 1000, end: 1200 },
      ]),
      sentence(0, 100, 400, [{ start: 200, end: 350 }]),
    ])
    assert.deepEqual(timeline, [
      { start: 200, end: 350, sentence: 0, word: 0 },
      { start: 1000, end: 1200, sentence: 1, word: 1 },
    ])
  })

  it('builds sentence spans with fallback end times', () => {
    const spans = buildSpans([
      sentence(0, null, null, []),
      sentence(1, 100, null, []),
      sentence(2, 500, 900, []),
      sentence(3, 1000, null, []),
    ])
    assert.deepEqual(spans, [
      { id: 1, start: 100, end: 500 },
      { id: 2, start: 500, end: 900 },
      { id: 3, start: 1000, end: Infinity },
    ])
  })

  it('finds the last index at or before ms', () => {
    const starts = [100, 300, 300, 700]
    assert.equal(indexAt(starts, 50), -1)
    assert.equal(indexAt(starts, 100), 0)
    assert.equal(indexAt(starts, 299), 0)
    assert.equal(indexAt(starts, 300), 2)
    assert.equal(indexAt(starts, 999), 3)
    assert.equal(indexAt([], 100), -1)
  })

  it('formats finite and non-finite durations safely', () => {
    assert.equal(formatTime(0), '0:00')
    assert.equal(formatTime(65.9), '1:05')
    assert.equal(formatTime(-5), '0:00')
    assert.equal(formatTime(Number.NaN), '0:00')
    assert.equal(formatTime(Infinity), '0:00')
  })
})
