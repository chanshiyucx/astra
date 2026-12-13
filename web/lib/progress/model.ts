import { z } from 'zod'

// Last-write-wins per field (`at` epoch ms) so merges are commutative and idempotent.
const at = z.number().nonnegative()

const favoriteSpotSchema = z.object({
  lesson: z.string(),
  sentence: z.number(),
  text: z.string(),
})

/** Time offsets survive sentence ID changes. */
const lessonSpotSchema = z.object({ ms: z.number().nonnegative(), at })

const dataShape = {
  lesson: z.object({ id: z.string().min(1), at }).nullable(),
  lessons: z.record(z.string().min(1).max(200), lessonSpotSchema),
  /** `spot` is null once the favorites player reaches the end. */
  favorites: z.object({ spot: favoriteSpotSchema.nullable(), at }).nullable(),
}

export const progressV2Schema = z.object({
  ...dataShape,
  dirty: z.boolean(),
})

export const localProgressSchema = progressV2Schema
  .extend({
    pendingLessons: z.array(z.string()),
  })
  .refine(({ lessons, pendingLessons }) =>
    pendingLessons.every((id) => Object.hasOwn(lessons, id)),
  )

export const progressSchema = z.object({ schema: z.literal(1), ...dataShape })

export const progressDataSchema = z.object(dataShape)

// Limit individual writes, never the merged history returned to a device.
export const MAX_PROGRESS_UPLOAD = 500
export const progressUploadSchema = progressDataSchema.refine(
  ({ lessons }) => Object.keys(lessons).length <= MAX_PROGRESS_UPLOAD,
)

export type FavoriteSpot = z.infer<typeof favoriteSpotSchema>
export type LessonSpot = z.infer<typeof lessonSpotSchema>
export type ProgressData = z.infer<typeof progressDataSchema>
export type StoredProgress = z.infer<typeof progressSchema>

export const NO_PROGRESS: ProgressData = {
  lesson: null,
  lessons: {},
  favorites: null,
}

export function progressData({
  lesson,
  lessons,
  favorites,
}: ProgressData): ProgressData {
  return { lesson, lessons, favorites }
}

export function hasProgress({
  lesson,
  lessons,
  favorites,
}: ProgressData): boolean {
  return (
    lesson !== null || favorites !== null || Object.keys(lessons).length > 0
  )
}

export function sameFavoriteSpot(
  a: FavoriteSpot | null,
  b: FavoriteSpot | null,
): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return a.lesson === b.lesson && a.sentence === b.sentence && a.text === b.text
}

/** Equal timestamps are common after migration. Use the same ordering on every device. */
function newer<T extends { at: number }>(
  a: T | null,
  b: T | null,
  key: (value: T) => string | number,
): T | null {
  if (!a || !b) return a ?? b
  if (a.at === b.at) return key(b) > key(a) ? b : a
  return b.at > a.at ? b : a
}

export function mergeProgress(a: ProgressData, b: ProgressData): ProgressData {
  let lessons: Record<string, LessonSpot> | null = null
  for (const [id, spot] of Object.entries(b.lessons)) {
    const base = lessons ?? a.lessons
    const previous = Object.hasOwn(base, id) ? base[id] : null
    const winner = newer(previous, spot, (value) => value.ms) ?? spot
    if (winner !== previous) {
      lessons ??= { ...a.lessons }
      lessons[id] = winner
    }
  }
  return {
    lesson: newer(a.lesson, b.lesson, (value) => value.id),
    lessons: lessons ?? a.lessons,
    favorites: newer(a.favorites, b.favorites, ({ spot }) =>
      spot ? JSON.stringify([spot.lesson, spot.sentence, spot.text]) : '',
    ),
  }
}

/** Progress saved before syncing existed. Its changes count as oldest, so any synced progress wins. */
export const progressV1Schema = z.object({
  lesson: z.string().nullish(),
  lessons: dataShape.lessons.optional(),
  favorites: favoriteSpotSchema.nullish(),
})
export type ProgressV1 = z.infer<typeof progressV1Schema>

export function fromV1(old: ProgressV1): ProgressData {
  return {
    lesson: old.lesson ? { id: old.lesson, at: 0 } : null,
    lessons: Object.fromEntries(
      Object.entries(old.lessons ?? {}).map(([id, { ms }]) => [
        id,
        { ms, at: 0 },
      ]),
    ),
    favorites: old.favorites ? { spot: old.favorites, at: 0 } : null,
  }
}
