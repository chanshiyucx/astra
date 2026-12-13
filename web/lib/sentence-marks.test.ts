import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { groupMarks, nextInGroup, type SentenceMark } from './sentence-marks.ts'

const mark = (id: number, start: number, explained = false): SentenceMark => ({
  id,
  start,
  text: `s${id}`,
  explained,
})

describe('groupMarks', () => {
  it('joins marks closer than the gap to the group’s first mark', () => {
    // 1000 px track over 1000 ms: 1 ms is 1 px.
    const groups = groupMarks(
      [mark(3, 30), mark(1, 0), mark(2, 10, true), mark(4, 100)],
      1000,
      1000,
      16,
    )
    assert.deepEqual(
      groups.map((g) => [g.marks.map((m) => m.id), g.at, g.explained]),
      [
        [[1, 2], 0, true],
        [[3], 0.03, false],
        [[4], 0.1, false],
      ],
    )
  })

  it('does not chain a long run of close marks into one group', () => {
    const groups = groupMarks(
      [0, 10, 20, 30, 40].map((ms, i) => mark(i, ms)),
      1000,
      1000,
      16,
    )
    assert.deepEqual(
      groups.map((g) => g.marks.map((m) => m.id)),
      [[0, 1], [2, 3], [4]],
    )
  })

  it('keeps every mark apart until the track has a positive height', () => {
    assert.equal(groupMarks([mark(1, 0), mark(2, 1)], 1000, null, 16).length, 2)
    assert.equal(groupMarks([mark(1, 0), mark(2, 1)], 1000, 0, 16).length, 2)
  })

  it('returns nothing without a duration', () => {
    assert.deepEqual(groupMarks([mark(1, 0)], 0, 500, 16), [])
  })
})

describe('nextInGroup', () => {
  const group = groupMarks(
    [mark(1, 0), mark(2, 1), mark(3, 2)],
    1000,
    100,
    16,
  )[0]

  it('starts at the first mark', () => {
    assert.equal(nextInGroup(group, 99).id, 1)
  })

  it('moves past the current sentence and wraps', () => {
    assert.equal(nextInGroup(group, 1).id, 2)
    assert.equal(nextInGroup(group, 3).id, 1)
  })
})
