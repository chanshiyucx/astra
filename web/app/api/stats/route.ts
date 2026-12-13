import { ApiCode } from '@/lib/api-codes'
import { getCatalog, getLesson } from '@/lib/content'
import { conflict, jsonNoStore, readJson } from '@/lib/http'
import type { Catalog } from '@/lib/schema'
import type { LessonSummary } from '@/lib/stats/client'
import {
  applyDelta,
  heardSentences,
  statsDeltaSchema,
  type Stats,
} from '@/lib/stats/model'
import { openStats } from '@/lib/stats/store'
import { commitWithRetry } from '@/lib/versioned'

function isCompact(request: Request): boolean {
  // Background sync uses ?compact to skip sentence counts; older clients omit it.
  return new URL(request.url).searchParams.has('compact')
}

export async function GET(request: Request) {
  const { store, error } = await openStats(request)
  if (error) return error
  const compact = isCompact(request)
  const [stored, catalog] = await Promise.all([
    store.read(),
    compact ? null : getCatalog(),
  ])
  return statsResponse(stored.value, catalog)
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
  const catalogPromise = isCompact(request) ? null : getCatalog()
  // Prevent unhandled rejection if commitWithRetry conflicts before awaiting catalog.
  void catalogPromise?.catch(() => {})
  const next = await commitWithRetry(store, (stats) =>
    applyDelta(stats, delta.data),
  )
  if (!next) return conflict('stats')
  return statsResponse(next, catalogPromise ? await catalogPromise : null)
}

async function statsResponse(
  { days, lessons }: Stats,
  catalog: Catalog | null,
) {
  const stats = { days, lessons }
  if (!catalog) {
    return jsonNoStore({ stats, lessons: [] })
  }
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
