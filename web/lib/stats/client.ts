import { z } from 'zod'
import { callApi } from '../api-client.ts'
import { statsDataSchema, type StatsDelta } from './model.ts'

const API = '/api/stats'

const responseSchema = z.object({ stats: statsDataSchema })

export type StatsResponse = z.infer<typeof responseSchema>

export async function fetchStats(signal: AbortSignal): Promise<StatsResponse> {
  return responseSchema.parse(await callApi(API, { signal }))
}

export async function uploadStats(
  delta: StatsDelta,
  keepalive = false,
): Promise<StatsResponse> {
  const body = await callApi(API, { method: 'POST', json: delta, keepalive })
  return responseSchema.parse(body)
}
