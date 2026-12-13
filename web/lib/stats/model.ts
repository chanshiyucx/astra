import { z } from 'zod'

export type Interval = [number, number]

export const intervalSchema = z
  .tuple([z.number().nonnegative(), z.number().nonnegative()])
  .refine(([start, end]) => start < end)

const daySchema = z.object({
  ms: z.number().nonnegative(),
  /** Listening time in milliseconds by local hour (0–23). */
  hours: z.record(
    z.string().regex(/^(1?\d|2[0-3])$/),
    z.number().nonnegative(),
  ),
})

const lessonSchema = z.object({
  ms: z.number().nonnegative(),
  /** Merged heard ranges (ms) so coverage survives sentence re-alignment. */
  heard: z.array(intervalSchema),
  passes: z.int().nonnegative(),
})

const dataShape = {
  days: z.record(z.string().regex(/^\d{4}-\d{2}-\d{2}$/), daySchema),
  lessons: z.record(z.string().min(1).max(200), lessonSchema),
}

export const statsDataSchema = z.object(dataShape)

export const statsSchema = z.object({
  schema: z.literal(1),
  ...dataShape,
  /** Legacy ids and the latest acknowledged id per sequential uploader. */
  applied: z.array(z.string()),
})

const MAX_DAYS = 400
const MAX_LESSONS = 500
const MAX_INTERVALS = 2000

// A locally restored batch can exceed the server's per-request limits.
export const batchSchema = z.object({
  id: z.string().min(1).max(100),
  ...dataShape,
})
export const statsDeltaSchema = batchSchema.refine(
  ({ days, lessons }) =>
    Object.keys(days).length <= MAX_DAYS &&
    Object.keys(lessons).length <= MAX_LESSONS &&
    Object.values(lessons).every(({ heard }) => heard.length <= MAX_INTERVALS),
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

// Uploads from one page are serialized. A new page gets a fresh UUID,
// so two tabs can never allocate the same sequence number.
const sequencedId =
  /^([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}):([1-9]\d{0,14})$/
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

/** Sentences of which at least half was heard. `heard` is sorted and disjoint. */
export function heardSentences(
  heard: Interval[],
  spans: { start: number; end: number }[],
): number {
  if (heard.length === 0) return 0
  let count = 0
  for (const { start, end } of spans) {
    if (end <= start) continue
    // First heard interval ending after `start`.
    let lo = 0
    let hi = heard.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (heard[mid][1] <= start) lo = mid + 1
      else hi = mid
    }
    let overlap = 0
    for (let i = lo; i < heard.length && heard[i][0] < end; i++) {
      overlap += Math.min(heard[i][1], end) - Math.max(heard[i][0], start)
    }
    if (overlap * 2 >= end - start) count += 1
  }
  return count
}

// Split long offline histories without counting a lesson's totals twice.
// The day and lesson projections are additive and can be uploaded independently.
export function splitBatch(data: StatsData): [StatsData, StatsData] {
  const days = Object.entries(data.days)
  const lessons = Object.entries(data.lessons)
  const batch: StatsData = {
    days: Object.fromEntries(days.slice(0, MAX_DAYS)),
    lessons: {},
  }
  const rest: StatsData = {
    days: Object.fromEntries(days.slice(MAX_DAYS)),
    lessons: Object.fromEntries(lessons.slice(MAX_LESSONS)),
  }
  for (const [id, lesson] of lessons.slice(0, MAX_LESSONS)) {
    batch.lessons[id] = lesson
    if (lesson.heard.length > MAX_INTERVALS) {
      batch.lessons[id] = {
        ...lesson,
        heard: lesson.heard.slice(0, MAX_INTERVALS),
      }
      rest.lessons[id] = {
        ms: 0,
        passes: 0,
        heard: lesson.heard.slice(MAX_INTERVALS),
      }
    }
  }
  return [batch, rest]
}

export function isEmpty(data: StatsData): boolean {
  return (
    Object.keys(data.days).length === 0 &&
    Object.keys(data.lessons).length === 0
  )
}

export function mergeDays(
  a: Record<string, DayStats>,
  b: Record<string, DayStats>,
): Record<string, DayStats> {
  const entries = Object.entries(b)
  if (entries.length === 0) return a
  const days = { ...a }
  for (const [date, day] of entries) {
    const base = Object.hasOwn(days, date) ? days[date] : NO_DAY
    const hours = { ...base.hours }
    for (const [hour, ms] of Object.entries(day.hours)) {
      hours[hour] = (Object.hasOwn(hours, hour) ? hours[hour] : 0) + ms
    }
    days[date] = { ms: base.ms + day.ms, hours }
  }
  return days
}

export function mergeData(a: StatsData, b: StatsData): StatsData {
  const days = mergeDays(a.days, b.days)
  const lessons = { ...a.lessons }
  for (const [id, lesson] of Object.entries(b.lessons)) {
    const base = Object.hasOwn(lessons, id) ? lessons[id] : NO_LESSON
    lessons[id] = {
      ms: base.ms + lesson.ms,
      heard: mergeIntervals([...base.heard, ...lesson.heard]),
      passes: base.passes + lesson.passes,
    }
  }
  return { days, lessons }
}

export function applyDelta(stats: Stats, { id, ...data }: StatsDelta): Stats {
  const match = sequencedId.exec(id)
  const applied = [...stats.applied]
  if (match) {
    const [, stream, sequence] = match
    const index = applied.findIndex((entry) => entry.startsWith(stream + ':'))
    if (index >= 0) {
      if (Number(applied[index].slice(stream.length + 1)) >= Number(sequence))
        return stats
      applied[index] = id
    } else {
      applied.push(id)
    }
  } else {
    if (applied.includes(id)) return stats
    applied.push(id)
  }
  return {
    schema: 1,
    ...mergeData(stats, data),
    applied,
  }
}

export function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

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
