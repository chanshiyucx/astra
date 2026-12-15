import { z } from 'zod'
import type { UserFile } from '../user-data.ts'

const daySchema = z.object({
  ms: z.number().nonnegative(),
  /** Listening time in milliseconds by local hour (0–23). */
  hours: z.record(
    z.string().regex(/^(1?\d|2[0-3])$/),
    z.number().nonnegative(),
  ),
})

const lessonSchema = z.object({ ms: z.number().nonnegative() })

const dataShape = {
  days: z.record(z.string().regex(/^\d{4}-\d{2}-\d{2}$/), daySchema),
  lessons: z.record(z.string().min(1).max(200), lessonSchema),
}

export const statsDataSchema = z.object(dataShape)
export const statsResponseSchema = z.object({ stats: statsDataSchema })

export const statsSchema = z.object({
  schema: z.literal(1),
  ...dataShape,
  /** Legacy ids and the latest acknowledged id per sequential uploader. */
  applied: z.array(z.string()),
})

const MAX_DAYS = 400
const MAX_LESSONS = 500

// A locally restored batch can exceed the server's per-request limits.
export const batchSchema = z.object({
  id: z.string().min(1).max(100),
  ...dataShape,
})
export const statsDeltaSchema = batchSchema.refine(
  ({ days, lessons }) =>
    Object.keys(days).length <= MAX_DAYS &&
    Object.keys(lessons).length <= MAX_LESSONS,
)

export type Stats = z.infer<typeof statsSchema>
export type StatsDelta = z.infer<typeof statsDeltaSchema>
export type DayStats = z.infer<typeof daySchema>
export type StatsData = Pick<Stats, 'days' | 'lessons'>
export type StatsResponse = z.infer<typeof statsResponseSchema>

export const NO_STATS: Stats = { schema: 1, days: {}, lessons: {}, applied: [] }
export const STATS_FILE: UserFile<Stats> = {
  key: 'user/stats.json',
  schema: statsSchema,
  empty: NO_STATS,
}
export const NO_DATA: StatsData = { days: {}, lessons: {} }
const NO_DAY: DayStats = { ms: 0, hours: {} }

// Uploads from one page are serialized. A new page gets a fresh UUID,
// so two tabs can never allocate the same sequence number.
const sequencedId =
  /^([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}):([1-9]\d{0,14})$/
// Split long offline histories. The day and lesson totals are additive and can
// be uploaded independently.
export function splitBatch(data: StatsData): [StatsData, StatsData] {
  const days = Object.entries(data.days)
  const lessons = Object.entries(data.lessons)
  return [
    {
      days: Object.fromEntries(days.slice(0, MAX_DAYS)),
      lessons: Object.fromEntries(lessons.slice(0, MAX_LESSONS)),
    },
    {
      days: Object.fromEntries(days.slice(MAX_DAYS)),
      lessons: Object.fromEntries(lessons.slice(MAX_LESSONS)),
    },
  ]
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
  for (const [id, { ms }] of Object.entries(b.lessons)) {
    const base = Object.hasOwn(lessons, id) ? lessons[id].ms : 0
    lessons[id] = { ms: base + ms }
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
  duration: number,
  at: Date,
): StatsData {
  const ms = Math.round(duration)
  if (!(ms > 0)) {
    return data
  }
  return mergeData(data, {
    days: { [localDay(at)]: { ms, hours: { [at.getHours()]: ms } } },
    lessons: { [lesson]: { ms } },
  })
}
