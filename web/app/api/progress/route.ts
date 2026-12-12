import {
  mergeProgress,
  progressData,
  progressDataSchema,
} from '@/lib/progress/model'
import { openProgress } from '@/lib/progress/store'
import { jsonNoStore } from '@/lib/user-data'
import { commitWithRetry } from '@/lib/versioned'

export async function GET(request: Request) {
  const { store, error } = await openProgress(request)
  if (error) {
    return error
  }
  return jsonNoStore(progressData((await store.read()).value))
}

/** Merges a device's progress in and returns the result; sending the same progress twice changes nothing. */
export async function POST(request: Request) {
  const { store, error } = await openProgress(request)
  if (error) {
    return error
  }
  const upload = progressDataSchema.safeParse(
    await request.json().catch(() => null),
  )
  if (!upload.success) {
    return jsonNoStore({ error: 'bad request' }, 400)
  }
  const next = await commitWithRetry(store, (stored) => ({
    schema: 1 as const,
    ...mergeProgress(progressData(stored), upload.data),
  }))
  if (!next) {
    return jsonNoStore({ error: 'progress kept changing, try again' }, 409)
  }
  return jsonNoStore(progressData(next))
}
