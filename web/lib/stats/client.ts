import { callApi } from '../api-client.ts'
import {
  statsResponseSchema,
  type StatsDelta,
  type StatsResponse,
} from './model.ts'

const API = '/api/stats'

export async function fetchStats(signal: AbortSignal): Promise<StatsResponse> {
  return statsResponseSchema.parse(await callApi(API, { signal }))
}

export async function uploadStats(
  delta: StatsDelta,
  keepalive = false,
): Promise<StatsResponse> {
  const body = await callApi(API, { method: 'POST', json: delta, keepalive })
  return statsResponseSchema.parse(body)
}
