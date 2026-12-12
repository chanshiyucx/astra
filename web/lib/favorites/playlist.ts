import type { FavoriteSpot } from '../progress/model.ts'
import type { Sentence } from '../schema.ts'
import type { FavoriteLesson } from './model.ts'

export type FavoriteItem = {
  lesson: FavoriteLesson
  sentence: Sentence
  start: number
  end: number
  starts: number[]
  words: number[]
}

export type FavoriteSection = {
  lesson: FavoriteLesson
  start: number
}

export function favoriteGroupId(lesson: string): string {
  return `favorites-${lesson}`
}

export function spotOf(item: FavoriteItem): FavoriteSpot {
  return {
    lesson: item.lesson.id,
    sentence: item.sentence.id,
    text: item.sentence.text,
  }
}

export function findSpot(
  items: FavoriteItem[],
  spot: FavoriteSpot | null,
): number | null {
  if (!spot) {
    return null
  }
  const at = (match: (it: FavoriteItem) => boolean) => {
    const i = items.findIndex(match)
    return i < 0 ? null : i
  }
  return (
    at(
      (it) =>
        it.lesson.id === spot.lesson &&
        it.sentence.id === spot.sentence &&
        it.sentence.text === spot.text,
    ) ??
    at(
      (it) => it.lesson.id === spot.lesson && it.sentence.text === spot.text,
    ) ??
    at(
      (it) =>
        it.lesson.id > spot.lesson ||
        (it.lesson.id === spot.lesson && it.sentence.id > spot.sentence),
    )
  )
}

export function startingPlace(
  items: FavoriteItem[],
  {
    lesson,
    favorites,
  }: { lesson: string | null; favorites: FavoriteSpot | null },
): number | null {
  const spot = findSpot(items, favorites)
  const first = items.findIndex((it) => it.lesson.id === lesson)
  if (first < 0) {
    return spot
  }
  return spot !== null && items[spot].lesson.id === lesson ? spot : first
}

// Keep playback state across refreshes unless the tracks or their timing changed.
export function playlistSignature(groups: FavoriteLesson[]): string {
  return groups
    .map(({ id, audio, sentences }) => {
      const tracks = sentences.map((s) => `${s.id}:${s.start}-${s.end}`)
      return `${id}:${audio}:${tracks.join(',')}`
    })
    .join('|')
}

function toFavoriteItem(
  lesson: FavoriteLesson,
  sentence: Sentence,
): FavoriteItem {
  const timed = sentence.words.flatMap((w, i) =>
    w.start === null ? [] : [{ start: w.start, end: w.end, i }],
  )
  return {
    lesson,
    sentence,
    start: sentence.start ?? timed[0]?.start ?? 0,
    end: sentence.end ?? timed.at(-1)?.end ?? sentence.start ?? 0,
    starts: timed.map((w) => w.start),
    words: timed.map((w) => w.i),
  }
}

export function buildPlaylist(groups: FavoriteLesson[]): {
  items: FavoriteItem[]
  sections: FavoriteSection[]
} {
  const items: FavoriteItem[] = []
  const sections: FavoriteSection[] = groups.map((lesson) => {
    const start = items.length
    for (const sentence of lesson.sentences) {
      items.push(toFavoriteItem(lesson, sentence))
    }
    return { lesson, start }
  })
  return { items, sections }
}
