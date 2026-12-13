import { z } from 'zod'
import { callApi, isHttpError } from '../api-client.ts'
import { ApiCode } from '../api-codes.ts'
import {
  explanationEntrySchema,
  explanationsResponseSchema,
  type ExplanationEntry,
  type ExplanationsResponse,
} from './model.ts'

const API = '/api/explain'

export async function fetchExplanations(
  lessons: string[],
  signal?: AbortSignal,
): Promise<ExplanationsResponse> {
  const query = new URLSearchParams(lessons.map((id) => ['lesson', id]))
  const body = await callApi(`${API}?${query}`, { signal })
  return explanationsResponseSchema.parse(body)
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
