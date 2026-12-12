import type { FavoriteSpot } from '../progress.ts'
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

export function playlistSignature(groups: FavoriteLesson[]): string {
  return groups
    .map((g) => `${g.id}:${g.sentences.map((s) => s.id).join(',')}`)
    .join('|')
}

export function sameFavoriteLessons(
  a: FavoriteLesson[],
  b: FavoriteLesson[],
): boolean {
  if (a.length !== b.length) {
    return false
  }
  for (let i = 0; i < a.length; i++) {
    const la = a[i]
    const lb = b[i]
    if (
      la.id !== lb.id ||
      la.number !== lb.number ||
      la.title !== lb.title ||
      la.audio !== lb.audio ||
      la.sentences.length !== lb.sentences.length
    ) {
      return false
    }
    for (let j = 0; j < la.sentences.length; j++) {
      const sa = la.sentences[j]
      const sb = lb.sentences[j]
      if (
        sa.id !== sb.id ||
        sa.start !== sb.start ||
        sa.end !== sb.end ||
        sa.text !== sb.text ||
        sa.words.length !== sb.words.length
      ) {
        return false
      }
      for (let k = 0; k < sa.words.length; k++) {
        const wa = sa.words[k]
        const wb = sb.words[k]
        if (
          wa.start !== wb.start ||
          wa.end !== wb.end ||
          wa.charStart !== wb.charStart ||
          wa.charEnd !== wb.charEnd ||
          wa.text !== wb.text
        ) {
          return false
        }
      }
    }
  }
  return true
}

function toFavoriteItem(
  lesson: FavoriteLesson,
  sentence: Sentence,
): FavoriteItem {
  const timed = sentence.words.flatMap((w, i) =>
    w.start == null ? [] : [{ start: w.start, end: w.end, i }],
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
