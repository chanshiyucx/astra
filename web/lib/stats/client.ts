import { z } from 'zod'
import { callApi } from '../api-client.ts'
import { statsDataSchema, type StatsDelta } from './model.ts'

const API = '/api/stats'

const lessonSummarySchema = z.object({
  id: z.string(),
  /** Timed sentences in the lesson as aligned now. */
  sentences: z.int().nonnegative(),
  /** Of those, the ones heard at least halfway. */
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
    await callApi(summaries ? API : API + '?compact', { signal }),
  )
}

/** `keepalive` lets the upload finish while the page is closing. */
export async function uploadStats(
  delta: StatsDelta,
  keepalive = false,
): Promise<StatsResponse> {
  const body = await callApi(API + '?compact', {
    method: 'POST',
    body: JSON.stringify(delta),
    keepalive,
  })
  return responseSchema.parse(body)
}
