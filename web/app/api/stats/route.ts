import { ApiCode } from '@/lib/api-codes'
import { getCatalog, getLesson } from '@/lib/content'
import { conflict, jsonNoStore, readJson } from '@/lib/http'
import type { LessonSummary } from '@/lib/stats/client'
import {
  applyDelta,
  heardSentences,
  statsDeltaSchema,
  type Stats,
} from '@/lib/stats/model'
import { openStats } from '@/lib/stats/store'
import { commitWithRetry } from '@/lib/versioned'

export async function GET(request: Request) {
  const { store, error } = await openStats(request)
  if (error) return error
  return statsResponse(request, (await store.read()).value)
}

/** Idempotent per upload id so retries are never counted twice. */
export async function POST(request: Request) {
  const { store, error } = await openStats(request)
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
  if (!next) return conflict('stats')
  return statsResponse(request, next)
}

async function statsResponse(request: Request, { days, lessons }: Stats) {
  const stats = { days, lessons }
  // Background sync uses ?compact to skip sentence counts; older clients omit it.
  if (new URL(request.url).searchParams.has('compact')) {
    return jsonNoStore({ stats, lessons: [] })
  }
  const catalog = await getCatalog()
  const summaries = await Promise.all(
    catalog.lessons
      .filter((entry) => lessons[entry.id])
      .map(async (entry): Promise<LessonSummary> => {
        const lesson = await getLesson(entry.dir)
        const spans =
          lesson?.sentences.flatMap(({ start, end }) =>
            start !== null && end !== null ? [{ start, end }] : [],
          ) ?? []
        return {
          id: entry.id,
          sentences: spans.length,
          heard: heardSentences(lessons[entry.id].heard, spans),
        }
      }),
  )
  return jsonNoStore({ stats, lessons: summaries })
}
