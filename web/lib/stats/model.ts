import { z } from 'zod'

/** A stretch of a lesson's audio in milliseconds, start before end. */
export type Interval = [number, number]

const intervalSchema = z
  .tuple([z.number().nonnegative(), z.number().nonnegative()])
  .refine(([start, end]) => start < end)

const daySchema = z.object({
  ms: z.number().nonnegative(),
  /** Local hour of day ("0"–"23") → ms listened in that hour. */
  hours: z.record(
    z.string().regex(/^(1?\d|2[0-3])$/),
    z.number().nonnegative(),
  ),
})

const lessonSchema = z.object({
  ms: z.number().nonnegative(),
  /** Parts of the audio heard at least once, merged. Times survive re-alignment, sentence ids may not. */
  heard: z.array(intervalSchema),
  /** Times the whole lesson was heard through on one device. */
  passes: z.int().nonnegative(),
})

const dataShape = {
  /** Keyed by the listener's local date, YYYY-MM-DD. */
  days: z.record(z.string().regex(/^\d{4}-\d{2}-\d{2}$/), daySchema),
  /** Keyed by lesson slug. */
  lessons: z.record(z.string().min(1).max(200), lessonSchema),
}

export const statsSchema = z.object({
  schema: z.literal(1),
  ...dataShape,
  /** Ids of the latest uploads, so a retried upload counts once. */
  applied: z.array(z.string()),
})

/**
 * Limits apply to an upload only: the stored file grows by merging uploads, and
 * a limit it could outgrow would make it unreadable.
 */
export const statsDeltaSchema = z
  .object({ id: z.string().min(1).max(100), ...dataShape })
  .refine(
    ({ days, lessons }) =>
      Object.keys(days).length <= 400 &&
      Object.keys(lessons).length <= 500 &&
      Object.values(lessons).every(({ heard }) => heard.length <= 2000),
  )

export type Stats = z.infer<typeof statsSchema>
export type StatsDelta = z.infer<typeof statsDeltaSchema>
export type DayStats = z.infer<typeof daySchema>
export type LessonStats = z.infer<typeof lessonSchema>
export type StatsData = Pick<Stats, 'days' | 'lessons'>

export const NO_STATS: Stats = { schema: 1, days: {}, lessons: {}, applied: [] }
export const NO_DATA: StatsData = { days: {}, lessons: {} }
const NO_DAY: DayStats = { ms: 0, hours: {} }
const NO_LESSON: LessonStats = { ms: 0, heard: [], passes: 0 }

const KEEP_APPLIED = 100
/** Gaps this small come from timer jitter, not from skipped audio. */
const MERGE_GAP_MS = 250

export function mergeIntervals(list: Interval[]): Interval[] {
  const sorted = [...list].sort((a, b) => a[0] - b[0])
  const merged: Interval[] = []
  for (const [start, end] of sorted) {
    const last = merged.at(-1)
    if (last && start <= last[1] + MERGE_GAP_MS) {
      last[1] = Math.max(last[1], end)
    } else {
      merged.push([start, end])
    }
  }
  return merged
}

export function coveredMs(list: Interval[]): number {
  return list.reduce((sum, [start, end]) => sum + end - start, 0)
}

/** Sentences of which at least half was heard. */
export function heardSentences(
  heard: Interval[],
  spans: { start: number; end: number }[],
): number {
  return spans.filter(({ start, end }) => {
    const overlap = heard.reduce(
      (sum, [a, b]) => sum + Math.max(0, Math.min(b, end) - Math.max(a, start)),
      0,
    )
    return end > start && overlap * 2 >= end - start
  }).length
}

export function isEmpty(data: StatsData): boolean {
  return (
    Object.keys(data.days).length === 0 &&
    Object.keys(data.lessons).length === 0
  )
}

export function mergeData(a: StatsData, b: StatsData): StatsData {
  const days = { ...a.days }
  for (const [date, day] of Object.entries(b.days)) {
    const base = days[date] ?? NO_DAY
    const hours = { ...base.hours }
    for (const [hour, ms] of Object.entries(day.hours)) {
      hours[hour] = (hours[hour] ?? 0) + ms
    }
    days[date] = { ms: base.ms + day.ms, hours }
  }
  const lessons = { ...a.lessons }
  for (const [id, lesson] of Object.entries(b.lessons)) {
    const base = lessons[id] ?? NO_LESSON
    lessons[id] = {
      ms: base.ms + lesson.ms,
      heard: mergeIntervals([...base.heard, ...lesson.heard]),
      passes: base.passes + lesson.passes,
    }
  }
  return { days, lessons }
}

/** Adds an upload to the stored stats once, however often it is sent. */
export function applyDelta(stats: Stats, { id, ...data }: StatsDelta): Stats {
  if (stats.applied.includes(id)) {
    return stats
  }
  return {
    schema: 1,
    ...mergeData(stats, data),
    applied: [...stats.applied, id].slice(-KEEP_APPLIED),
  }
}

export function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Credits a played stretch of a lesson to the day and hour it was heard. */
export function recordListening(
  data: StatsData,
  lesson: string,
  stretch: Interval,
  at: Date,
): StatsData {
  const [from, to] = stretch.map(Math.round)
  const ms = to - from
  if (!(ms > 0)) {
    return data
  }
  return mergeData(data, {
    days: { [localDay(at)]: { ms, hours: { [at.getHours()]: ms } } },
    lessons: { [lesson]: { ms, heard: [[from, to]], passes: 0 } },
  })
}

export function recordPass(data: StatsData, lesson: string): StatsData {
  return mergeData(data, {
    days: {},
    lessons: { [lesson]: { ms: 0, heard: [], passes: 1 } },
  })
}

/** A pass counts once the end is reached with this much of the lesson heard since the last pass. */
export const PASS_COVERAGE = 0.9
const END_SLACK_MS = 1500

/** Tracks one device's way through a lesson; `done` means this stretch finished a pass. */
export function advancePass(
  current: Interval[],
  stretch: Interval,
  duration: number,
): { current: Interval[]; done: boolean } {
  const next = mergeIntervals([...current, stretch])
  const done =
    duration > 0 &&
    stretch[1] >= duration - END_SLACK_MS &&
    coveredMs(next) >= duration * PASS_COVERAGE
  return { current: done ? [] : next, done }
}
