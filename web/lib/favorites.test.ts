import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  applyChange,
  NO_FAVORITES,
  placeFavorites,
  toggleChange,
} from './favorites.ts'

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

describe('placeFavorites', () => {
  it('finds a favorite by its text when the sentence ids moved', () => {
    const placed = placeFavorites(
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
