import { z } from 'zod'
import type { UserFile } from '../user-data.ts'

// Last-write-wins per field (`at` epoch ms) so merges are commutative and idempotent.
const at = z.number().nonnegative()
const lessonId = z.string().min(1).max(200)

const favoriteSpotSchema = z.object({
  lesson: lessonId,
  sentence: z.int().nonnegative(),
  text: z.string().max(2000),
})

/** Time offsets survive sentence ID changes. */
const lessonSpotSchema = z.object({ ms: z.number().nonnegative(), at })

// Both endpoints are sentence starts. The last sentence may have no finite end.
const rangeSchema = z
  .object({
    firstMs: z.number().nonnegative(),
    lastMs: z.number().nonnegative(),
  })
  .refine(({ firstMs, lastMs }) => firstMs <= lastMs)
export type LoopRange = z.infer<typeof rangeSchema>

const dataShape = {
  lesson: z.object({ id: lessonId, at }).nullable(),
  lessons: z.record(lessonId, lessonSpotSchema),
  // Keep the time of an exit so stale devices cannot resurrect the range.
  loops: z
    .record(lessonId, z.object({ range: rangeSchema.nullable(), at }))
    .default({}),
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
  .refine(({ lessons, loops, pendingLessons }) =>
    pendingLessons.every(
      (id) => Object.hasOwn(lessons, id) || Object.hasOwn(loops, id),
    ),
  )

export const progressSchema = z.object({ schema: z.literal(1), ...dataShape })

export const progressDataSchema = z.object(dataShape)

// Limit individual writes, never the merged history returned to a device.
export const MAX_PROGRESS_UPLOAD = 500
export const progressUploadSchema = progressDataSchema.refine(
  ({ lessons, loops }) =>
    new Set([...Object.keys(lessons), ...Object.keys(loops)]).size <=
    MAX_PROGRESS_UPLOAD,
)

export type FavoriteSpot = z.infer<typeof favoriteSpotSchema>
export type LessonSpot = z.infer<typeof lessonSpotSchema>
export type ProgressData = z.infer<typeof progressDataSchema>
export type StoredProgress = z.infer<typeof progressSchema>

export const NO_PROGRESS: ProgressData = {
  lesson: null,
  lessons: {},
  loops: {},
  favorites: null,
}

export const PROGRESS_FILE: UserFile<StoredProgress> = {
  key: 'user/progress.json',
  schema: progressSchema,
  empty: { schema: 1, ...NO_PROGRESS },
}

export function progressData({
  lesson,
  lessons,
  loops,
  favorites,
}: ProgressData): ProgressData {
  return { lesson, lessons, loops, favorites }
}

export function hasProgress({
  lesson,
  lessons,
  loops,
  favorites,
}: ProgressData): boolean {
  return (
    lesson !== null ||
    favorites !== null ||
    Object.keys(lessons).length > 0 ||
    Object.keys(loops).length > 0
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

function mergeByLesson<T extends { at: number }>(
  a: Record<string, T>,
  b: Record<string, T>,
  key: (value: T) => string | number,
) {
  let merged = a
  for (const [id, value] of Object.entries(b)) {
    const previous = Object.hasOwn(a, id) ? a[id] : null
    if (newer(previous, value, key) === previous) continue
    if (merged === a) merged = { ...a }
    merged[id] = value
  }
  return merged
}

// Unchanged fields retain their identity after a merge.
export function sameProgress(a: ProgressData, b: ProgressData) {
  return (
    a.lesson === b.lesson &&
    a.lessons === b.lessons &&
    a.loops === b.loops &&
    a.favorites === b.favorites
  )
}

export function mergeProgress(a: ProgressData, b: ProgressData): ProgressData {
  return {
    lesson: newer(a.lesson, b.lesson, (value) => value.id),
    lessons: mergeByLesson(a.lessons, b.lessons, (value) => value.ms),
    // At identical timestamps an exit wins over any pair of offsets.
    loops: mergeByLesson(a.loops, b.loops, ({ range }) =>
      range ? JSON.stringify([range.firstMs, range.lastMs]) : 'null',
    ),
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
    loops: {},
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
