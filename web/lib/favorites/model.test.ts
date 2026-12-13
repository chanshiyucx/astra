import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { placeRecords } from '../sentence-records.ts'
import type { VersionedStore } from '../versioned.ts'
import {
  applyChange,
  commitFavoriteChange,
  NO_FAVORITES,
  toggleChange,
  type Favorites,
} from './model.ts'

const AT = '2026-01-01T00:00:00Z'

describe('applyChange', () => {
  it('files a sentence named twice once, with the last text', () => {
    const next = applyChange(
      NO_FAVORITES,
      {
        lesson: 'l1',
        on: true,
        sentences: [
          { sentence: 5, text: 'old' },
          { sentence: 2, text: 'two' },
          { sentence: 5, text: 'new' },
        ],
      },
      AT,
    )
    assert.deepEqual(
      next.lessons.l1.map((f) => [f.sentence, f.text]),
      [
        [2, 'two'],
        [5, 'new'],
      ],
    )
  })

  it('drops a lesson once its last favorite is removed', () => {
    const one = applyChange(
      NO_FAVORITES,
      { lesson: 'l1', on: true, sentences: [{ sentence: 1, text: 'a' }] },
      AT,
    )
    const none = applyChange(
      one,
      { lesson: 'l1', on: false, sentences: [{ sentence: 1, text: 'a' }] },
      AT,
    )
    assert.equal('l1' in none.lessons, false)
  })
})

describe('placeRecords', () => {
  it('keeps moved and unmatched favorites when a new sentence reuses an id', () => {
    const original: Favorites = {
      schema: 1,
      lessons: { l1: [{ sentence: 1, text: 'A', at: AT }] },
    }
    const sentences = [
      { id: 1, text: 'B' },
      { id: 2, text: 'A' },
    ]
    const added = applyChange(
      original,
      toggleChange('l1', original.lessons.l1, sentences, [1]),
      AT,
    )
    assert.deepEqual(
      [...placeRecords(added.lessons.l1, sentences).keys()].sort(),
      [1, 2],
    )
    const removed = applyChange(
      added,
      toggleChange('l1', added.lessons.l1, sentences, [2]),
      AT,
    )
    assert.deepEqual(removed.lessons.l1, [{ sentence: 1, text: 'B', at: AT }])
    assert.deepEqual(
      applyChange(
        added,
        toggleChange('l1', added.lessons.l1, sentences, [1]),
        AT,
      ),
      original,
    )
  })

  it('finds a favorite by its text when the sentence ids moved', () => {
    const placed = placeRecords(
      [{ sentence: 1, text: 'b', at: AT }],
      [
        { id: 1, text: 'a' },
        { id: 2, text: 'b' },
      ],
    )
    assert.deepEqual([...placed.keys()], [2])
  })
})

describe('toggleChange', () => {
  const sentences = [
    { id: 1, text: 'a' },
    { id: 2, text: 'b' },
  ]

  it('auto-favoriting after a slow explanation never toggles off a manual favorite', () => {
    const stored = [{ sentence: 1, text: 'a', at: AT }]
    assert.deepEqual(toggleChange('l1', stored, sentences, [1], 'add'), {
      lesson: 'l1',
      on: true,
      sentences: [],
    })
    assert.deepEqual(toggleChange('l1', [], sentences, [1], 'add').sentences, [
      { sentence: 1, text: 'a' },
    ])
  })

  it('adds the missing ones unless all are favorites, then removes them', () => {
    const stored = [{ sentence: 1, text: 'a', at: AT }]
    assert.deepEqual(toggleChange('l1', stored, sentences, [1, 2]), {
      lesson: 'l1',
      on: true,
      sentences: [{ sentence: 2, text: 'b' }],
    })
    assert.deepEqual(toggleChange('l1', stored, sentences, [1]), {
      lesson: 'l1',
      on: false,
      sentences: [{ sentence: 1, text: 'a' }],
    })
  })
})

describe('commitFavoriteChange', () => {
  it('retries stale version conflicts and preserves concurrent edits', async () => {
    let version = 1
    let data: Favorites = NO_FAVORITES
    let conflictsLeft = 2
    const waits: number[] = []

    const store: VersionedStore<Favorites> = {
      async read() {
        return { value: data, version: String(version) }
      },
      async write(next, expected) {
        if (conflictsLeft > 0) {
          conflictsLeft -= 1
          version += 1
          data = applyChange(
            data,
            {
              lesson: 'other',
              on: true,
              sentences: [{ sentence: version, text: `v${version}` }],
            },
            AT,
          )
          return false
        }
        if (expected !== String(version)) {
          return false
        }
        version += 1
        data = next
        return true
      },
    }

    const saved = await commitFavoriteChange(
      store,
      { lesson: 'l1', on: true, sentences: [{ sentence: 3, text: 'hello' }] },
      {
        now: () => AT,
        wait: async (attempt) => {
          waits.push(attempt)
        },
      },
    )

    assert.deepEqual(waits, [1, 2])
    assert.ok(saved)
    assert.deepEqual(saved.lessons.l1, [{ sentence: 3, text: 'hello', at: AT }])
    assert.equal(saved.lessons.other.length, 2)
  })

  it('returns null once retry attempts are exhausted', async () => {
    const store: VersionedStore<Favorites> = {
      async read() {
        return { value: NO_FAVORITES, version: 'v1' }
      },
      async write() {
        return false
      },
    }

    const saved = await commitFavoriteChange(
      store,
      { lesson: 'l1', on: true, sentences: [{ sentence: 1, text: 'a' }] },
      { attempts: 3, now: () => AT, wait: async () => {} },
    )
    assert.equal(saved, null)
  })
})
