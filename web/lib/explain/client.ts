import { z } from 'zod'
import { callApi, isHttpError } from '../api-client.ts'
import { ApiCode } from '../api-codes.ts'
import {
  explanationEntrySchema,
  explanationsResponseSchema,
  MAX_EXPLANATION_LESSONS,
  type ExplanationEntry,
  type ExplanationsResponse,
} from './model.ts'

const API = '/api/explain'

// Long or non-ASCII slugs can fill a URL before we reach the lesson limit.
const MAX_QUERY_LENGTH = 6000
const PARALLEL_READS = 2

function explanationQueries(lessons: string[]) {
  const queries: string[] = []
  let query = ''
  let count = 0
  for (const id of new Set(lessons)) {
    const param = new URLSearchParams({ lesson: id }).toString()
    if (
      count === MAX_EXPLANATION_LESSONS ||
      (query && query.length + 1 + param.length > MAX_QUERY_LENGTH)
    ) {
      queries.push(query)
      query = ''
      count = 0
    }
    query += query ? '&' + param : param
    count++
  }
  if (query) queries.push(query)
  return queries
}

export async function fetchExplanations(
  lessons: string[],
  signal?: AbortSignal,
): Promise<ExplanationsResponse> {
  const queries = explanationQueries(lessons)
  const result: ExplanationsResponse = { enabled: false, lessons: {} }
  for (let i = 0; i < queries.length; i += PARALLEL_READS) {
    signal?.throwIfAborted()
    const batches = await Promise.all(
      queries.slice(i, i + PARALLEL_READS).map(async (query) => {
        const body = await callApi(`${API}?${query}`, { signal })
        return explanationsResponseSchema.parse(body)
      }),
    )
    for (const batch of batches) {
      result.enabled = batch.enabled
      Object.assign(result.lessons, batch.lessons)
    }
  }
  return result
}

const resultSchema = z.object({
  entry: explanationEntrySchema,
  created: z.boolean(),
})

export async function requestExplanation(
  lesson: string,
  sentence: number,
  regenerate = false,
) {
  const body = await callApi(API, {
    method: 'POST',
    json: { lesson, sentence, regenerate },
  })
  return resultSchema.parse(body)
}

export async function deleteExplanation(
  lesson: string,
  target: Pick<ExplanationEntry, 'sentence' | 'text'>,
): Promise<void> {
  // Only the saved key: `target` is often a whole entry.
  const { sentence, text } = target
  await callApi(API, { method: 'DELETE', json: { lesson, sentence, text } })
}

export function explainErrorMessage(error: unknown): string {
  if (isHttpError(error, 503, ApiCode.ExplainOff)) {
    return 'Explanations aren’t set up on this site.'
  }
  if (isHttpError(error, 502)) {
    return 'The model couldn’t explain this sentence. Try again.'
  }
  return 'Couldn’t get an explanation. Try again.'
}
