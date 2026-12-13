import { getCatalog, getLesson } from '@/lib/content'
import type { LessonSummary } from '@/lib/stats/client'
import {
  applyDelta,
  heardSentences,
  statsDeltaSchema,
  type Stats,
} from '@/lib/stats/model'
import { openStats } from '@/lib/stats/store'
import { jsonNoStore } from '@/lib/user-data'
import { commitWithRetry } from '@/lib/versioned'

async function respond(request: Request, { days, lessons }: Stats) {
  // Background sync uses ?compact to skip sentence counts; older clients omit it.
  if (new URL(request.url).searchParams.has('compact'))
    return jsonNoStore({ stats: { days, lessons }, lessons: [] })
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
  return jsonNoStore({ stats: { days, lessons }, lessons: summaries })
}

export async function GET(request: Request) {
  const { store, error } = await openStats(request)
  if (error) {
    return error
  }
  return respond(request, (await store.read()).value)
}

/** Idempotent per upload id so retries are never counted twice. */
export async function POST(request: Request) {
  const { store, error } = await openStats(request)
  if (error) {
    return error
  }
  const body: unknown = await request.json().catch(() => undefined)
  if (body === undefined) return jsonNoStore({ error: 'bad request' }, 400)
  const delta = statsDeltaSchema.safeParse(body)
  if (!delta.success) {
    return jsonNoStore(
      { error: 'bad request', code: 'INVALID_STATS_DELTA' },
      400,
    )
  }
  const next = await commitWithRetry(store, (stats) =>
    applyDelta(stats, delta.data),
  )
  if (!next) {
    return jsonNoStore({ error: 'stats kept changing, try again' }, 409)
  }
  return respond(request, next)
}
