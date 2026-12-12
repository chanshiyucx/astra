import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { FavoriteLesson } from './model.ts'
import {
  buildPlaylist,
  findSpot,
  playlistSignature,
  sameFavoriteLessons,
  spotOf,
  startingPlace,
} from './playlist.ts'

const makeLesson = (
  id: string,
  sentences: { id: number; text: string; start: number; end: number }[],
): FavoriteLesson => ({
  id,
  number: id.slice(0, 4),
  title: `Lesson ${id}`,
  audio: `https://example.com/${id}.mp3`,
  sentences: sentences.map((s) => ({
    id: s.id,
    paragraphId: 0,
    start: s.start,
    end: s.end,
    text: s.text,
    words: [
      {
        text: s.text,
        charStart: 0,
        charEnd: s.text.length,
        start: s.start,
        end: s.end,
      },
    ],
  })),
})

const groups: FavoriteLesson[] = [
  makeLesson('0001-intro', [
    { id: 2, text: 'Hello.', start: 1000, end: 2000 },
    { id: 5, text: 'Welcome.', start: 3000, end: 4000 },
  ]),
  makeLesson('0002-daily', [
    { id: 1, text: 'Wake up.', start: 500, end: 1500 },
    { id: 4, text: 'Drink coffee.', start: 2500, end: 3500 },
  ]),
]

describe('favorites playlist', () => {
  const { items, sections } = buildPlaylist(groups)

  it('builds flat items and section offsets', () => {
    assert.equal(items.length, 4)
    assert.deepEqual(
      sections.map((s) => [s.lesson.id, s.start]),
      [
        ['0001-intro', 0],
        ['0002-daily', 2],
      ],
    )
    assert.equal(playlistSignature(groups), '0001-intro:2,5|0002-daily:1,4')
  })

  it('locates a saved spot by exact match, moved text, or next remaining sentence', () => {
    assert.equal(findSpot(items, spotOf(items[1])), 1)
    assert.equal(
      findSpot(items, { lesson: '0001-intro', sentence: 99, text: 'Welcome.' }),
      1,
    )
    assert.equal(
      findSpot(items, { lesson: '0001-intro', sentence: 3, text: 'Removed.' }),
      1,
    )
    assert.equal(
      findSpot(items, { lesson: '0001-intro', sentence: 8, text: 'Removed.' }),
      2,
    )
    assert.equal(
      findSpot(items, { lesson: '0002-daily', sentence: 9, text: 'Removed.' }),
      null,
    )
  })

  it('applies sidebar tab switching rules in startingPlace', () => {
    const spotInSecond = spotOf(items[3])
    // Current lesson has favorites and saved spot is in it -> keep spot.
    assert.equal(
      startingPlace(items, { lesson: '0002-daily', favorites: spotInSecond }),
      3,
    )
    // Current lesson has favorites but saved spot is elsewhere -> first of current lesson.
    assert.equal(
      startingPlace(items, { lesson: '0001-intro', favorites: spotInSecond }),
      0,
    )
    // Current lesson has no favorites -> stay at saved spot.
    assert.equal(
      startingPlace(items, { lesson: '0003-empty', favorites: spotInSecond }),
      3,
    )
  })

  it('detects structural equality without JSON serialization', () => {
    const clone = structuredClone(groups)
    assert.equal(sameFavoriteLessons(groups, clone), true)
    clone[1].sentences[1].words[0].end = 3600
    assert.equal(sameFavoriteLessons(groups, clone), false)
  })
})
