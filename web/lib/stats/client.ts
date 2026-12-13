import { z } from 'zod'
import { callApi } from '../api-client.ts'
import { statsDataSchema, type StatsDelta } from './model.ts'

const API = '/api/stats'
/** Skips the per-lesson sentence counts. */
const COMPACT = `${API}?compact`

const lessonSummarySchema = z.object({
  id: z.string(),
  sentences: z.int().nonnegative(),
  /** Number of sentences with at least half their duration heard. */
  heard: z.int().nonnegative(),
})

export type LessonSummary = z.infer<typeof lessonSummarySchema>

const responseSchema = z.object({
  stats: statsDataSchema,
  lessons: z.array(lessonSummarySchema),
})

export type StatsResponse = z.infer<typeof responseSchema>

export async function fetchStats(
  signal: AbortSignal,
  summaries = false,
): Promise<StatsResponse> {
  return responseSchema.parse(
    await callApi(summaries ? API : COMPACT, { signal }),
  )
}

export async function uploadStats(
  delta: StatsDelta,
  keepalive = false,
): Promise<StatsResponse> {
  const body = await callApi(COMPACT, {
    method: 'POST',
    json: delta,
    keepalive,
  })
  return responseSchema.parse(body)
}
