import { ApiCode } from '@/lib/api-codes'
import { conflict, jsonNoStore, readJson } from '@/lib/http'
import {
  applyDelta,
  STATS_FILE,
  statsDeltaSchema,
  type Stats,
  type StatsResponse,
} from '@/lib/stats/model'
import { openUserFile } from '@/lib/user-data'
import { commitWithRetry } from '@/lib/versioned'

export async function GET(request: Request) {
  const { store, error } = await openUserFile(request, STATS_FILE)
  if (error) return error
  return statsResponse((await store.read()).value)
}

export async function POST(request: Request) {
  const { store, error } = await openUserFile(request, STATS_FILE)
  if (error) return error
  const delta = await readJson(
    request,
    statsDeltaSchema,
    ApiCode.InvalidStatsDelta,
  )
  if (delta.error) return delta.error
  const next = await commitWithRetry(store, (stats) =>
    applyDelta(stats, delta.data),
  )
  return next ? statsResponse(next) : conflict('stats')
}

function statsResponse({ days, lessons }: Stats) {
  return jsonNoStore({ stats: { days, lessons } } satisfies StatsResponse)
}
