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

/** The stats, plus how many sentences of each lesson listened to were heard. */
async function respond({ days, lessons }: Stats) {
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
  return respond((await store.read()).value)
}

/** Adds one upload of listening; uploads carry an id, so a retry is not counted twice. */
export async function POST(request: Request) {
  const { store, error } = await openStats(request)
  if (error) {
    return error
  }
  const delta = statsDeltaSchema.safeParse(
    await request.json().catch(() => null),
  )
  if (!delta.success) {
    return jsonNoStore({ error: 'bad request' }, 400)
  }
  const next = await commitWithRetry(store, (stats) =>
    applyDelta(stats, delta.data),
  )
  if (!next) {
    return jsonNoStore({ error: 'stats kept changing, try again' }, 409)
  }
  return respond(next)
}
