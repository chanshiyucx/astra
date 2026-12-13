import { z } from 'zod'
import { callApi, HttpError } from '../api-client.ts'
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
    body: JSON.stringify({ lesson, sentence, regenerate }),
  })
  return resultSchema.parse(body)
}

export async function deleteExplanation(
  lesson: string,
  target: Pick<ExplanationEntry, 'sentence' | 'text'>,
): Promise<void> {
  await callApi(API, {
    method: 'DELETE',
    body: JSON.stringify({
      lesson,
      sentence: target.sentence,
      text: target.text,
    }),
  })
}

export function explainErrorMessage(error: unknown): string {
  if (error instanceof HttpError) {
    if (error.code === 'EXPLAIN_OFF') {
      return 'Explanations aren’t set up on this site.'
    }
    if (error.status === 502) {
      return 'The model couldn’t explain this sentence. Try again.'
    }
  }
  return 'Couldn’t get an explanation. Try again.'
}
