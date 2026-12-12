import { z } from 'zod'
import type { Sentence } from '@/lib/content'

/**
 * Favorite sentences, shared by every device: one JSON file, user/favorites.json in the
 * lessons bucket (docs/web.md). This module is the format and the rules for changing it,
 * used by the API route and, for instant feedback, by the page.
 */

/** Text is kept alongside the id so a favorite survives the lesson being re-aligned. */
const favoriteSchema = z.object({
  /** Sentence id in alignment.json when it was saved. */
  sentence: z.int().nonnegative(),
  text: z.string().max(2000),
  /** When it was saved, ISO 8601. */
  at: z.string(),
})

export const favoritesSchema = z.object({
  schema: z.literal(1),
  /** By lesson slug (the catalog id), in sentence order. */
  lessons: z.record(z.string(), z.array(favoriteSchema)),
})

/** Favorite these sentences (`on`), or remove these favorites, given as stored. */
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
    // Saving a sentence again replaces it, so its text is the latest. Keyed by id, so a
    // request naming one twice still files it once.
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

/**
 * Which sentence each favorite marks now: its own id while the text there still matches,
 * else the first other sentence with that text. A favorite whose text is gone marks nothing.
 */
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

/**
 * A lesson's favorite sentences as the favorites page plays them (GET /api/favorites/sentences):
 * in sentence order, each with its word timings. Sentences without audio are left out.
 */
export type FavoriteLesson = {
  /** The catalog slug. */
  id: string
  number: string | null
  title: string
  audio: string
  sentences: Sentence[]
}

/**
 * The change that favorites these sentences of a lesson, or, if all of them already are,
 * removes them. Adds take the text as shown now; removals name the favorites as stored.
 */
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
