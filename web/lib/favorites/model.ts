import { z } from 'zod'
import { sentenceSchema } from '../schema.ts'
import {
  commitWithRetry,
  type RetryOptions,
  type VersionedStore,
} from '../versioned.ts'

/** Text lets favorites survive re-alignment. */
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

export const favoriteLessonSchema = z.object({
  id: z.string(),
  number: z.string().nullable(),
  title: z.string(),
  audio: z.string(),
  sentences: z.array(sentenceSchema),
})

export const favoriteLessonsSchema = z.array(favoriteLessonSchema)

export type Favorite = z.infer<typeof favoriteSchema>
export type Favorites = z.infer<typeof favoritesSchema>
export type FavoritesChange = z.infer<typeof favoritesChangeSchema>
export type FavoriteLesson = z.infer<typeof favoriteLessonSchema>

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
    // A previous alignment may have used this id for a different sentence.
    const keys = new Set([...added.values()].map(recordKey))
    next = [
      ...current.filter((f) => !keys.has(recordKey(f))),
      ...added.values(),
    ].sort((a, b) => a.sentence - b.sentence)
  } else {
    const gone = new Set(sentences.map((s) => recordKey(s)))
    next = current.filter((f) => !gone.has(recordKey(f)))
  }
  const lessons = { ...favorites.lessons, [lesson]: next }
  if (next.length === 0) {
    delete lessons[lesson]
  }
  return { ...favorites, lessons }
}

/** Identifies a stored sentence record: the id and text it was saved with. */
export function recordKey(r: { sentence: number; text: string }): string {
  return `${r.sentence}\n${r.text}`
}

/** Maps each stored record to the sentence it belongs to now, by id and then by text. */
export function placeFavorites<T extends { sentence: number; text: string }>(
  favorites: T[],
  sentences: { id: number; text: string }[],
): Map<number, T> {
  const byId = new Map(sentences.map((s) => [s.id, s.text]))
  const placed = new Map<number, T>()
  const moved: T[] = []
  for (const f of favorites) {
    if (byId.get(f.sentence) === f.text) {
      placed.set(f.sentence, f)
    } else {
      moved.push(f)
    }
  }
  for (const f of moved) {
    const s = sentences.find(
      (item) => item.text === f.text && !placed.has(item.id),
    )
    if (s) {
      placed.set(s.id, f)
    }
  }
  return placed
}

export function toggleChange(
  lesson: string,
  stored: Favorite[],
  sentences: { id: number; text: string }[],
  ids: number[],
  mode: 'toggle' | 'add' = 'toggle',
): FavoritesChange {
  const current = placeFavorites(stored, sentences)
  const on = mode === 'add' || !ids.every((id) => current.has(id))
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

/** Applies a change with optimistic concurrency retries; returns null on persistent conflict. */
export function commitFavoriteChange(
  store: VersionedStore<Favorites>,
  change: FavoritesChange,
  options?: RetryOptions & { now?: () => string },
): Promise<Favorites | null> {
  const now = options?.now ?? (() => new Date().toISOString())
  return commitWithRetry(
    store,
    (favorites) => applyChange(favorites, change, now()),
    options,
  )
}
