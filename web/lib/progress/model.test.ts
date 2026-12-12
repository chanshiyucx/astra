import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  fromV1,
  MAX_LESSONS,
  mergeProgress,
  NO_PROGRESS,
  progressDataSchema,
  type ProgressData,
} from './model.ts'

const phone: ProgressData = {
  lesson: { id: 'l2', at: 200 },
  lessons: { l1: { ms: 1000, at: 100 }, l2: { ms: 9000, at: 200 } },
  favorites: { spot: { lesson: 'l1', sentence: 3, text: 'Hi.' }, at: 50 },
}

const laptop: ProgressData = {
  lesson: { id: 'l1', at: 150 },
  lessons: { l1: { ms: 4000, at: 150 }, l3: { ms: 500, at: 10 } },
  favorites: { spot: null, at: 60 },
}

describe('mergeProgress', () => {
  it('keeps whichever side changed each part last', () => {
    assert.deepEqual(mergeProgress(phone, laptop), {
      lesson: { id: 'l2', at: 200 },
      lessons: {
        l1: { ms: 4000, at: 150 },
        l2: { ms: 9000, at: 200 },
        l3: { ms: 500, at: 10 },
      },
      favorites: { spot: null, at: 60 },
    })
  })

  it('agrees whatever the order, and repeating changes nothing', () => {
    const merged = mergeProgress(phone, laptop)
    assert.deepEqual(mergeProgress(laptop, phone), merged)
    const repeated = mergeProgress(merged, laptop)
    assert.deepEqual(repeated, merged)
    assert.equal(repeated.lessons, merged.lessons)
    assert.deepEqual(mergeProgress(NO_PROGRESS, merged), merged)
  })

  it('resolves equal timestamps consistently, including a finished playlist', () => {
    const a = fromV1({
      lesson: 'a',
      lessons: { a: { ms: 500, at: 20 } },
      favorites: { lesson: 'a', sentence: 1, text: 'Hello' },
    })
    const b = fromV1({
      lesson: 'b',
      lessons: { a: { ms: 300, at: 30 } },
      favorites: { lesson: 'b', sentence: 2, text: 'Bye' },
    })
    const done = { ...NO_PROGRESS, favorites: { spot: null, at: 0 } }
    const merged = mergeProgress(a, b)
    assert.deepEqual(merged, mergeProgress(b, a))
    assert.deepEqual(mergeProgress(merged, done), mergeProgress(done, merged))
    assert.deepEqual(mergeProgress(merged, a), merged)
  })

  it('keeps the same 100 lessons when all timestamps tie', () => {
    const batch = (prefix: string) => ({
      ...NO_PROGRESS,
      lessons: Object.fromEntries(
        Array.from({ length: 60 }, (_, i) => [prefix + i, { ms: i, at: 0 }]),
      ),
    })
    const a = batch('a')
    const b = batch('b')
    assert.deepEqual(mergeProgress(a, b), mergeProgress(b, a))
  })

  it('forgets the least recently read lessons past the limit', () => {
    const lessons = Object.fromEntries(
      Array.from({ length: MAX_LESSONS + 5 }, (_, i) => [
        `l${i}`,
        { ms: 1, at: i },
      ]),
    )
    const merged = mergeProgress(NO_PROGRESS, { ...NO_PROGRESS, lessons })
    assert.equal(Object.keys(merged.lessons).length, MAX_LESSONS)
    assert.ok(!('l4' in merged.lessons))
    assert.ok('l5' in merged.lessons)
  })
})

describe('fromV1', () => {
  it('keeps old progress but lets any synced change win', () => {
    const old = fromV1({
      lesson: 'l9',
      lessons: { l9: { ms: 300, at: 5 }, l1: { ms: 9000, at: 500 } },
      favorites: { lesson: 'l9', sentence: 1, text: 'Yes.' },
    })
    assert.deepEqual(old.lesson, { id: 'l9', at: 0 })
    assert.deepEqual(old.lessons.l9, { ms: 300, at: 0 })
    assert.equal(old.favorites?.at, 0)
    assert.deepEqual(mergeProgress(old, phone).lessons.l1, phone.lessons.l1)
    assert.equal(mergeProgress(old, phone).lesson?.id, 'l2')
    assert.equal(mergeProgress(old, NO_PROGRESS).lesson?.id, 'l9')
    assert.ok(progressDataSchema.safeParse(old).success)
  })
})
