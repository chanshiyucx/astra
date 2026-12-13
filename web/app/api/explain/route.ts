import { ApiCode } from '@/lib/api-codes'
import { findLesson, getCatalog, getLesson } from '@/lib/content'
import { explainEnabled, generateExplanation } from '@/lib/explain/gemini'
import {
  EXPLAIN_PROMPT_VERSION,
  explainDeleteSchema,
  explainRequestSchema,
  explanationAt,
  removeExplanation,
  saveExplanation,
  type ExplanationEntry,
  type ExplanationsFile,
  type ExplanationsPayload,
} from '@/lib/explain/model'
import { explanationsFile } from '@/lib/explain/store'
import { placeFavorites } from '@/lib/favorites/model'
import {
  apiError,
  badRequest,
  conflict,
  jsonNoStore,
  readJson,
} from '@/lib/http'
import { authorize } from '@/lib/user-data'
import { commitWithRetry } from '@/lib/versioned'

/** Lessons one GET may ask about; any beyond are ignored. */
const MAX_LESSONS = 100

/** Leaves headroom for two Gemini attempts plus R2 commit without hitting 504. */
export const maxDuration = 60

export async function GET(request: Request) {
  const { open, error } = await authorize(request)
  if (error) return error
  const ids = new Set<string>()
  for (const id of new URL(request.url).searchParams.getAll('lesson')) {
    ids.add(id)
    if (ids.size === MAX_LESSONS) break
  }
  if (ids.size === 0) return badRequest()
  const { lessons } = await getCatalog()
  const files = await Promise.all(
    lessons
      .filter(({ id }) => ids.has(id))
      .map(async ({ id, dir }) => {
        const store = open(explanationsFile(id))
        const { value } = await store.read()
        // Resolve repeated text against the whole lesson, even for the favorites page.
        const lesson = value.items.length ? await getLesson(dir) : null
        const items = lesson
          ? [...placeFavorites(value.items, lesson.sentences)]
          : []
        return [id, items] as const
      }),
  )
  const body: ExplanationsPayload = {
    enabled: explainEnabled(),
    lessons: Object.fromEntries(files),
  }
  return jsonNoStore(body)
}

export async function POST(request: Request) {
  const { open, error } = await authorize(request)
  if (error) return error
  const parsed = await readJson(request, explainRequestSchema)
  if (parsed.error) return parsed.error
  const { lesson: id, sentence: sentenceId, regenerate } = parsed.data
  const entry = await findLesson(id)
  if (!entry) return apiError(404, 'unknown lesson')
  const store = open(explanationsFile(entry.id))
  const [lesson, { value: file }] = await Promise.all([
    getLesson(entry.dir),
    store.read(),
  ])
  const sentence = lesson?.sentences.find(
    (s) => s.id === sentenceId && s.start !== null,
  )
  if (!lesson || !sentence) return apiError(404, 'unknown sentence')
  // Placed as the reader places it, so a re-aligned explanation still counts.
  const shownIn = (f: ExplanationsFile) =>
    explanationAt(f, lesson.sentences, sentence.id)

  const stored = shownIn(file)
  if (stored && !regenerate) {
    return jsonNoStore({ entry: stored, created: false })
  }
  if (!explainEnabled()) {
    return apiError(503, 'explanations are not configured', ApiCode.ExplainOff)
  }

  let next: ExplanationEntry
  try {
    const { result, model } = await generateExplanation({
      title: entry.title,
      sentences: lesson.sentences,
      id: sentence.id,
    })
    next = {
      sentence: sentence.id,
      text: sentence.text,
      at: new Date().toISOString(),
      model,
      prompt: EXPLAIN_PROMPT_VERSION,
      result,
    }
  } catch (cause) {
    console.error(cause)
    return apiError(502, 'the model failed to explain this')
  }

  const saved = await commitWithRetry(store, (f) =>
    saveExplanation(f, next, shownIn(f)),
  )
  if (!saved) return conflict('explanations')
  return jsonNoStore({ entry: next, created: !stored && !regenerate })
}

// Match by stored (sentence, text) so delete still works after re-alignment.
export async function DELETE(request: Request) {
  const { open, error } = await authorize(request)
  if (error) return error
  const parsed = await readJson(request, explainDeleteSchema)
  if (parsed.error) return parsed.error
  const { lesson: id, sentence, text } = parsed.data
  const entry = await findLesson(id)
  if (!entry) return apiError(404, 'unknown lesson')
  const store = open(explanationsFile(entry.id))
  const saved = await commitWithRetry(store, (f) =>
    removeExplanation(f, { sentence, text }),
  )
  if (!saved) return conflict('explanations')
  return jsonNoStore({ ok: true })
}
