import { z } from 'zod'
import type { Sentence } from '@/lib/content'

/** Text is kept alongside sentence id so favorites survive re-alignment. */
const favoriteSchema = z.object({
  sentence: z.int().nonnegative(),
  text: z.string().max(2000),
  at: z.string(),
})

export const favoritesSchema = z.object({
  schema: z.literal(1),
  lessons: z.record(z.string(), z.array(favoriteSchema)),
})

export const favoritesChangeSchema = z.object({
  lesson: z.string().min(1).max(200),
  sentences: z
    .array(favoriteSchema.pick({ sentence: true, text: true }))
    .min(1)
    .max(500),
  on: z.boolean(),
})

export type Favorite = z.infer<typeof favoriteSchema>
export type Favorites = z.infer<typeof favoritesSchema>
export type FavoritesChange = z.infer<typeof favoritesChangeSchema>

export const NO_FAVORITES: Favorites = { schema: 1, lessons: {} }

export function applyChange(
  favorites: Favorites,
  { lesson, sentences, on }: FavoritesChange,
  at: string,
): Favorites {
  const current = favorites.lessons[lesson] ?? []
  let next: Favorite[]
  if (on) {
    const added = new Map(sentences.map((s) => [s.sentence, { ...s, at }]))
    next = [
      ...current.filter((f) => !added.has(f.sentence)),
      ...added.values(),
    ].sort((a, b) => a.sentence - b.sentence)
  } else {
    const gone = new Set(sentences.map((s) => key(s)))
    next = current.filter((f) => !gone.has(key(f)))
  }
  const lessons = { ...favorites.lessons, [lesson]: next }
  if (next.length === 0) {
    delete lessons[lesson]
  }
  return { ...favorites, lessons }
}

function key(f: Pick<Favorite, 'sentence' | 'text'>): string {
  return `${f.sentence}\n${f.text}`
}

/** Match each favorite to its current sentence id (falling back to text after re-alignment). */
export function placeFavorites(
  favorites: Favorite[],
  sentences: { id: number; text: string }[],
): Map<number, Favorite> {
  const byId = new Map(sentences.map((s) => [s.id, s.text]))
  const placed = new Map<number, Favorite>()
  const moved: Favorite[] = []
  for (const f of favorites) {
    if (byId.get(f.sentence) === f.text) {
      placed.set(f.sentence, f)
    } else {
      moved.push(f)
    }
  }
  for (const f of moved) {
    const s = sentences.find((s) => s.text === f.text && !placed.has(s.id))
    if (s) {
      placed.set(s.id, f)
    }
  }
  return placed
}

export type FavoriteLesson = {
  id: string
  number: string | null
  title: string
  audio: string
  sentences: Sentence[]
}

/** Build a change to favorite `ids`, or remove them if all are already favorited. */
export function toggleChange(
  lesson: string,
  stored: Favorite[],
  sentences: { id: number; text: string }[],
  ids: number[],
): FavoritesChange {
  const current = placeFavorites(stored, sentences)
  const on = !ids.every((id) => current.has(id))
  const byId = new Map(sentences.map((s) => [s.id, s]))
  return {
    lesson,
    on,
    sentences: on
      ? ids
          .filter((id) => !current.has(id) && byId.has(id))
          .map((id) => ({ sentence: id, text: byId.get(id)!.text }))
      : ids.flatMap((id) => {
          const f = current.get(id)
          return f ? [{ sentence: f.sentence, text: f.text }] : []
        }),
  }
}
