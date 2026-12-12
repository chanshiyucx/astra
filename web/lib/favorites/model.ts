import { z } from 'zod'
import { sentenceSchema } from '../schema.ts'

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
    next = [
      ...current.filter((f) => !added.has(f.sentence)),
      ...added.values(),
    ].sort((a, b) => a.sentence - b.sentence)
  } else {
    const gone = new Set(sentences.map((s) => favoriteKey(s)))
    next = current.filter((f) => !gone.has(favoriteKey(f)))
  }
  const lessons = { ...favorites.lessons, [lesson]: next }
  if (next.length === 0) {
    delete lessons[lesson]
  }
  return { ...favorites, lessons }
}

function favoriteKey(f: Pick<Favorite, 'sentence' | 'text'>): string {
  return `${f.sentence}\n${f.text}`
}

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

export type FavoritesSnapshot = { favorites: Favorites; version: string | null }

export type VersionedFavoritesStore = {
  read(): Promise<FavoritesSnapshot>
  /** Returns false without writing if `version` is stale. */
  write(favorites: Favorites, version: string | null): Promise<boolean>
}

const DEFAULT_ATTEMPTS = 5
const DEFAULT_RETRY_DELAY_MS = 150

const defaultWait = (attempt: number) =>
  new Promise<void>((resolve) =>
    setTimeout(resolve, Math.random() * DEFAULT_RETRY_DELAY_MS * attempt),
  )

/** Applies a change with optimistic concurrency retries; returns null on persistent conflict. */
export async function commitFavoriteChange(
  store: VersionedFavoritesStore,
  change: FavoritesChange,
  options?: {
    attempts?: number
    now?: () => string
    wait?: (attempt: number) => Promise<void>
  },
): Promise<Favorites | null> {
  const attempts = options?.attempts ?? DEFAULT_ATTEMPTS
  const now = options?.now ?? (() => new Date().toISOString())
  const wait = options?.wait ?? defaultWait

  for (let i = 0; i < attempts; i++) {
    if (i > 0) {
      await wait(i)
    }
    const { favorites, version } = await store.read()
    const next = applyChange(favorites, change, now())
    if (await store.write(next, version)) {
      return next
    }
  }
  return null
}
