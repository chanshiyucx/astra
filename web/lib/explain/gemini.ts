import 'server-only'
import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'
import { env } from '@/env'
import {
  cleanExplanation,
  rawExplanationSchema,
  type Explanation,
} from '@/lib/explain/model'
import { explainRequestBody, type ExplainTarget } from '@/lib/explain/prompt'
import { geminiRetryDelay } from '@/lib/explain/retry'

const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models'
const TIMEOUT_MS = 25_000

const geminiResponseSchema = z.object({
  candidates: z
    .array(
      z.object({
        finishReason: z.string().optional(),
        content: z
          .object({
            parts: z
              .array(
                z.object({
                  text: z.string().optional(),
                  thought: z.boolean().optional(),
                }),
              )
              .optional(),
          })
          .optional(),
      }),
    )
    .optional(),
})

class GeminiHttpError extends Error {
  readonly retryDelay: number | null

  constructor(message: string, response: Response) {
    super(message)
    this.retryDelay = geminiRetryDelay(
      response.status,
      response.headers.get('retry-after'),
    )
  }
}

export function explainEnabled(): boolean {
  return Boolean(env.GEMINI_KEY)
}

/** Asks Gemini to explain one sentence; retries once on a failed or malformed reply. */
export async function generateExplanation(
  target: ExplainTarget,
): Promise<{ result: Explanation; model: string }> {
  const key = env.GEMINI_KEY
  if (!key) throw new Error('GEMINI_KEY is not set')
  const model = env.GEMINI_MODEL
  const found = target.sentences.find((s) => s.id === target.id)
  if (!found) throw new Error(`Sentence ${target.id} not found`)
  const body = explainRequestBody(target)
  const attempt = async () => {
    const raw = await callGemini(model, key, body)
    return { result: cleanExplanation(raw, found.text), model }
  }

  try {
    return await attempt()
  } catch (error) {
    if (error instanceof GeminiHttpError) {
      if (error.retryDelay === null) throw error
      if (error.retryDelay > 0) await sleep(error.retryDelay)
    }
    return attempt()
  }
}

async function callGemini(model: string, key: string, body: unknown) {
  const res = await fetch(
    `${ENDPOINT}/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    },
  )
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    throw new GeminiHttpError(
      `Gemini ${model}: HTTP ${res.status} ${detail.slice(0, 300)}`,
      res,
    )
  }
  const json = geminiResponseSchema.parse(await res.json())
  const candidate = json.candidates?.[0]
  const text = candidate?.content?.parts
    ?.filter((p) => !p.thought)
    .map((p) => p.text ?? '')
    .join('')
  if (!text) {
    throw new Error(
      `Gemini ${model}: empty reply (${candidate?.finishReason ?? 'no candidate'})`,
    )
  }
  return rawExplanationSchema.parse(JSON.parse(text))
}
