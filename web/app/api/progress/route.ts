import { conflict, jsonNoStore, readJson } from '@/lib/http'
import {
  mergeProgress,
  PROGRESS_FILE,
  progressData,
  progressUploadSchema,
  sameProgress,
} from '@/lib/progress/model'
import { openUserFile } from '@/lib/user-data'
import { commitWithRetry } from '@/lib/versioned'

export async function GET(request: Request) {
  const { store, error } = await openUserFile(request, PROGRESS_FILE)
  if (error) return error
  return jsonNoStore(progressData((await store.read()).value))
}

/** Merges a device's progress in and returns the result; sending the same progress twice changes nothing. */
export async function POST(request: Request) {
  const { store, error } = await openUserFile(request, PROGRESS_FILE)
  if (error) return error
  const upload = await readJson(request, progressUploadSchema)
  if (upload.error) return upload.error
  const next = await commitWithRetry(store, (stored) => {
    const merged = mergeProgress(stored, upload.data)
    if (sameProgress(merged, stored)) return stored
    return { schema: 1 as const, ...merged }
  })
  if (!next) return conflict('progress')
  return jsonNoStore(progressData(next))
}
